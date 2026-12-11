import type { CorporateTax, IndividualTax } from "@spark/regulation";
import { z } from "zod";
import { EngineError, type EngineWarning } from "../errors";
import { node, type ExplainNode } from "../explain/tree";
import { irr, lcoe, mirr, npv, paybackYears, pmt } from "./functions";

/**
 * Annual cash flow, financing and tax (CALC-18), metrics (CALC-19), nominal model by default (CALC-20, D-06).
 * Corrections vs. the prototype: interest-only deduction (V-03), individual tax base = electricity sales
 * with three tracks (V-04), VAT on every cost for customers who cannot reclaim it (V-05), storage O&M per kWh
 * (V-06), bill savings valued with VAT for those customers (V-37). Tax values need CPA approval (D-01).
 */

export const YearEnergy = z.object({
  /** Production of the new system (kWh). */
  pvKwh: z.number().min(0),
  /** Energy paid at the feed-in rate (kWh). */
  soldKwh: z.number().min(0),
  /** Energy eligible for the urban premium (kWh). */
  premiumKwh: z.number().min(0),
  /** Bill reduction at base-year prices, ILS excl. VAT (may be negative). */
  billSavingsIls: z.number(),
  /** Energy the battery supplied in holy windows instead of a generator (kWh). */
  avoidedGeneratorKwh: z.number().min(0),
});
export type YearEnergy = z.infer<typeof YearEnergy>;

const Rate = z.number().min(-0.5).max(1);

export const FinanceInput = z.object({
  horizonYears: z.number().int().min(1).max(40),
  /** Calendar year of operating year 1. */
  firstYear: z.number().int().min(2000).max(2100),
  customer: z.object({
    kind: z.enum(["individual", "business", "nonProfit"]),
    vatReclaim: z.boolean(),
    /** Marginal income-tax rate of an individual (for the exemption and regular tracks). */
    marginalTaxRate: Rate.default(0.35),
  }),
  vatRate: Rate,
  capexExVat: z.object({ pv: z.number().min(0), storage: z.number().min(0), other: z.number().min(0) }),
  installedKwp: z.number().min(0),
  storageNominalKwh: z.number().min(0),
  /** Base-year prices excl. VAT, per year (D-14: set by each company). */
  opex: z.object({
    pvPerKwp: z.number().min(0),
    storagePerKwh: z.number().min(0),
    fixed: z.number().min(0),
    insurance: z.number().min(0),
  }),
  replacements: z.array(
    z.object({ year: z.number().int().min(1), costExVat: z.number().min(0), label: z.string() }),
  ),
  escalation: z.object({ cpi: Rate, retail: Rate }),
  /** Feed-in rate (agorot/kWh) per operating year; nominal, 0 after the term. */
  fitAgorotByYear: z.array(z.number().min(0)),
  /** Urban premium (agorot/kWh) per operating year, already prorated around its end date. */
  premiumAgorotByYear: z.array(z.number().min(0)),
  generatorCostPerKwhExVat: z.number().min(0).default(0),
  loan: z
    .object({ fraction: z.number().min(0).max(1), rate: Rate, years: z.number().int().min(1).max(30) })
    .nullable(),
  discountRate: Rate,
  financeRate: Rate.default(0.05),
  reinvestRate: Rate.default(0.03),
  energy: z.array(YearEnergy).min(1),
  tax: z.object({
    /** Per calendar year (first entry = firstYear); the last entry is reused for later years. */
    individualByYear: z.array(z.custom<IndividualTax>()).default([]),
    corporate: z.custom<CorporateTax>().optional(),
    /** Depreciation for the individual regular track (defaults to the corporate rule). */
    individualDepreciation: z
      .object({ ratePerYear: z.number().min(0).max(1), years: z.number().int().min(1) })
      .optional(),
    nonProfitIncomeTaxRate: z.number().min(0).max(1).nullable().default(null),
    lossCarryForward: z.boolean().default(false),
    /** Replacement costs: deducted in the year they occur (default) or not deducted (prototype parity). */
    replacementTax: z.enum(["expense", "none"]).default("expense"),
  }),
});
export type FinanceInput = z.input<typeof FinanceInput>;
type FinanceParsed = z.infer<typeof FinanceInput>;

