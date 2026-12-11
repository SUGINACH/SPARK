import {
  aggregate,
  buildHourContext,
  compareYears,
  DEFAULT_HOLY_SETTINGS,
  DEFAULT_POLICY,
  ENGINE_VERSION,
  evaluateDesign,
  exceptionDays,
  FinanceInput,
  peakDayStatistics,
  PROTOTYPE_MONTHLY_FACTORS,
  pvPerKwpSine,
  retailPrices,
  RetailPlan,
  TimeZone,
  type HourlySeries,
} from "@spark/engine";
import { MeterFileFields, oneMeterFile } from "@spark/domain";
import { quickEstimate, QuickEstimateInput } from "@spark/engine-lite";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { ingestMeterFile } from "../load-profiles/meter-file";
import { regulationFor } from "../../util/regulation";
import { loadCompanySettings } from "../settings/routes";

/**
 * Engine endpoints (server-side only, ADR-0003). Results carry the engine version, the regulation pack
 * version, provenance and warnings. Long runs move to background jobs (B-07) in a later step.
 */

const round = (v: number) => (Number.isFinite(v) ? Math.round(v * 10_000) / 10_000 : null);
const seriesDto = (s: HourlySeries) => ({ startHour: s.startHour, values: Array.from(s.values, round) });

const MeterFileRequest = z
  .object({
    ...MeterFileFields,
    partialHours: z.enum(["missing", "scale"]).optional(),
    tariffPlan: RetailPlan.optional(),
  })
  .refine(oneMeterFile, { message: "Send the file as csv or as xlsx (one of them).", path: ["csv"] });

const Location = z.object({ lat: z.number().min(29).max(34), lon: z.number().min(34).max(36.5) });

const Battery = z.object({
  nominalKwh: z.number().positive(),
  depthOfDischarge: z.number().gt(0).max(1),
  chargeEfficiency: z.number().gt(0).max(1),
  dischargeEfficiency: z.number().gt(0).max(1),
  cRate: z.number().positive(),
  inverterKw: z.number().positive(),
});

const DesignRequest = z.object({
  location: Location,
  load: z.object({
    startHour: z.number().int(),
    values: z
      .array(z.number().min(0))
      .min(24 * 28)
      .max(8784),
  }),
  pv: z.object({
    annualKwhPerKwp: z.number().positive().max(3000),
    shapeExponent: z.number().positive().max(4).default(1),
    monthlyFactors: z.array(z.number().positive()).length(12).optional(),
  }),
  existingKwp: z.number().min(0).default(0),
  system: z.object({ kwp: z.number().min(0), battery: Battery.nullable() }),
  tariffPlan: RetailPlan,
  metering: z.enum(["fullSale", "selfConsumptionSurplus", "zeroExport"]).optional(),
  policy: z
    .object({
      selfConsumption: z.boolean(),
      touArbitrage: z.boolean(),
      arbitrageMarginIls: z.number().min(0),
      holyReserve: z.boolean(),
      pvCountsInWindow: z.boolean(),
      preChargeHours: z.number().int().min(1).max(72),
      dischargeOnlyAtPeak: z.boolean(),
    })
    .partial()
    .default({}),
  holy: z
    .object({
      enabled: z.boolean(),
      entryOffsetMinutes: z
        .number()
        .int()
        .min(-120)
        .max(120)
        .default(DEFAULT_HOLY_SETTINGS.entryOffsetMinutes),
      exitOffsetMinutes: z.number().int().min(-120).max(180).default(DEFAULT_HOLY_SETTINGS.exitOffsetMinutes),
    })
    .optional(),
  connectionRequestDate: z.iso.date(),
  fit: z.object({
    track: z.enum(["staircase", "accelerated", "custom"]),
    customAgorot: z.number().min(0).optional(),
    acceleratedLaterAgorot: z.number().min(0).optional(),
  }),
  urbanPremium: z.object({ eligible: z.boolean(), allowProposed: z.boolean().optional() }),
  degradation: z.object({
    pvAnnual: z.number().min(0).max(0.05),
    pvFirstYear: z.number().min(0).max(0.1).optional(),
    batteryAnnual: z.number().min(0).max(0.2),
  }),
  finance: FinanceInput.pick({
    horizonYears: true,
    firstYear: true,
    customer: true,
    capexExVat: true,
    opex: true,
    replacements: true,
    escalation: true,
    generatorCostPerKwhExVat: true,
    loan: true,
    discountRate: true,
    financeRate: true,
    reinvestRate: true,
  }).extend({
    batteryReplacementYears: z.array(z.number().int().min(1)).optional(),
    tax: z
      .object({
        lossCarryForward: z.boolean().optional(),
        replacementTax: z.enum(["expense", "none"]).optional(),
        nonProfitIncomeTaxRate: z.number().min(0).max(1).nullable().optional(),
      })
      .optional(),
  }),
});

