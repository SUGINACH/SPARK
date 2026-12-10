import type { CorporateTax, IndividualTax, Provenance, RegulationView } from "@spark/regulation";
import { buildHourContext, type HourContext } from "../context/hour-context";
import { EngineError, type EngineWarning } from "../errors";
import { runCashFlow, type FinanceInput, type FinanceResult, type YearEnergy } from "../finance/cashflow";
import {
  holyWindows,
  windowCoverage,
  windowIndexByHour,
  type GeoPoint,
  type HolySettings,
} from "../holy/windows";
import {
  simulate,
  type BatterySpec,
  type DispatchPolicy,
  type EnergyTotals,
  type MeteringModel,
} from "../simulate/balance";
import { phasedTrackRate, staircaseRate } from "../tariffs/fit";
import { retailPrices, type RetailPlan } from "../tariffs/retail";
import { MS_PER_HOUR, daysFromIso, parseIsoDate } from "../time/civil";
import type { HourlySeries } from "../time/grid";
import { TimeZone } from "../time/tz";
import { ENGINE_VERSION } from "../version";

/**
 * End-to-end evaluation of one design over its lifetime: hourly simulation per year (degradation and battery
 * fade), incremental to the site's baseline, then the cash flow (CALC-11..19).
 */

export interface SiteInput {
  location: GeoPoint;
  /** One year of hourly load (finite values) on a local-year grid: the base year. */
  load: HourlySeries;
  /** kWh per kWp for each hour of the same grid (TMY or the sine model). */
  pvPerKwp: Float64Array;
  /** Existing PV on site (kWp) and its production on the same grid, if any. */
  existingKwp: number;
  existingPv?: Float64Array;
}

export interface FitChoice {
  track: "staircase" | "accelerated" | "custom";
  /** For "custom", or to supply a rate the pack does not have (agorot/kWh, nominal). */
  customAgorot?: number;
  /** For "accelerated": the rate after the first phase when the pack has none. */
  acceleratedLaterAgorot?: number;
}

export interface DesignInput {
  regulation: RegulationView;
  site: SiteInput;
  system: { kwp: number; battery: BatterySpec | null };
  tariffPlan: RetailPlan;
  metering?: MeteringModel;
  policy: DispatchPolicy;
  holy?: { enabled: boolean; settings: HolySettings };
  connectionRequestDate: string;
  fit: FitChoice;
  urbanPremium: { eligible: boolean; allowProposed?: boolean };
  degradation: { pvAnnual: number; pvFirstYear?: number; batteryAnnual: number };
  finance: Omit<
    FinanceInput,
    | "energy"
    | "fitAgorotByYear"
    | "premiumAgorotByYear"
    | "installedKwp"
    | "storageNominalKwh"
    | "vatRate"
    | "tax"
  > & {
    tax?: {
      lossCarryForward?: boolean;
      replacementTax?: "expense" | "none";
      nonProfitIncomeTaxRate?: number | null;
    };
    /** Replacement years at which the battery's capacity is restored. */
    batteryReplacementYears?: number[];
  };
}

export interface DesignResult {
  engineVersion: string;
  regulationPack: { id: string; version: string };
  year1: { project: EnergyTotals; baseline: EnergyTotals };
  energyByYear: YearEnergy[];
  fitAgorotByYear: number[];
  premiumAgorotByYear: number[];
  finance: FinanceResult;
  provenance: Provenance[];
  warnings: EngineWarning[];
}

/** Shared, design-independent preparation (context, prices, windows). Reused across size-search candidates. */
export interface PreparedSite {
  ctx: HourContext;
  prices: Float64Array;
  windowIndex?: Int32Array;
  windowCoverage?: Float64Array;
  metering: MeteringModel;
  provenance: Provenance[];
  warnings: EngineWarning[];
}

export function prepareSite(
  input: Pick<
    DesignInput,
    "regulation" | "site" | "tariffPlan" | "metering" | "holy" | "connectionRequestDate"
  >,
): PreparedSite {
  const reg = input.regulation;
  const tz = TimeZone.of(reg.timezone);
  const grid = { startHour: input.site.load.startHour, length: input.site.load.length };
  if (input.site.pvPerKwp.length !== grid.length)
    throw new EngineError("INVALID_INPUT", "pvPerKwp must be on the load grid.");
  const warnings: EngineWarning[] = [];
  const ctx = buildHourContext(grid, tz, reg, { assumeNearest: true });
  const prices = retailPrices(ctx, input.tariffPlan, reg, { assumeNearest: true });
  const provenance = [...ctx.provenance, ...prices.provenance];
  for (const p of provenance) {
    if (p.assumedForDate) {
      warnings.push({
        code: "REGULATION_ASSUMED",
        message: `${p.family}: no value loaded for ${p.assumedForDate}; the nearest one (from ${p.validFrom}) is assumed.`,
        severity: "warning",
      });
    }
  }
  let metering = input.metering;
  if (!metering) {
    const m = reg.meteringModel(input.connectionRequestDate);
    provenance.push(m.provenance);
    metering = m.value.default;
  }
  let windowIndex: Int32Array | undefined;
  let coverage: Float64Array | undefined;
  if (input.holy?.enabled) {
    const firstDay = tz.toLocal(grid.startHour * MS_PER_HOUR).dayNumber - 1;
    const lastDay = tz.toLocal((grid.startHour + grid.length) * MS_PER_HOUR).dayNumber + 1;
    const windows = holyWindows(firstDay, lastDay, input.site.location, input.holy.settings);
    windowIndex = windowIndexByHour(grid, windows);
    coverage = windowCoverage(grid, windows);
  }
  return {
    ctx,
    prices: prices.ilsPerKwh,
    ...(windowIndex ? { windowIndex } : {}),
    ...(coverage ? { windowCoverage: coverage } : {}),
    metering,
    provenance,
    warnings,
  };
}

