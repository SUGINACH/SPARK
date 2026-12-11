import { israelRegulation } from "@spark/regulation";
import { describe, expect, it } from "vitest";
import { runCashFlow, type FinanceInput, type YearEnergy } from "../src/finance/cashflow";

const reg = israelRegulation();
const corporate2026 = reg.corporateTax(2026).value;
const individual2026 = reg.individualTax(2026).value;

/** Prototype scenario "bizPV" (doc 04 §3, V-03): business, 100 kWp, 80% loan at 7% for 10 years. */
function bizPv(): FinanceInput {
  const kwp = 100;
  const yieldPerKwp = 1600 * 0.95;
  const energy: YearEnergy[] = Array.from({ length: 25 }, (_, i) => {
    const deg = i === 0 ? 1 : Math.max(0, 1 - 0.0025 * i);
    const kwh = yieldPerKwp * kwp * deg;
    return { pvKwh: kwh, soldKwh: kwh, premiumKwh: kwh, billSavingsIls: 0, avoidedGeneratorKwh: 0 };
  });
  return {
    horizonYears: 25,
    firstYear: 2027,
    customer: { kind: "business", vatReclaim: true, marginalTaxRate: 0.35 },
    vatRate: 0.18,
    capexExVat: { pv: 240_000, storage: 0, other: 0 },
    installedKwp: kwp,
    storageNominalKwh: 0,
    opex: { pvPerKwp: 80, storagePerKwh: 0, fixed: 0, insurance: 0 },
    replacements: [{ year: 14, costExVat: 36_000, label: "inverter" }],
    escalation: { cpi: 0, retail: 0 },
    // the prototype's 2025 staircase value for P0=0, P1=100: (15×48 + 85×39.36)/100
    fitAgorotByYear: Array(25).fill(40.656),
    premiumAgorotByYear: Array.from({ length: 25 }, (_, i) => (i < 17 ? 6 : 0)),
    loan: { fraction: 0.8, rate: 0.07, years: 10 },
    discountRate: 0.035,
    energy,
    tax: { corporate: corporate2026, replacementTax: "none" },
  };
}

describe("cash flow (CALC-18) against the doc-04 vectors", () => {
  it("V-03: interest-only deduction gives NPV 511,418 and IRR 70.76% in the bizPV scenario", () => {
    const r = runCashFlow(bizPv());
    expect(r.metrics.npvEquity).toBeCloseTo(511_418, -1);
    expect(r.metrics.irrEquity! * 100).toBeCloseTo(70.76, 1);
    // principal is never deducted: taxable year 1 = sales − opex − depreciation − interest
    const y1 = r.rows[0]!;
    expect(y1.interest).toBeCloseTo(0.8 * 240_000 * 0.07, 6);
    const taxable = y1.sales + y1.premium - y1.opex - y1.depreciation - y1.interest;
    expect(y1.tax).toBeCloseTo(Math.max(0, taxable) * 0.23, 6);
  });

  it("expensing the replacement (default) can only lower tax", () => {
    const parity = runCashFlow(bizPv());
    const expensed = runCashFlow({ ...bizPv(), tax: { corporate: corporate2026 } });
    expect(expensed.rows[13]!.tax).toBeLessThan(parity.rows[13]!.tax);
    expect(expensed.metrics.npvEquity).toBeGreaterThan(parity.metrics.npvEquity);
  });
});

