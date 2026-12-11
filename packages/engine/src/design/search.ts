import type { Provenance } from "@spark/regulation";
import { EngineError, type EngineWarning } from "../errors";
import { runCashFlow, type YearEnergy } from "../finance/cashflow";
import { npv } from "../finance/functions";
import { simulate, type BatterySpec } from "../simulate/balance";
import {
  batteryFactor,
  evaluateDesign,
  fitSchedule,
  premiumSchedule,
  prepareSite,
  pvFactor,
  taxParams,
  type DesignInput,
  type DesignResult,
} from "./evaluate";

/**
 * Joint search over PV × storage sizes (CALC-17, SIZ-02, V-28): every combination is simulated hour by hour
 * (no sequential "panels first, then storage"). The scan approximates later years by scaling year 1 with the
 * degradation factors; the best candidates are then re-evaluated exactly, year by year.
 */

export type Objective = "npvAtHurdle" | "irr" | "totalProfit" | "payback";

export interface CostModel {
  pvPerKwp: number;
  pvFixed: number;
  storagePerKwh: number;
  storageFixed: number;
  otherFixed: number;
}

export interface ReplacementRule {
  inverter?: { year: number; fractionOfPvCapex: number };
  battery?: { year: number; fractionOfStorageCapex: number };
}

export interface SearchInput extends Omit<DesignInput, "system" | "finance"> {
  /** Finance settings shared by all candidates (capex and replacements come from the cost model). */
  finance: Omit<DesignInput["finance"], "capexExVat" | "replacements">;
  pvCandidatesKwp: number[];
  /** Nominal kWh; include 0 for "no storage". */
  storageCandidatesKwh: number[];
  batteryTemplate: Omit<BatterySpec, "nominalKwh" | "inverterKw" | "capacityFactor">;
  costs: CostModel;
  /**
   * Sizing from the catalog (F-09): the parts' cost for a size, added to `costs`, or null when no parts meet
   * the combination rules for it (the size is then ruled out).
   */
  partsCost?: (kwp: number, kwh: number) => { pv: number; storage: number } | null;
  replacementRule: ReplacementRule;
  constraints: { maxKwp: number; budgetExVat?: number; minStorageKwh?: number };
  objective: Objective;
  hurdleRate: number;
  /** Relative tolerance for ties; ties go to the cheaper system. Default 0.5%. */
  tieTolerance?: number;
  /** How many top candidates to re-evaluate exactly (default 4: best + 3 alternatives). */
  exactTop?: number;
  /** Called after each PV size with the share of candidates done (0..1), for progress reports. */
  onProgress?: (done: number) => void;
}

export interface CandidateRow {
  kwp: number;
  storageKwh: number;
  capexExVat: number;
  feasible: boolean;
  reason?: string;
  objectiveValue: number | null;
  npvAtHurdle: number | null;
  irrEquity: number | null;
  paybackYears: number | null;
  totalProfit: number | null;
  year1: { selfConsumedKwh: number; exportKwh: number; billSavingsIls: number; batteryCycles: number } | null;
}

export interface SearchResult {
  best: DesignResult & { kwp: number; storageKwh: number };
  alternatives: (DesignResult & { kwp: number; storageKwh: number })[];
  table: CandidateRow[];
  provenance: Provenance[];
  warnings: EngineWarning[];
  /** Human-readable reason for the choice (SIZ-08 seed). */
  rationale: string;
}

function capexOf(input: Pick<SearchInput, "costs" | "partsCost">, kwp: number, kwh: number) {
  const c = input.costs;
  const capex = {
    pv: kwp > 0 ? c.pvFixed + c.pvPerKwp * kwp : 0,
    storage: kwh > 0 ? c.storageFixed + c.storagePerKwh * kwh : 0,
    other: c.otherFixed,
  };
  if (!input.partsCost || (kwp <= 0 && kwh <= 0)) return capex;
  const parts = input.partsCost(kwp, kwh);
  if (!parts) return null;
  return { ...capex, pv: capex.pv + parts.pv, storage: capex.storage + parts.storage };
}

function replacementsOf(r: ReplacementRule, capex: { pv: number; storage: number }) {
  const out: { year: number; costExVat: number; label: string }[] = [];
  if (r.inverter && capex.pv > 0)
    out.push({
      year: r.inverter.year,
      costExVat: capex.pv * r.inverter.fractionOfPvCapex,
      label: "inverter",
    });
  if (r.battery && capex.storage > 0)
    out.push({
      year: r.battery.year,
      costExVat: capex.storage * r.battery.fractionOfStorageCapex,
      label: "battery",
    });
  return out;
}