export function pvFactor(year: number, d: DesignInput["degradation"]): number {
  return Math.max(0, (1 - (d.pvFirstYear ?? 0)) * (1 - d.pvAnnual * (year - 1)));
}

export function batteryFactor(
  year: number,
  d: DesignInput["degradation"],
  replacementYears: readonly number[] = [],
): number {
  const lastReplacement = Math.max(0, ...replacementYears.filter((y) => y <= year));
  const age = lastReplacement > 0 ? year - lastReplacement : year - 1;
  return Math.max(0, 1 - d.batteryAnnual * age);
}

/** Feed-in rate schedule (agorot/kWh by operating year) for the chosen track. */
export function fitSchedule(input: DesignInput, horizon: number, provenance: Provenance[]): number[] {
  const reg = input.regulation;
  const { fit } = input;
  if (fit.track === "custom") {
    if (fit.customAgorot === undefined)
      throw new EngineError("MISSING_PARAMETER", "A custom feed-in rate is required.");
    return Array(horizon).fill(fit.customAgorot);
  }
  if (fit.track === "accelerated") {
    const t = reg.fitTrack("accelerated", input.connectionRequestDate);
    provenance.push(t.provenance);
    const value = t.value;
    if (!("phases" in value)) throw new EngineError("INVALID_INPUT", "The accelerated track has no phases.");
    const phases = value.phases.map((p) => ({ ...p, rate: p.rate ?? fit.acceleratedLaterAgorot ?? null }));
    return Array.from({ length: horizon }, (_, i) => phasedTrackRate(phases, i + 1, "accelerated"));
  }
  const s = reg.fitStaircase(input.connectionRequestDate);
  provenance.push(s.provenance);
  const p0 = input.site.existingKwp;
  const rate = staircaseRate(p0, p0 + input.system.kwp, s.value);
  return Array.from({ length: horizon }, (_, i) => (i < s.value.termYears ? rate : 0));
}

/** Urban premium by operating year, prorated in the year it ends. Operating year 1 = finance.firstYear. */
export function premiumSchedule(input: DesignInput, horizon: number, provenance: Provenance[]): number[] {
  if (!input.urbanPremium.eligible) return Array(horizon).fill(0);
  const u = input.regulation.urbanPremium(input.connectionRequestDate, {
    allowProposed: input.urbanPremium.allowProposed ?? false,
  });
  provenance.push(u.provenance);
  const end = parseIsoDate(u.value.paymentEndDate);
  const endDay = daysFromIso(u.value.paymentEndDate);
  return Array.from({ length: horizon }, (_, i) => {
    const year = input.finance.firstYear + i;
    if (year < end.year) return u.value.rate;
    if (year > end.year) return 0;
    const yearStart = daysFromIso(`${year}-01-01`);
    const yearLen = daysFromIso(`${year + 1}-01-01`) - yearStart;
    return (u.value.rate * Math.min(yearLen, endDay - yearStart + 1)) / yearLen;
  });
}

export function taxParams(
  input: DesignInput,
  horizon: number,
  provenance: Provenance[],
  warnings: EngineWarning[],
) {
  const reg = input.regulation;
  const kind = input.finance.customer.kind;
  const firstYear = input.finance.firstYear;
  /** Parameters per calendar year; years without loaded values use the nearest loaded year (an explicit assumption). */
  const pick = <T>(f: (year: number) => { value: T; provenance: Provenance }): T[] => {
    const out: T[] = [];
    let assumedFrom: number | null = null;
    for (let y = firstYear; y < firstYear + horizon; y++) {
      const r = f(y);
      if (r.provenance.assumedForDate && assumedFrom === null) assumedFrom = y;
      if (out.length === 0 || (r.provenance.assumedForDate && assumedFrom === y))
        provenance.push(r.provenance);
      out.push(r.value);
    }
    if (assumedFrom !== null) {
      warnings.push({
        code: "TAX_PARAMS_ASSUMED",
        message: `Tax parameters are not loaded from ${assumedFrom}; the nearest loaded year is assumed.`,
        severity: "warning",
      });
    }
    return out;
  };
  const result: { individualByYear: IndividualTax[]; corporate?: CorporateTax } = { individualByYear: [] };
  if (kind === "individual") result.individualByYear = pick((y) => reg.individualTax(y, { nearest: true }));
  if (kind === "business" || kind === "individual")
    result.corporate = pick((y) => reg.corporateTax(y, { nearest: true }))[0]!;
  if (kind !== "nonProfit") {
    warnings.push({
      code: "TAX_UNVERIFIED",
      message: "Tax parameters are pending CPA approval (D-01).",
      severity: "warning",
    });
  }
  return result;
}

