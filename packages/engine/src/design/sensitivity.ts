import { EngineError } from "../errors";
import {
  evaluateDesign,
  prepareSite,
  type DesignInput,
  type DesignResult,
  type PreparedSite,
} from "./evaluate";

/**
 * One-at-a-time sensitivity of a design (SIZ-10): each assumption is moved to a lower and a higher value
 * while every other input keeps its base value, and the design is evaluated again. The site preparation
 * (hour context, prices, Shabbat windows) does not depend on these assumptions and is shared by all runs.
 *
 * The steps are analysis settings, not facts: they say "what if", and the result shows how far the
 * metrics move, not how likely each value is.
 */

export type SensitivityVariable =
  /** Investment and replacement costs, as a factor of the design's (1 = as designed). */
  | "capex"
  /** PV production per kWp, of the new system and of an existing one, as a factor (1 = as designed). */
  | "yield"
  /** The level of the customer's electricity prices (every hour alike), as a factor (1 = today's prices). */
  | "tariff"
  /** Annual change of the electricity price (an absolute rate). */
  | "retailEscalation"
  /** Annual consumer-price inflation (an absolute rate). */
  | "cpi"
  /** Discount rate of the present value (an absolute rate). */
  | "discountRate"
  /** Interest rate of the design's loan, when it has one (an absolute rate). */
  | "loanRate"
  /** Annual loss of battery capacity (an absolute rate). */
  | "batteryDegradation";

export interface SensitivityStep {
  /** "relative": the value is a factor and moves by ±step; "absolute": the rate moves by ±step. */
  kind: "relative" | "absolute";
  step: number;
}

export const DEFAULT_SENSITIVITY_STEPS: Readonly<Record<SensitivityVariable, SensitivityStep>> = {
  capex: { kind: "relative", step: 0.1 },
  yield: { kind: "relative", step: 0.1 },
  tariff: { kind: "relative", step: 0.1 },
  retailEscalation: { kind: "absolute", step: 0.01 },
  cpi: { kind: "absolute", step: 0.01 },
  discountRate: { kind: "absolute", step: 0.01 },
  loanRate: { kind: "absolute", step: 0.01 },
  batteryDegradation: { kind: "absolute", step: 0.01 },
};

export interface SensitivityMetrics {
  npvEquity: number;
  irrEquity: number | null;
  paybackYears: number | null;
}

export interface SensitivityRow extends SensitivityStep {
  variable: SensitivityVariable;
  /** The variable's value in the base case and at the two points (a factor for relative variables). */
  base: number;
  low: number;
  high: number;
  atLow: SensitivityMetrics;
  atHigh: SensitivityMetrics;
}

export interface SensitivityResult {
  base: SensitivityMetrics;
  rows: SensitivityRow[];
}

const metrics = (r: DesignResult): SensitivityMetrics => ({
  npvEquity: r.finance.metrics.npvEquity,
  irrEquity: r.finance.metrics.irrEquity,
  paybackYears: r.finance.metrics.paybackYears,
});

/** The variables that can change this design's result, in a fixed order. */
export function sensitivityVariables(input: DesignInput): SensitivityVariable[] {
  const c = input.finance.capexExVat;
  const out: SensitivityVariable[] = [];
  if (c.pv + c.storage + c.other > 0) out.push("capex");
  if (input.system.kwp > 0 || input.site.existingKwp > 0) out.push("yield");
  out.push("tariff", "retailEscalation", "cpi", "discountRate");
  if (input.finance.loan && input.finance.loan.fraction > 0) out.push("loanRate");
  if (input.system.battery) out.push("batteryDegradation");
  return out;
}

function baseValue(input: DesignInput, v: SensitivityVariable): number {
  switch (v) {
    case "capex":
    case "yield":
    case "tariff":
      return 1;
    case "retailEscalation":
      return input.finance.escalation.retail;
    case "cpi":
      return input.finance.escalation.cpi;
    case "discountRate":
      return input.finance.discountRate;
    case "loanRate":
      return input.finance.loan?.rate ?? 0;
    case "batteryDegradation":
      return input.degradation.batteryAnnual;
  }
}

