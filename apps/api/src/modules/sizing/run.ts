import {
  catalogPartsCost,
  catalogSizes,
  sizingCandidates,
  type BomItemFacts,
  type Combination,
  type DesignInputParsed,
  type SizingCandidate,
  type SizingInfeasible,
  type SizingInputParsed,
  type SizingResult,
  type SizingRow,
  WIZARD_DC_AC_RATIO,
} from "@spark/domain";
import { ENGINE_VERSION, EngineError, searchSizes, type DesignResult, type SearchInput } from "@spark/engine";
import { prepareProjectDesign, type DesignContext, connectionCapacityKva } from "../designs/evaluate";

/** A failure the job reports with a code (translated in the interface). */
export class JobError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "JobError";
  }
}

const REASONS: Record<string, SizingInfeasible> = {
  "empty system": "EMPTY",
  "exceeds the PV limit": "OVER_LIMIT",
  "over budget": "OVER_BUDGET",
  "below the backup floor": "BELOW_FLOOR",
  "no catalog combination": "NO_COMBINATION",
};

type Parts = (kwp: number, kwh: number) => { pv: number; storage: number; combination: Combination } | null;

function capexOf(c: SizingInputParsed["costs"], kwp: number, kwh: number, parts?: Parts) {
  const p = parts && (kwp > 0 || kwh > 0) ? parts(kwp, kwh) : null;
  return {
    pv: (kwp > 0 ? c.pvFixed + c.pvPerKwp * kwp : 0) + (p?.pv ?? 0),
    storage: (kwh > 0 ? c.storageFixed + c.storagePerKwh * kwh : 0) + (p?.storage ?? 0),
    other: c.otherFixed,
  };
}

/** A catalog battery's own specs where it has them, the company's assumptions where it does not. */
function batteryTemplateOf(b: BomItemFacts | null, s: DesignContext["settings"]["battery"]) {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
  const rte = b ? num(b.specs.roundTripEfficiency) : null;
  return {
    depthOfDischarge: (b && num(b.specs.depthOfDischarge)) ?? s.depthOfDischarge,
    chargeEfficiency: rte !== null ? Math.sqrt(rte) : s.chargeEfficiency,
    dischargeEfficiency: rte !== null ? Math.sqrt(rte) : s.dischargeEfficiency,
    cRate: (b && num(b.specs.cRate)) ?? s.cRate,
  };
}

function candidate(
  r: DesignResult & { kwp: number; storageKwh: number },
  input: SizingInputParsed,
  c: DesignContext,
  parts?: Parts,
): SizingCandidate {
  const y1 = r.energyByYear[0]!;
  const fit = r.fitAgorotByYear[0] ?? 0;
  const batteryKw =
    r.storageKwh > 0
      ? batteryTemplateOf(c.catalog?.parts.battery ?? null, c.settings.battery).cRate * r.storageKwh
      : 0;
  const combination = parts ? (parts(r.kwp, r.storageKwh)?.combination ?? null) : null;
  const inverterId = combination?.inverter?.itemId;
  const catalogInverter = inverterId
    ? (c.catalog?.parts.inverters.find((i) => i.id === inverterId)?.specs.acKw as number | undefined)
    : undefined;
  const inverterKva =
    typeof catalogInverter === "number" && combination?.inverter
      ? Math.round(catalogInverter * combination.inverter.count * 10) / 10
      : r.kwp > 0 || batteryKw > 0
        ? Math.round(Math.max(r.kwp / WIZARD_DC_AC_RATIO, batteryKw) * 10) / 10
        : null;
  return {
    kwp: r.kwp,
    storageKwh: r.storageKwh,
    capexExVat: capexOf(input.costs, r.kwp, r.storageKwh, parts),
    ...(parts ? { parts: combination } : {}),
    investmentIls: r.finance.capex0,
    npvIls: r.finance.metrics.npvEquity,
    irr: r.finance.metrics.irrEquity,
    paybackYears: r.finance.metrics.paybackYears,
    totalProfitIls: r.finance.metrics.totalProfit,
    annualPvKwh: y1.pvKwh,
    selfConsumptionShare:
      input.metering === "fullSale"
        ? null
        : y1.pvKwh > 0
          ? Math.min(1, Math.max(0, (y1.pvKwh - y1.soldKwh) / y1.pvKwh))
          : 0,
    billSavingsIls: y1.billSavingsIls,
    year1IncomeIls: (y1.soldKwh * fit) / 100,
    batteryKw: Math.round(batteryKw * 10) / 10,
    inverterKva,
  };
}

/**
 * Finds the best PV × storage size for a project (F-09, CALC-17) with the full engine: the load, yield,
 * tariff and finance of a design (see `prepareProjectDesign`), every pair in the ranges simulated hour by
 * hour, and the four best re-evaluated year by year. The NPV is taken at the company's discount rate.
 */