function asDesign(
  input: SearchInput,
  kwp: number,
  battery: BatterySpec | null,
  capex: { pv: number; storage: number; other: number },
  replacements: { year: number; costExVat: number; label: string }[],
): DesignInput {
  return {
    ...input,
    system: { kwp, battery },
    finance: { ...input.finance, capexExVat: capex, replacements },
  };
}

function score(objective: Objective, row: CandidateRow): number {
  switch (objective) {
    case "npvAtHurdle":
      return row.npvAtHurdle ?? Number.NEGATIVE_INFINITY;
    case "irr":
      return row.irrEquity ?? Number.NEGATIVE_INFINITY;
    case "totalProfit":
      return row.totalProfit ?? Number.NEGATIVE_INFINITY;
    case "payback":
      return row.paybackYears === null ? Number.NEGATIVE_INFINITY : -row.paybackYears;
  }
}

export function searchSizes(input: SearchInput): SearchResult {
  if (input.pvCandidatesKwp.length === 0 || input.storageCandidatesKwh.length === 0) {
    throw new EngineError("INVALID_INPUT", "Candidate lists must not be empty.");
  }
  const zeroDesign = asDesign(input, 0, null, { pv: 0, storage: 0, other: 0 }, []);
  const prepared = prepareSite(zeroDesign);
  const horizon = input.finance.horizonYears;
  const provenance = [...prepared.provenance];
  const warnings: EngineWarning[] = [...prepared.warnings];
  const { ctx, prices, metering } = prepared;
  const n = ctx.grid.length;
  const holyOn = !!input.holy?.enabled && !!prepared.windowIndex;
  const policy = holyOn ? input.policy : { ...input.policy, holyReserve: false };
  const common = {
    ctx,
    load: input.site.load.values,
    prices,
    metering,
    policy,
    ...(holyOn ? { windowIndex: prepared.windowIndex!, windowCoverage: prepared.windowCoverage! } : {}),
  };
  const existing = input.site.existingPv ?? new Float64Array(n);
  const baseline = simulate({ ...common, pv: existing, battery: null }).totals;
  const vat = input.regulation.vat(`${input.finance.firstYear}-01-01`, { nearest: true }).value.rate;
  const tax = taxParams(zeroDesign, horizon, provenance, warnings);
  const premium = premiumSchedule(zeroDesign, horizon, provenance);

  const pv = new Float64Array(n);
  const table: CandidateRow[] = [];
  const fitCache = new Map<number, number[]>();
  let rowsDone = 0;
  for (const kwp of input.pvCandidatesKwp) {
    if (rowsDone > 0) input.onProgress?.(rowsDone / input.pvCandidatesKwp.length);
    rowsDone++;
    for (let i = 0; i < n; i++) pv[i] = existing[i]! + input.site.pvPerKwp[i]! * kwp;
    let fit: number[] | null = null;
    let fitError: string | undefined;
    if (kwp > 0) {
      try {
        fit =
          fitCache.get(kwp) ??
          fitSchedule(asDesign(input, kwp, null, { pv: 0, storage: 0, other: 0 }, []), horizon, []);
        fitCache.set(kwp, fit);
      } catch (e) {
        fitError = (e as Error).message;
      }
    } else fit = Array(horizon).fill(0);
    for (const kwh of input.storageCandidatesKwh) {
      const priced = capexOf(input, kwp, kwh);
      const capex = priced ?? { pv: 0, storage: 0, other: 0 };
      const capexExVat = capex.pv + capex.storage + capex.other;
      const row: CandidateRow = {
        kwp,
        storageKwh: kwh,
        capexExVat,
        feasible: true,
        objectiveValue: null,
        npvAtHurdle: null,
        irrEquity: null,
        paybackYears: null,
        totalProfit: null,
        year1: null,
      };
      const infeasible = (reason: string) => {
        row.feasible = false;
        row.reason = reason;
        table.push(row);
      };
      if (kwp === 0 && kwh === 0) {
        infeasible("empty system");
        continue;
      }
      if (input.site.existingKwp + kwp > input.constraints.maxKwp + 1e-9) {
        infeasible("exceeds the PV limit");
        continue;
      }
      if (!priced) {
        infeasible("no catalog combination");
        continue;
      }
      if (input.constraints.budgetExVat !== undefined && capexExVat > input.constraints.budgetExVat) {
        infeasible("over budget");
        continue;
      }
      if (input.constraints.minStorageKwh !== undefined && kwh < input.constraints.minStorageKwh) {
        infeasible("below the backup floor");
        continue;
      }
      if (fitError || !fit) {
        infeasible(fitError ?? "no feed-in rate");
        continue;
      }
      const battery: BatterySpec | null =
        kwh > 0
          ? {
              ...input.batteryTemplate,
              nominalKwh: kwh,
              inverterKw: Math.max(input.batteryTemplate.cRate * kwh, 1e-6),
            }
          : null;
      const t = simulate({ ...common, pv, battery }).totals;
      const sold1 = Math.max(0, t.pvExport - baseline.pvExport);
      const savings1 = baseline.billIls - t.billIls;
      const gen1 = Math.max(0, baseline.unserved - t.unserved);
      const newPv1 = t.pv - baseline.pv;
      const energy: YearEnergy[] = Array.from({ length: horizon }, (_, k) => {
        const f = pvFactor(k + 1, input.degradation);
        const bf = batteryFactor(k + 1, input.degradation, input.finance.batteryReplacementYears ?? []);
        return {
          pvKwh: newPv1 * f,
          soldKwh: sold1 * f,
          premiumKwh: sold1 * f,
          billSavingsIls: savings1 * f,
          avoidedGeneratorKwh: gen1 * bf,
        };
      });
      const fin = runCashFlow({
        ...input.finance,
        vatRate: vat,
        capexExVat: capex,
        replacements: replacementsOf(input.replacementRule, capex),
        installedKwp: kwp,
        storageNominalKwh: kwh,
        fitAgorotByYear: fit,
        premiumAgorotByYear: premium,
        energy,
        tax: {
          individualByYear: tax.individualByYear,
          ...(tax.corporate ? { corporate: tax.corporate } : {}),
          lossCarryForward: input.finance.tax?.lossCarryForward ?? false,
          replacementTax: input.finance.tax?.replacementTax ?? "expense",
          nonProfitIncomeTaxRate: input.finance.tax?.nonProfitIncomeTaxRate ?? null,
        },
      });
      row.npvAtHurdle = npv(input.hurdleRate, fin.equityFlows);
      row.irrEquity = fin.metrics.irrEquity;
      row.paybackYears = fin.metrics.paybackYears;
      row.totalProfit = fin.metrics.totalProfit;
      row.year1 = {
        selfConsumedKwh: t.direct + t.batteryToLoad - (baseline.direct + baseline.batteryToLoad),
        exportKwh: sold1,
        billSavingsIls: savings1,
        batteryCycles: t.equivalentFullCycles,
      };
      row.objectiveValue = score(input.objective, row);
      table.push(row);
    }
  }

  input.onProgress?.(1);
  const feasible = table.filter(
    (r) => r.feasible && r.objectiveValue !== null && Number.isFinite(r.objectiveValue),
  );
  if (feasible.length === 0)
    throw new EngineError("NO_DATA", "No feasible candidate: check the limits and the candidate lists.");
  const tol = input.tieTolerance ?? 0.005;
  const ranked = feasible.slice().sort((a, b) => {
    const d = b.objectiveValue! - a.objectiveValue!;
    const scale = Math.max(Math.abs(a.objectiveValue!), Math.abs(b.objectiveValue!), 1e-9);
    if (Math.abs(d) <= tol * scale) return a.capexExVat - b.capexExVat;
    return d;
  });
  const top = ranked.slice(0, input.exactTop ?? 4);
  const exact = top.map((row) => {
    const capex = capexOf(input, row.kwp, row.storageKwh)!;
    const battery: BatterySpec | null =
      row.storageKwh > 0
        ? {
            ...input.batteryTemplate,
            nominalKwh: row.storageKwh,
            inverterKw: Math.max(input.batteryTemplate.cRate * row.storageKwh, 1e-6),
          }
        : null;
    const r = evaluateDesign(
      asDesign(input, row.kwp, battery, capex, replacementsOf(input.replacementRule, capex)),
      prepared,
    );
    return { ...r, kwp: row.kwp, storageKwh: row.storageKwh };
  });
  const best = exact[0]!;
  const noStorage = feasible
    .filter((r) => r.storageKwh === 0)
    .sort((a, b) => b.objectiveValue! - a.objectiveValue!)[0];
  const rationale =
    best.storageKwh === 0
      ? "The best candidate has no storage: in this scan, storage did not improve the objective after its cost, losses and replacement."
      : noStorage
        ? `Storage improves the objective over the best PV-only option (${noStorage.kwp} kWp).`
        : "Every feasible candidate includes storage (backup floor or limits).";
  return { best, alternatives: exact.slice(1), table, provenance, warnings, rationale };
}