export interface YearRow {
  year: number;
  opYear: number;
  sales: number;
  premium: number;
  savings: number;
  generator: number;
  opex: number;
  replacement: number;
  depreciation: number;
  interest: number;
  principal: number;
  tax: number;
  taxUnlevered: number;
  equityCf: number;
  projectCf: number;
  cumulativeEquity: number;
}

export type IndividualTrack = "exemption" | "flat" | "regular";

export interface FinanceResult {
  capex0: number;
  loanAmount: number;
  vatFactor: number;
  rows: YearRow[];
  equityFlows: number[];
  projectFlows: number[];
  metrics: {
    npvEquity: number;
    npvProject: number;
    irrEquity: number | null;
    irrProject: number | null;
    mirrEquity: number | null;
    paybackYears: number | null;
    lcoeIlsPerKwh: number | null;
    totalProfit: number;
  };
  individualTracks?: { track: IndividualTrack; presentValueOfTax: number; totalTax: number }[];
  chosenTrack?: IndividualTrack;
  warnings: EngineWarning[];
  explain: ExplainNode;
}

function individualTax(
  track: IndividualTrack,
  sales: number,
  deductible: number,
  p: IndividualTax,
  marginal: number,
): number {
  switch (track) {
    case "exemption": {
      const e = p.exemption.ceiling;
      // above the ceiling: no exemption at all, or (the 2016 bill) an exemption that shrinks to nothing
      const exempt =
        p.exemption.phaseOut === "none" ? (sales <= e ? sales : 0) : Math.max(0, e - Math.max(0, sales - e));
      return Math.max(0, sales - exempt) * marginal;
    }
    case "flat":
      return (
        p.flatTrack.rate * Math.min(sales, p.flatTrack.cap) + marginal * Math.max(0, sales - p.flatTrack.cap)
      );
    case "regular":
      return Math.max(0, sales - deductible) * marginal;
  }
}

