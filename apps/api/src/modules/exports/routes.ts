import { DesignInput, MeterFileFields, oneMeterFile, type DesignSummary } from "@spark/domain";
import { buildHourContext, RetailPlan, retailPrices, TimeZone } from "@spark/engine";
import { createTranslator, type MessageKey } from "@spark/i18n";
import { asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { audit } from "../../audit/audit";
import { catalogItems, loadEstimates, loadProfiles, priceLists, prices } from "../../db/schema";
import { catalogWorkbook } from "../../export/catalog-workbook";
import { notFound } from "../../http/errors";
import { todayInIsrael } from "../../util/today";
import { canSeeCost, priceListOn } from "../catalog/routes";
import { designWorkbook, fileName } from "../../export/design-workbook";
import { meterWorkbook } from "../../export/meter-workbook";
import { attachment, buildXlsx, XLSX_TYPE } from "../../export/xlsx";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { loadDesign, loadProjectContext } from "../designs/routes";
import type { StoredBom } from "../designs/bom";
import type { StoredDesignResult } from "../designs/evaluate";
import { ingestMeterFile } from "../load-profiles/meter-file";
import {
  holyBackupDto,
  holyBackupFor,
  loadProfile,
  readingPeriod,
  type ProfileQuality,
} from "../load-profiles/routes";
import { loadCompanySettings } from "../settings/routes";
import { regulationFor } from "../../util/regulation";

const he = createTranslator("he");

const CatalogExportQuery = z.object({ priceListId: z.uuid().optional() });

/** A meter file analysed without saving it, to export: the analysis request and the name for the workbook. */
const MeterFileExportRequest = z
  .object({
    ...MeterFileFields,
    partialHours: z.enum(["missing", "scale"]).optional(),
    tariffPlan: RetailPlan.optional(),
    name: z.string().trim().min(1).max(200),
  })
  .refine(oneMeterFile, { message: "Send the file as csv or as xlsx (one of them).", path: ["csv"] });

/** Excel exports (F-07, CAT-07): a design, a saved meter file and the catalog, in Hebrew, right to left. */
export function registerExportRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "GET",
      url: "/v1/designs/:id/export.xlsx",
      summary: "A design as an Excel workbook: summary, cash flow, energy and the regulation values used",
      tag: "Exports",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, principal, req, reply, tx }) => {
      const bytes = await tx(async (t) => {
        const d = await loadDesign(t, params.id);
        const { project, customer } = await loadProjectContext(t, d.projectId);
        const input = DesignInput.parse(d.input);
        let meterName: string | null = null;
        if (input.load.kind === "meter") {
          const [p] = await t
            .select({ name: loadProfiles.name })
            .from(loadProfiles)
            .where(eq(loadProfiles.id, input.load.profileId));
          meterName = p?.name ?? null;
        } else if (input.load.kind === "estimate") {
          const [e] = await t
            .select({ name: loadEstimates.name })
            .from(loadEstimates)
            .where(eq(loadEstimates.id, input.load.estimateId));
          meterName = e?.name ?? null;
        }
        const sheets = designWorkbook(he, {
          name: d.name,
          projectTitle: project.title,
          customerName: customer.name,
          vatReclaim: customer.vatReclaim,
          createdAt: d.createdAt,
          engineVersion: d.engineVersion,
          regulationVersion: d.regulationVersion,
          input,
          summary: d.summary as DesignSummary,
          result: d.result as StoredDesignResult,
          meterName,
          bom: d.bom ? { stored: d.bom as StoredBom, costVisible: canSeeCost(principal) } : null,
        });
        await audit(t, principal, req.id, "export", "design", d.id, null);
        return { bytes: buildXlsx(sheets), name: fileName(d.name, "xlsx") };
      });
      reply.type(XLSX_TYPE).header("content-disposition", attachment(bytes.name));
      return Buffer.from(bytes.bytes);
    },
  );

  route(
    {
      method: "GET",
      url: "/v1/catalog/export.xlsx",
      summary:
        "The catalog as an Excel workbook: a sheet per category with specs and the prices of a version",
      tag: "Exports",
      permission: "catalog:read",
      query: CatalogExportQuery,
    },
    async ({ query, principal, req, reply, tx }) => {
      const bytes = await tx(async (t) => {
        const today = todayInIsrael();
        const current = await priceListOn(t, today);
        let list = current;
        if (query.priceListId) {
          const [row] = await t.select().from(priceLists).where(eq(priceLists.id, query.priceListId));
          if (!row) throw notFound("Price list");
          list = row;
        }
        const items = await t
          .select()
          .from(catalogItems)
          .orderBy(asc(catalogItems.category), asc(catalogItems.manufacturer), asc(catalogItems.model));
        const priced = list
          ? new Map(
              (await t.select().from(prices).where(eq(prices.priceListId, list.id))).map((p) => [
                p.itemId,
                p,
              ]),
            )
          : new Map<string, typeof prices.$inferSelect>();
        const counts = new Map(
          (
            await t
              .select({ id: prices.priceListId, n: sql<number>`count(*)::int` })
              .from(prices)
              .groupBy(prices.priceListId)
          ).map((c) => [c.id, c.n]),
        );
        const lists = await t.select().from(priceLists).orderBy(desc(priceLists.validFrom));
        const cost = canSeeCost(principal);
        const sheets = catalogWorkbook(he, {
          costVisible: cost,
          // every category, so the same workbook is the template the import reads back
          template: true,
          list: list
            ? {
                name: list.name,
                validFrom: list.validFrom,
                current: list.id === current?.id,
                items: priced.size,
              }
            : null,
          lists: lists.map((l) => ({
            name: l.name,
            validFrom: l.validFrom,
            current: l.id === current?.id,
            items: counts.get(l.id) ?? 0,
          })),
          items: items.map((i) => {
            const p = priced.get(i.id);
            return {
              category: i.category,
              manufacturer: i.manufacturer,
              model: i.model,
              sku: i.sku,
              unit: i.unit,
              capexGroup: i.capexGroup,
              active: i.active,
              specs: i.specs as Record<string, unknown>,
              rules: i.rules as Record<string, unknown>,
              // cost and supplier never leave the server for those who may not see them
              price: p
                ? { saleIls: p.saleIls, costIls: cost ? p.costIls : null, supplier: cost ? p.supplier : null }
                : null,
            };
          }),
        });
        await audit(
          t,
          principal,
          req.id,
          "export",
          "catalog",
          null,
          list ? { priceListId: { from: null, to: list.id } } : null,
        );
        return buildXlsx(sheets);
      });
      reply.type(XLSX_TYPE).header("content-disposition", attachment("קטלוג ומחירון.xlsx"));
      return Buffer.from(bytes);
    },
  );

  route(
    {
      method: "GET",
      url: "/v1/load-profiles/:id/export.xlsx",
      summary:
        "A saved meter file as an Excel workbook: hourly, daily and monthly data, peak days, exceptions, Shabbat and holidays, quality, tariff",
      tag: "Exports",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, principal, req, reply, tx }) => {
      const out = await tx(async (t) => {
        const p = await loadProfile(t, params.id);
        const { site } = await loadProjectContext(t, p.projectId);
        const reg = regulationFor(await loadCompanySettings(t, principal.tenantId));
        const tz = TimeZone.of(reg.timezone);
        const hourly = p.hourly as (number | null)[];
        const grid = { startHour: p.startHour, length: hourly.length };
        const ctx = buildHourContext(grid, tz, reg, { assumeNearest: true });
        const sitePlan = RetailPlan.safeParse(site?.tariffPlan);
        const plan = sitePlan.success ? sitePlan.data : RetailPlan.parse({ kind: "tou", voltage: "LV" });
        const prices = retailPrices(ctx, plan, reg, { assumeNearest: true });
        const holy = await holyBackupFor(t, p, principal.tenantId);
        const sheets = meterWorkbook(he, {
          name: p.name,
          from: p.fromDate,
          to: p.toDate,
          coverage: p.coverage,
          quality: p.quality as ProfileQuality,
          ctx,
          load: { ...grid, values: Float64Array.from(hourly, (v) => v ?? Number.NaN) },
          prices: prices.ilsPerKwh,
          tariff: sitePlan.success ? "site" : "default",
          holyLocation: he.t(
            `assumption.${holy.location.assumption.code}` as MessageKey,
            holy.location.assumption.params,
          ),
          regulationVersion: reg.pack.version,
          holy,
        });
        await audit(t, principal, req.id, "export", "load_profile", p.id, null);
        return { bytes: buildXlsx(sheets), name: fileName(p.name, "xlsx") };
      });
      reply.type(XLSX_TYPE).header("content-disposition", attachment(out.name));
      return Buffer.from(out.bytes);
    },
  );

  route(
    {
      method: "POST",
      url: "/v1/analysis/meter-file/export.xlsx",
      summary:
        "A meter file that is not saved, as the same Excel workbook as a saved one (Shabbat and holiday times at the company's default location)",
      tag: "Exports",
      permission: "analysis:run",
      body: MeterFileExportRequest,
      bodyLimit: 25 * 1024 * 1024,
    },
    async ({ body, principal, reply, tx }) => {
      const reg = regulationFor(await tx((t) => loadCompanySettings(t, principal.tenantId)));
      const tz = TimeZone.of(reg.timezone);
      const ingested = ingestMeterFile(body, {
        tz,
        ...(body.decimalFormat ? { decimalFormat: body.decimalFormat } : {}),
        ...(body.productionWithoutExport ? { productionWithoutExport: body.productionWithoutExport } : {}),
        ...(body.meterRoles ? { meterRoles: body.meterRoles } : {}),
        ...(body.partialHours ? { partialHours: body.partialHours } : {}),
      });
      const period = readingPeriod(ingested.load, tz);
      const ctx = buildHourContext(
        { startHour: ingested.load.startHour, length: ingested.load.length },
        tz,
        reg,
        { assumeNearest: true },
      );
      const plan = body.tariffPlan ?? RetailPlan.parse({ kind: "tou", voltage: "LV" });
      const prices = retailPrices(ctx, plan, reg, { assumeNearest: true });
      const settings = await tx((t) => loadCompanySettings(t, principal.tenantId));
      const holy = holyBackupDto(
        ingested.load,
        settings.defaultLocation,
        { code: "LOCATION_DEFAULT" },
        settings,
        todayInIsrael(),
        null,
      );
      const sheets = meterWorkbook(he, {
        name: body.name,
        from: period.from,
        to: period.to,
        coverage: ingested.quality.coverage.ratio,
        quality: {
          resolutionMinutes: ingested.quality.resolutionMinutes,
          meters: ingested.quality.meters,
          warnings: ingested.quality.warnings,
        },
        ctx,
        load: ingested.load,
        prices: prices.ilsPerKwh,
        tariff: body.tariffPlan ? "chosen" : "analysis",
        holyLocation: he.t("export.src.holyLocationAnalysis"),
        regulationVersion: reg.pack.version,
        holy,
      });
      reply.type(XLSX_TYPE).header("content-disposition", attachment(fileName(body.name, "xlsx")));
      return Buffer.from(buildXlsx(sheets));
    },
  );
}