export function registerEngineRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "POST",
      url: "/v1/analysis/meter-file",
      summary:
        "Analyse an IEC meter file, CSV or Excel (quality, aggregates, peak days, exception days, year over year)",
      tag: "Engine",
      permission: "analysis:run",
      body: MeterFileRequest,
      bodyLimit: 25 * 1024 * 1024,
    },
    async ({ body, principal, tx }) => {
      const reg = regulationFor(await tx((t) => loadCompanySettings(t, principal.tenantId)));
      const tz = TimeZone.of(reg.timezone);
      const ingested = ingestMeterFile(body, {
        tz,
        ...(body.decimalFormat ? { decimalFormat: body.decimalFormat } : {}),
        ...(body.productionWithoutExport ? { productionWithoutExport: body.productionWithoutExport } : {}),
        ...(body.meterRoles ? { meterRoles: body.meterRoles } : {}),
        ...(body.partialHours ? { partialHours: body.partialHours } : {}),
      });
      const grid = { startHour: ingested.load.startHour, length: ingested.load.length };
      const ctx = buildHourContext(grid, tz, reg, { assumeNearest: true });
      const prices = retailPrices(ctx, body.tariffPlan ?? { kind: "tou", voltage: "LV" }, reg, {
        assumeNearest: true,
      });
      return {
        engineVersion: ENGINE_VERSION,
        regulationPack: { id: reg.pack.id, version: reg.pack.version },
        metadata: ingested.metadata,
        quality: ingested.quality,
        load: seriesDto(ingested.load),
        production: ingested.production ? seriesDto(ingested.production) : null,
        aggregates: aggregate(ctx, ingested.load, prices.ilsPerKwh),
        peakDays: peakDayStatistics(ctx, ingested.load, prices.ilsPerKwh),
        exceptions: exceptionDays(ctx, ingested.load),
        yearOverYear: compareYears(ctx, ingested.load),
        provenance: [...ctx.provenance, ...prices.provenance],
      };
    },
  );

  route(
    {
      method: "POST",
      url: "/v1/estimate/quick",
      summary: "Quick estimate (same formulas as the offline client)",
      tag: "Engine",
      permission: "analysis:run",
      body: QuickEstimateInput,
    },
    async ({ body }) => quickEstimate(body),
  );

  route(
    {
      method: "POST",
      url: "/v1/design/evaluate",
      summary: "Evaluate one design over its lifetime (hourly simulation per year, cash flow, tax, metrics)",
      tag: "Engine",
      permission: "analysis:run",
      body: DesignRequest,
      bodyLimit: 5 * 1024 * 1024,
    },
    async ({ body, principal, tx }) => {
      const reg = regulationFor(await tx((t) => loadCompanySettings(t, principal.tenantId)));
      const tz = TimeZone.of(reg.timezone);
      const load = {
        startHour: body.load.startHour,
        length: body.load.values.length,
        values: Float64Array.from(body.load.values),
      };
      const pvPerKwp = pvPerKwpSine(load, tz, {
        annualKwhPerKwp: body.pv.annualKwhPerKwp,
        monthlyFactors: body.pv.monthlyFactors ?? PROTOTYPE_MONTHLY_FACTORS,
        shapeExponent: body.pv.shapeExponent,
        location: body.location,
      });
      const result = evaluateDesign({
        regulation: reg,
        site: { location: body.location, load, pvPerKwp, existingKwp: body.existingKwp },
        system: body.system,
        tariffPlan: body.tariffPlan,
        ...(body.metering ? { metering: body.metering } : {}),
        policy: { ...DEFAULT_POLICY, ...body.policy },
        ...(body.holy
          ? {
              holy: {
                enabled: body.holy.enabled,
                settings: {
                  ...DEFAULT_HOLY_SETTINGS,
                  entryOffsetMinutes: body.holy.entryOffsetMinutes,
                  exitOffsetMinutes: body.holy.exitOffsetMinutes,
                },
              },
            }
          : {}),
        connectionRequestDate: body.connectionRequestDate,
        fit: body.fit,
        urbanPremium: body.urbanPremium,
        degradation: body.degradation,
        finance: body.finance,
      });
      return result;
    },
  );
}
