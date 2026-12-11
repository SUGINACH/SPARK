import {
  sizingCandidates,
  type DesignInputParsed,
  type SizingCandidate,
  type SizingInfeasible,
  type SizingInputParsed,
  type SizingResult,
  type SizingRow,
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
};

function capexOf(c: SizingInputParsed["costs"], kwp: number, kwh: number) {
  return {
    pv: kwp > 0 ? c.pvFixed + c.pvPerKwp * kwp : 0,
    storage: kwh > 0 ? c.storageFixed + c.storagePerKwh * kwh : 0,
    other: c.otherFixed,
  };
}

function candidate(
  r: DesignResult & { kwp: number; storageKwh: number },
  input: SizingInputParsed,
): SizingCandidate {
  const y1 = r.energyByYear[0]!;
  return {
    kwp: r.kwp,
    storageKwh: r.storageKwh,
    capexExVat: capexOf(input.costs, r.kwp, r.storageKwh),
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
  const candidates = sizingCandidates(input);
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
    batteryTemplate: {
      depthOfDischarge: s.battery.depthOfDischarge,
      chargeEfficiency: s.battery.chargeEfficiency,
      dischargeEfficiency: s.battery.dischargeEfficiency,
      cRate: s.battery.cRate,
    },
    costs: input.costs,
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
  const best = candidate(r.best, input);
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
    alternatives: r.alternatives.map((a) => candidate(a, input)),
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
  };
}