export function runSizing(
  input: SizingInputParsed,
  c: DesignContext,
  onProgress?: (done: number) => void,
): SizingResult {
  const base: DesignInputParsed = {
    name: "sizing",
    load: input.load,
    system: { kwp: 0, batteryKwh: 0 },
    metering: input.metering,
    fitTrack: input.fitTrack,
    urbanPremium: input.urbanPremium,
    holyBackup: input.holyBackup,
    ...(input.connectionRequestDate ? { connectionRequestDate: input.connectionRequestDate } : {}),
    ...(input.firstYear ? { firstYear: input.firstYear } : {}),
    capexExVat: { pv: 0, storage: 0, other: 0 },
    loan: input.loan,
    bom: null,
  };
  const prepared = prepareProjectDesign(base, c);
  const s = c.settings;
  const f = s.finance;
  const { system: _system, finance, ...rest } = prepared.engine;
  const { capexExVat: _capex, replacements: _replacements, ...financeBase } = finance;
  const inHorizon = (year: number) => year <= f.horizonYears;
  // from the catalog: sizes in whole panels and battery modules, each priced with its cheapest valid parts
  const catalog = c.catalog && input.catalog ? c.catalog : null;
  const cache = new Map<string, ReturnType<Parts>>();
  const parts: Parts | undefined = catalog
    ? (kwp, kwh) => {
        const key = `${kwp}|${kwh}`;
        if (!cache.has(key))
          cache.set(key, catalogPartsCost(catalog.parts, kwp, kwh, input.catalog!.maxDcAcRatio));
        return cache.get(key)!;
      }
    : undefined;
  const candidates = catalog ? catalogSizes(sizingCandidates(input), catalog.parts) : sizingCandidates(input);
  const capacity = connectionCapacityKva(c.site);
  if (capacity !== null) {
    prepared.assumptions.push({
      code: "CONNECTION_CAP",
      params: { kva: String(Math.round(capacity * 10) / 10) },
    });
  }
  const search: SearchInput = {
    ...rest,
    finance: {
      ...financeBase,
      batteryReplacementYears: inHorizon(f.batteryReplacementYear) ? [f.batteryReplacementYear] : [],
    },
    pvCandidatesKwp: candidates.pv,
    storageCandidatesKwh: candidates.storage,
    batteryTemplate: batteryTemplateOf(catalog?.parts.battery ?? null, s.battery),
    costs: input.costs,
    ...(parts ? { partsCost: parts } : {}),
    replacementRule: {
      ...(inHorizon(f.inverterReplacementYear)
        ? { inverter: { year: f.inverterReplacementYear, fractionOfPvCapex: f.inverterReplacementShare } }
        : {}),
      ...(inHorizon(f.batteryReplacementYear)
        ? { battery: { year: f.batteryReplacementYear, fractionOfStorageCapex: f.batteryReplacementShare } }
        : {}),
    },
    constraints: {
      // the connection's capacity caps the PV size, taking a kWp as a kW of AC (F-09)
      maxKwp: capacity ?? Number.POSITIVE_INFINITY,
      ...(input.budgetExVat !== undefined ? { budgetExVat: input.budgetExVat } : {}),
      ...(input.minStorageKwh !== undefined ? { minStorageKwh: input.minStorageKwh } : {}),
    },
    objective: input.objective,
    hurdleRate: f.discountRate,
    exactTop: 4,
    ...(onProgress ? { onProgress } : {}),
  };

  let r: ReturnType<typeof searchSizes>;
  try {
    r = searchSizes(search);
  } catch (e) {
    if (e instanceof EngineError && e.code === "NO_DATA") {
      throw new JobError("NO_FEASIBLE", "No candidate met the limits.");
    }
    throw e;
  }

  const rows: SizingRow[] = r.table.map((row) => ({
    kwp: row.kwp,
    storageKwh: row.storageKwh,
    capexExVat: row.capexExVat,
    feasible: row.feasible,
    // anything else that makes a size infeasible is the feed-in tariff (e.g. above the regulation's maximum)
    reason: row.feasible ? null : (REASONS[row.reason ?? ""] ?? "NO_TARIFF"),
    npvIls: row.npvAtHurdle,
    irr: row.irrEquity,
    paybackYears: row.paybackYears,
    totalProfitIls: row.totalProfit,
  }));
  const best = candidate(r.best, input, c, parts);
  const feasible = rows.filter((x) => x.feasible);
  const pvOnly = feasible
    .filter((x) => x.storageKwh === 0 && x.npvIls !== null)
    .sort((a, b) => b.npvIls! - a.npvIls!)[0];
  const rationale: SizingResult["rationale"] =
    best.storageKwh === 0
      ? { code: "PV_ONLY_BEST", pvOnlyKwp: null }
      : pvOnly
        ? { code: "STORAGE_IMPROVES", pvOnlyKwp: pvOnly.kwp }
        : { code: "STORAGE_REQUIRED", pvOnlyKwp: null };
  return {
    objective: input.objective,
    hurdleRate: f.discountRate,
    best,
    alternatives: r.alternatives.map((a) => candidate(a, input, c, parts)),
    rows,
    pvCandidates: candidates.pv,
    storageCandidates: candidates.storage,
    rationale,
    assumptions: prepared.assumptions,
    warnings: [...prepared.loadWarnings, ...r.warnings].map((w) => ({
      code: w.code,
      message: w.message,
      severity: w.severity,
    })),
    estimate: prepared.estimate,
    engineVersion: ENGINE_VERSION,
    regulationVersion: prepared.engine.regulation.pack.version,
    ...(catalog
      ? {
          catalog: {
            priceList: catalog.priceList,
            panel: { id: catalog.parts.panel.id, name: nameOf(catalog.parts.panel) },
            battery: catalog.parts.battery
              ? { id: catalog.parts.battery.id, name: nameOf(catalog.parts.battery) }
              : null,
            items: Object.fromEntries(
              [
                catalog.parts.panel,
                ...(catalog.parts.battery ? [catalog.parts.battery] : []),
                ...catalog.parts.inverters,
              ].map((i) => [i.id, nameOf(i)]),
            ),
          },
        }
      : {}),
  };
}

const nameOf = (i: BomItemFacts) => `${i.manufacturer} ${i.model}`;