describe("VAT by customer status (V-05, V-37)", () => {
  const energy = Array.from({ length: 10 }, () => ({
    pvKwh: 15_000,
    soldKwh: 0,
    premiumKwh: 0,
    billSavingsIls: 5_000,
    avoidedGeneratorKwh: 100,
  }));
  const input = (vatReclaim: boolean, kind: "individual" | "business" | "nonProfit"): FinanceInput => ({
    horizonYears: 10,
    firstYear: 2027,
    customer: { kind, vatReclaim, marginalTaxRate: 0.31 },
    vatRate: 0.18,
    capexExVat: { pv: 40_000, storage: 20_000, other: 0 },
    installedKwp: 10,
    storageNominalKwh: 20,
    opex: { pvPerKwp: 50, storagePerKwh: 10, fixed: 100, insurance: 200 },
    replacements: [{ year: 8, costExVat: 6_000, label: "inverter" }],
    escalation: { cpi: 0.02, retail: 0.01 },
    fitAgorotByYear: Array(10).fill(48),
    premiumAgorotByYear: Array(10).fill(0),
    generatorCostPerKwhExVat: 2,
    loan: null,
    discountRate: 0.05,
    energy,
    tax: { individualByYear: [individual2026], corporate: corporate2026, nonProfitIncomeTaxRate: 0 },
  });

  it("adds VAT to every cost and to the savings when the customer cannot reclaim it", () => {
    const priv = runCashFlow(input(false, "individual"));
    const biz = runCashFlow(input(true, "business"));
    expect(priv.capex0).toBeCloseTo(60_000 * 1.18, 6);
    expect(biz.capex0).toBeCloseTo(60_000, 6);
    expect(priv.rows[0]!.opex).toBeCloseTo((10 * 50 + 20 * 10 + 100 + 200) * 1.18, 6);
    expect(priv.rows[7]!.replacement).toBeCloseTo(6_000 * 1.02 ** 7 * 1.18, 6);
    expect(priv.rows[0]!.savings).toBeCloseTo(5_000 * 1.18, 6); // V-37
    expect(priv.rows[1]!.savings).toBeCloseTo(5_000 * 1.01 * 1.18, 6);
    expect(biz.rows[0]!.savings).toBeCloseTo(5_000, 6);
    expect(priv.rows[0]!.generator).toBeCloseTo(100 * 2 * 1.18, 6);
  });

  it("taxes an individual on electricity sales only, choosing the cheapest track (V-04)", () => {
    const priv = runCashFlow(input(false, "individual"));
    // sales are zero here: savings are not income for an individual
    expect(priv.rows.every((r) => r.tax === 0)).toBe(true);
    const selling = runCashFlow({
      ...input(false, "individual"),
      energy: energy.map((e) => ({ ...e, soldKwh: 150_000 })),
    });
    const sales = 150_000 * 0.48; // 72,000 ILS
    const tracks = Object.fromEntries(selling.individualTracks!.map((t) => [t.track, t.totalTax / 10]));
    const ceiling = individual2026.exemption.ceiling;
    expect(tracks.flat).toBeCloseTo(0.1 * sales, 6);
    // above the ceiling the enacted law leaves no exemption: the whole income is taxed in that track
    expect(individual2026.exemption.phaseOut).toBe("none");
    expect(sales).toBeGreaterThan(ceiling);
    expect(tracks.exemption).toBeCloseTo(sales * 0.31, 6);
    expect(selling.chosenTrack).toBe("flat");
  });

  it("exempts income within the ceiling, and can model the bill's shrinking exemption", () => {
    const ceiling = individual2026.exemption.ceiling;
    const sell = (ils: number, tax = individual2026) =>
      runCashFlow({
        ...input(false, "individual"),
        tax: { individualByYear: [tax] },
        energy: energy.map((e) => ({ ...e, soldKwh: ils / 0.48 })),
      }).individualTracks!.find((t) => t.track === "exemption")!.totalTax / 10;
    expect(sell(ceiling - 100)).toBeCloseTo(0, 6);
    const bill = {
      ...individual2026,
      exemption: {
        ...individual2026.exemption,
        phaseOut: "oneForOneAboveCeilingUntilZeroAtTwiceCeiling" as const,
      },
    };
    const income = ceiling + 1_000;
    expect(sell(income, bill)).toBeCloseTo((income - (ceiling - 1_000)) * 0.31, 6);
  });

  it("warns when a non-profit's income tax is not set (D-01)", () => {
    const r = runCashFlow({ ...input(false, "nonProfit"), tax: { nonProfitIncomeTaxRate: null } });
    expect(r.warnings.map((w) => w.code)).toContain("NONPROFIT_TAX_UNSET");
  });
});

describe("loss carry-forward and explanation", () => {
  it("carries business losses forward when enabled", () => {
    const base = bizPv();
    const heavy = {
      ...base,
      opex: { ...base.opex, fixed: 60_000 },
      loan: null,
      tax: { corporate: corporate2026, lossCarryForward: true },
    };
    const without = runCashFlow({ ...heavy, tax: { corporate: corporate2026 } });
    const withCarry = runCashFlow(heavy);
    const total = (r: ReturnType<typeof runCashFlow>) => r.rows.reduce((s, x) => s + x.tax, 0);
    expect(total(withCarry)).toBeLessThan(total(without));
  });

  it("explains the NPV with its inputs", () => {
    const r = runCashFlow(bizPv());
    expect(r.explain.id).toBe("npvEquity");
    const ids = r.explain.children!.map((c) => c.id);
    expect(ids).toEqual(
      expect.arrayContaining(["capex0", "sales1", "savings1", "opex1", "tax1", "discountRate"]),
    );
    expect(r.metrics.paybackYears).toBeGreaterThan(0);
    expect(r.metrics.lcoeIlsPerKwh).toBeGreaterThan(0);
  });
});