export function runCashFlow(raw: FinanceInput): FinanceResult {
  const input: FinanceParsed = FinanceInput.parse(raw);
  const warnings: EngineWarning[] = [];
  const n = input.horizonYears;
  if (input.energy.length < n) {
    throw new EngineError("INVALID_INPUT", `energy has ${input.energy.length} years, the horizon is ${n}.`);
  }
  if (input.fitAgorotByYear.length < n || input.premiumAgorotByYear.length < n) {
    throw new EngineError("INVALID_INPUT", "Feed-in and premium schedules must cover the horizon.");
  }
  const vf = input.customer.vatReclaim ? 1 : 1 + input.vatRate;
  const capexExVat = input.capexExVat.pv + input.capexExVat.storage + input.capexExVat.other;
  const capex0 = capexExVat * vf;
  const loanAmount = input.loan ? input.loan.fraction * capex0 : 0;
  const payment = input.loan && loanAmount > 0 ? -pmt(input.loan.rate, input.loan.years, loanAmount) : 0;

  const corp = input.tax.corporate;
  const depRule =
    input.customer.kind === "individual"
      ? (input.tax.individualDepreciation ??
        (corp ? { ratePerYear: corp.depreciation.ratePerYear, years: corp.depreciation.years } : null))
      : corp
        ? { ratePerYear: corp.depreciation.ratePerYear, years: corp.depreciation.years }
        : null;
  if (input.customer.kind === "business" && !corp) {
    throw new EngineError(
      "MISSING_PARAMETER",
      "Corporate tax parameters are required for a business customer.",
    );
  }
  if (input.customer.kind === "individual" && input.tax.individualByYear.length === 0) {
    throw new EngineError(
      "MISSING_PARAMETER",
      "Individual tax parameters are required for an individual customer.",
    );
  }
  if (input.customer.kind === "nonProfit" && input.tax.nonProfitIncomeTaxRate === null) {
    warnings.push({
      code: "NONPROFIT_TAX_UNSET",
      message: "Income tax for a non-profit is not determined (D-01); computed as zero until a CPA sets it.",
      severity: "warning",
    });
  }
  if (input.customer.kind === "individual" && input.tax.individualByYear.length < n) {
    warnings.push({
      code: "TAX_PARAMS_EXTRAPOLATED",
      message: `Tax parameters are loaded for ${input.tax.individualByYear.length} year(s); later years reuse the last known values.`,
      severity: "info",
    });
  }

  // Pass 1: operating items per year (before tax).
  interface Pre {
    sales: number;
    premium: number;
    savings: number;
    generator: number;
    opex: number;
    replacement: number;
    depreciation: number;
    interest: number;
    principal: number;
  }
  const pre: Pre[] = [];
  let balance = loanAmount;
  for (let y = 1; y <= n; y++) {
    const e = input.energy[y - 1]!;
    const cpi = (1 + input.escalation.cpi) ** (y - 1);
    const retail = (1 + input.escalation.retail) ** (y - 1);
    const sales = (e.soldKwh * input.fitAgorotByYear[y - 1]!) / 100;
    const premium = (e.premiumKwh * input.premiumAgorotByYear[y - 1]!) / 100;
    const savings = e.billSavingsIls * retail * vf;
    const generator = e.avoidedGeneratorKwh * input.generatorCostPerKwhExVat * cpi * vf;
    const o = input.opex;
    const opex =
      (input.installedKwp * o.pvPerKwp + input.storageNominalKwh * o.storagePerKwh + o.fixed + o.insurance) *
      cpi *
      vf;
    const replacement =
      input.replacements.filter((r) => r.year === y).reduce((s, r) => s + r.costExVat, 0) * cpi * vf;
    const depreciation = depRule && y <= depRule.years ? capexExVat * depRule.ratePerYear : 0;
    let interest = 0;
    let principal = 0;
    if (input.loan && y <= input.loan.years && balance > 0) {
      interest = balance * input.loan.rate;
      principal = payment - interest;
      balance -= principal;
    }
    pre.push({ sales, premium, savings, generator, opex, replacement, depreciation, interest, principal });
  }

  // Taxes.
  const taxLevered = new Array<number>(n).fill(0);
  const taxUnlevered = new Array<number>(n).fill(0);
  let individualTracks: FinanceResult["individualTracks"];
  let chosenTrack: IndividualTrack | undefined;
  if (input.customer.kind === "individual") {
    const params = (y: number) =>
      input.tax.individualByYear[Math.min(y - 1, input.tax.individualByYear.length - 1)]!;
    const tracks: IndividualTrack[] = ["exemption", "flat", "regular"];
    const repl = (p: Pre) => (input.tax.replacementTax === "expense" ? p.replacement : 0);
    const perTrack = tracks.map((track) => {
      const levered = pre.map((p, i) => {
        const sales = p.sales + p.premium;
        const deductible = p.opex + repl(p) + p.depreciation + p.interest;
        return individualTax(track, sales, deductible, params(i + 1), input.customer.marginalTaxRate);
      });
      const unlevered = pre.map((p, i) => {
        const sales = p.sales + p.premium;
        const deductible = p.opex + repl(p) + p.depreciation;
        return individualTax(track, sales, deductible, params(i + 1), input.customer.marginalTaxRate);
      });
      return {
        track,
        levered,
        unlevered,
        pv: npv(input.discountRate, [0, ...levered]),
        total: levered.reduce((s, v) => s + v, 0),
      };
    });
    const best = perTrack.reduce((a, b) => (b.pv < a.pv - 1e-9 ? b : a));
    chosenTrack = best.track;
    best.levered.forEach((v, i) => (taxLevered[i] = v));
    best.unlevered.forEach((v, i) => (taxUnlevered[i] = v));
    individualTracks = perTrack.map((t) => ({ track: t.track, presentValueOfTax: t.pv, totalTax: t.total }));
  } else if (input.customer.kind === "business") {
    const rate = corp!.rate;
    let lossL = 0;
    let lossU = 0;
    const replDeductible = input.tax.replacementTax === "expense";
    pre.forEach((p, i) => {
      const base =
        p.sales +
        p.premium +
        p.savings +
        p.generator -
        p.opex -
        p.depreciation -
        (replDeductible ? p.replacement : 0);
      let tl = base - p.interest;
      let tu = base;
      if (input.tax.lossCarryForward) {
        tl -= lossL;
        tu -= lossU;
        lossL = Math.max(0, -tl);
        lossU = Math.max(0, -tu);
      }
      taxLevered[i] = Math.max(0, tl) * rate;
      taxUnlevered[i] = Math.max(0, tu) * rate;
    });
  } else {
    const rate = input.tax.nonProfitIncomeTaxRate ?? 0;
    pre.forEach((p, i) => {
      const base = Math.max(0, p.sales + p.premium - p.opex - p.replacement);
      taxLevered[i] = base * rate;
      taxUnlevered[i] = base * rate;
    });
  }

  const rows: YearRow[] = [];
  const equityFlows = [-(capex0 - loanAmount)];
  const projectFlows = [-capex0];
  let cumulative = equityFlows[0]!;
  pre.forEach((p, i) => {
    const operating = p.sales + p.premium + p.savings + p.generator - p.opex - p.replacement;
    const equityCf = operating - taxLevered[i]! - p.interest - p.principal;
    const projectCf = operating - taxUnlevered[i]!;
    cumulative += equityCf;
    equityFlows.push(equityCf);
    projectFlows.push(projectCf);
    rows.push({
      year: input.firstYear + i,
      opYear: i + 1,
      ...p,
      tax: taxLevered[i]!,
      taxUnlevered: taxUnlevered[i]!,
      equityCf,
      projectCf,
      cumulativeEquity: cumulative,
    });
  });

  const costs = [capex0, ...pre.map((p) => p.opex + p.replacement)];
  const energy = [0, ...input.energy.slice(0, n).map((e) => e.pvKwh)];
  const metrics = {
    npvEquity: npv(input.discountRate, equityFlows),
    npvProject: npv(input.discountRate, projectFlows),
    irrEquity: irr(equityFlows),
    irrProject: irr(projectFlows),
    mirrEquity: mirr(equityFlows, input.financeRate, input.reinvestRate),
    paybackYears: paybackYears(equityFlows),
    lcoeIlsPerKwh: lcoe(costs, energy, input.discountRate),
    totalProfit: equityFlows.reduce((s, v) => s + v, 0),
  };
  if (metrics.irrEquity === null) {
    warnings.push({
      code: "NO_IRR",
      message: "The cash flow has no internal rate of return (no sign change).",
      severity: "info",
    });
  }

  const y1 = rows[0]!;
  const e1 = input.energy[0]!;
  const explain = node("npvEquity", "Σ CF_y / (1+r)^y", metrics.npvEquity, "ILS", [
    node("capex0", "Σ capex excl. VAT × (1 + VAT if not reclaimable)", capex0, "ILS", [
      node("capexExVat", "PV + storage + other", capexExVat, "ILS"),
      node("vatFactor", input.customer.vatReclaim ? "VAT reclaimed" : "1 + VAT", vf, "×"),
    ]),
    node("loan", "fraction × capex0; interest-only tax deduction (V-03)", loanAmount, "ILS"),
    node("sales1", "sold kWh × feed-in rate", y1.sales, "ILS", [
      node("soldKwh1", "from the hourly simulation", e1.soldKwh, "kWh"),
      node("fitRate1", "staircase / track by request date", input.fitAgorotByYear[0]!, "agorot/kWh"),
    ]),
    node("premium1", "eligible kWh × urban premium", y1.premium, "ILS"),
    node(
      "savings1",
      "bill without − bill with system" + (vf > 1 ? " × (1 + VAT) (V-37)" : ""),
      y1.savings,
      "ILS",
    ),
    node("generator1", "battery energy in windows × generator cost", y1.generator, "ILS"),
    node("opex1", "kWp × o_pv + kWh × o_storage + fixed + insurance (V-06)", y1.opex, "ILS"),
    node(
      "tax1",
      chosenTrack ? `individual track: ${chosenTrack}` : input.customer.kind,
      y1.tax,
      "ILS",
      undefined,
      {
        confidence: "unverified",
        note: "Tax rules await CPA approval (D-01).",
      },
    ),
    node("discountRate", "nominal discount rate (D-06)", input.discountRate, "rate"),
  ]);

  return {
    capex0,
    loanAmount,
    vatFactor: vf,
    rows,
    equityFlows,
    projectFlows,
    metrics,
    ...(individualTracks ? { individualTracks, chosenTrack: chosenTrack! } : {}),
    warnings,
    explain,
  };
}