/**
 * @param energy The yearly energy of this same system on this same site, when only finance inputs differ
 *   from a design already evaluated (a sensitivity run): the hourly simulation is then skipped.
 */
export function evaluateDesign(
  input: DesignInput,
  prepared: PreparedSite = prepareSite(input),
  energy?: Pick<DesignResult, "energyByYear" | "year1">,
): DesignResult {
  const { ctx, prices, metering } = prepared;
  const horizon = input.finance.horizonYears;
  const provenance = [...prepared.provenance];
  const warnings = [...prepared.warnings];
  const site = input.site;
  const n = ctx.grid.length;
  const existing = site.existingPv ?? new Float64Array(n);
  const vat = input.regulation.vat(`${input.finance.firstYear}-01-01`, { nearest: true });
  provenance.push(vat.provenance);

  const fitAgorotByYear = fitSchedule(input, horizon, provenance);
  const premiumAgorotByYear = premiumSchedule(input, horizon, provenance);
  const tax = taxParams(input, horizon, provenance, warnings);

  const holyOn = !!input.holy?.enabled && !!prepared.windowIndex;
  const common = {
    ctx,
    load: site.load.values,
    prices,
    metering,
    policy: holyOn ? input.policy : { ...input.policy, holyReserve: false },
    ...(prepared.windowIndex
      ? { windowIndex: prepared.windowIndex, windowCoverage: prepared.windowCoverage! }
      : {}),
  };
  const energyByYear: YearEnergy[] = energy ? energy.energyByYear.slice(0, horizon) : [];
  let year1: DesignResult["year1"] | undefined = energy?.year1;
  if (energy && energyByYear.length !== horizon)
    throw new EngineError("INVALID_INPUT", "The reused energy does not cover the horizon.");
  const pv = new Float64Array(energy ? 0 : n);
  const existingY = new Float64Array(energy ? 0 : n);
  for (let y = 1; !energy && y <= horizon; y++) {
    const f = pvFactor(y, input.degradation);
    // existing systems keep degrading too; their age is not modelled separately (same rate)
    for (let i = 0; i < n; i++) {
      existingY[i] = existing[i]! * f;
      pv[i] = existingY[i]! + site.pvPerKwp[i]! * input.system.kwp * f;
    }
    const baseline = simulate({ ...common, pv: existingY, battery: null });
    const battery = input.system.battery
      ? {
          ...input.system.battery,
          capacityFactor: batteryFactor(y, input.degradation, input.finance.batteryReplacementYears ?? []),
        }
      : null;
    const project = simulate({ ...common, pv, battery });
    const b = baseline.totals;
    const p = project.totals;
    const newPv = p.pv - b.pv;
    // Energy sold by the new system = incremental export over the baseline (all PV in full sale).
    const sold = Math.max(0, p.pvExport - b.pvExport);
    energyByYear.push({
      pvKwh: newPv,
      soldKwh: sold,
      premiumKwh: sold,
      billSavingsIls: b.billIls - p.billIls,
      avoidedGeneratorKwh: Math.max(0, b.unserved - p.unserved),
    });
    if (y === 1) year1 = { project: p, baseline: b };
  }

  const finance = runCashFlow({
    ...input.finance,
    vatRate: vat.value.rate,
    installedKwp: input.system.kwp,
    storageNominalKwh: input.system.battery?.nominalKwh ?? 0,
    fitAgorotByYear,
    premiumAgorotByYear,
    energy: energyByYear,
    tax: {
      individualByYear: tax.individualByYear,
      ...(tax.corporate ? { corporate: tax.corporate } : {}),
      lossCarryForward: input.finance.tax?.lossCarryForward ?? false,
      replacementTax: input.finance.tax?.replacementTax ?? "expense",
      nonProfitIncomeTaxRate: input.finance.tax?.nonProfitIncomeTaxRate ?? null,
    },
  });
  return {
    engineVersion: ENGINE_VERSION,
    regulationPack: { id: input.regulation.pack.id, version: input.regulation.pack.version },
    year1: year1!,
    energyByYear,
    fitAgorotByYear,
    premiumAgorotByYear,
    finance,
    provenance,
    warnings: [...warnings, ...finance.warnings],
  };
}