/** Rates that cannot be negative stop at 0; the escalation rates can (prices may fall). */
const FLOOR: Partial<Record<SensitivityVariable, number>> = {
  capex: 0,
  yield: 0,
  tariff: 0,
  discountRate: 0,
  loanRate: 0,
  batteryDegradation: 0,
};

/**
 * The design with one variable set to `value` (a factor for relative variables). The price level is not an
 * input of the design but of its prepared site: see `evaluateWith`.
 */
export function withVariable(
  input: DesignInput,
  v: Exclude<SensitivityVariable, "tariff">,
  value: number,
): DesignInput {
  const f = input.finance;
  switch (v) {
    case "capex": {
      const c = f.capexExVat;
      return {
        ...input,
        finance: {
          ...f,
          capexExVat: { pv: c.pv * value, storage: c.storage * value, other: c.other * value },
          // replacements are priced as a share of the equipment, so they move with it
          replacements: f.replacements.map((r) => ({ ...r, costExVat: r.costExVat * value })),
        },
      };
    }
    case "yield": {
      const s = input.site;
      return {
        ...input,
        site: {
          ...s,
          pvPerKwp: s.pvPerKwp.map((x) => x * value),
          ...(s.existingPv ? { existingPv: s.existingPv.map((x) => x * value) } : {}),
        },
      };
    }
    case "retailEscalation":
      return { ...input, finance: { ...f, escalation: { ...f.escalation, retail: value } } };
    case "cpi":
      return { ...input, finance: { ...f, escalation: { ...f.escalation, cpi: value } } };
    case "discountRate":
      return { ...input, finance: { ...f, discountRate: value } };
    case "loanRate":
      return { ...input, finance: { ...f, loan: f.loan ? { ...f.loan, rate: value } : null } };
    case "batteryDegradation":
      return { ...input, degradation: { ...input.degradation, batteryAnnual: value } };
  }
}

/** Variables that change only the cash flow, not the energy: the base case's simulation is reused for them. */
const FINANCE_ONLY: ReadonlySet<SensitivityVariable> = new Set([
  "capex",
  "retailEscalation",
  "cpi",
  "discountRate",
  "loanRate",
]);

/** Evaluates the design with one variable set to `value`, reusing the prepared site (and `base`'s energy). */
export function evaluateWith(
  input: DesignInput,
  prepared: PreparedSite,
  v: SensitivityVariable,
  value: number,
  base?: DesignResult,
): DesignResult {
  if (v === "tariff") {
    // every hour's price scales alike; the battery still decides each day's grid charging against the
    // policy's margin in shekels, so a higher price level can make arbitrage worthwhile (as it would)
    return evaluateDesign(input, { ...prepared, prices: prepared.prices.map((x) => x * value) });
  }
  return evaluateDesign(
    withVariable(input, v, value),
    prepared,
    base && FINANCE_ONLY.has(v) ? base : undefined,
  );
}

export function designSensitivity(
  input: DesignInput,
  options: {
    variables?: SensitivityVariable[];
    steps?: Partial<Record<SensitivityVariable, SensitivityStep>>;
  } = {},
): SensitivityResult {
  const prepared = prepareSite(input);
  const baseResult = evaluateDesign(input, prepared);
  const base = metrics(baseResult);
  const variables = options.variables ?? sensitivityVariables(input);
  const rows = variables.map((variable): SensitivityRow => {
    const step = { ...DEFAULT_SENSITIVITY_STEPS[variable], ...options.steps?.[variable] };
    if (!(step.step > 0)) throw new EngineError("INVALID_INPUT", `The ${variable} step must be positive.`);
    const b = baseValue(input, variable);
    const floor = FLOOR[variable] ?? Number.NEGATIVE_INFINITY;
    const low = Math.max(floor, b - step.step);
    const high = b + step.step;
    return {
      variable,
      ...step,
      base: b,
      low,
      high,
      atLow: low === b ? base : metrics(evaluateWith(input, prepared, variable, low, baseResult)),
      atHigh: metrics(evaluateWith(input, prepared, variable, high, baseResult)),
    };
  });
  return { base, rows };
}
