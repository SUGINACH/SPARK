import { israelRegulation } from "@spark/regulation";
import { describe, expect, it } from "vitest";
import { buildHourContext } from "../src/context/hour-context";
import { evaluateDesign, type DesignInput } from "../src/design/evaluate";
import { designSensitivity, sensitivityVariables, withVariable } from "../src/design/sensitivity";
import { propertyType } from "../src/profiles/property-types";
import { profileFromTotal } from "../src/profiles/synthesize";
import { pvPerKwpSine, PROTOTYPE_MONTHLY_FACTORS } from "../src/pv/sine";
import { DEFAULT_POLICY } from "../src/simulate/balance";
import { localYearGrid } from "../src/time/grid";
import { TimeZone } from "../src/time/tz";

const IL = TimeZone.of("Asia/Jerusalem");
const reg = israelRegulation();
const grid = localYearGrid(IL, 2026);
const ctx = buildHourContext(grid, IL, reg);
const location = { lat: 31.7683, lon: 35.2137 };
const load = profileFromTotal(ctx, 150_000, propertyType("yeshiva_dormitory")).series;
const pvPerKwp = pvPerKwpSine(grid, IL, {
  annualKwhPerKwp: 1600,
  monthlyFactors: PROTOTYPE_MONTHLY_FACTORS,
  shapeExponent: 1,
  location,
});

/** A fictional institution with PV and storage under the surplus model; illustrative costs (D-14). */
function design(overrides: Partial<DesignInput> = {}): DesignInput {
  return {
    regulation: reg,
    site: { location, load, pvPerKwp, existingKwp: 0 },
    system: {
      kwp: 60,
      battery: {
        nominalKwh: 100,
        depthOfDischarge: 0.95,
        chargeEfficiency: 0.93,
        dischargeEfficiency: 0.94,
        cRate: 0.5,
        inverterKw: 50,
      },
    },
    tariffPlan: { kind: "tou", voltage: "LV" },
    metering: "selfConsumptionSurplus",
    policy: DEFAULT_POLICY,
    connectionRequestDate: "2026-06-01",
    fit: { track: "staircase" },
    urbanPremium: { eligible: false },
    degradation: { pvAnnual: 0.004, batteryAnnual: 0.02 },
    finance: {
      horizonYears: 25,
      firstYear: 2027,
      customer: { kind: "nonProfit", vatReclaim: false, marginalTaxRate: 0 },
      capexExVat: { pv: 60 * 2600, storage: 100 * 1500, other: 0 },
      opex: { pvPerKwp: 60, storagePerKwh: 10, fixed: 0, insurance: 1000 },
      replacements: [{ year: 13, costExVat: 60 * 2600 * 0.12, label: "inverter" }],
      escalation: { cpi: 0.02, retail: 0.01 },
      loan: null,
      discountRate: 0.05,
      tax: { nonProfitIncomeTaxRate: 0 },
    },
    ...overrides,
  };
}

describe("one-at-a-time sensitivity (SIZ-10)", () => {
  const input = design();
  const r = designSensitivity(input);
  const row = (v: string) => r.rows.find((x) => x.variable === v)!;

  it("starts from the design as evaluated", () => {
    const base = evaluateDesign(input).finance.metrics;
    expect(r.base.npvEquity).toBeCloseTo(base.npvEquity, 6);
    expect(r.base.irrEquity).toBeCloseTo(base.irrEquity!, 9);
    expect(r.rows.map((x) => x.variable)).toEqual([
      "capex",
      "yield",
      "tariff",
      "retailEscalation",
      "cpi",
      "discountRate",
      "batteryDegradation",
    ]);
  });

  it("moves each value by its step around the base", () => {
    expect(row("capex")).toMatchObject({ kind: "relative", base: 1, low: 0.9, high: 1.1 });
    expect(row("retailEscalation").low).toBeCloseTo(0, 12);
    expect(row("retailEscalation").high).toBeCloseTo(0.02, 12);
    expect(row("discountRate").low).toBeCloseTo(0.04, 12);
    expect(row("batteryDegradation").high).toBeCloseTo(0.03, 12);
  });

  it("each point equals a full evaluation with that one value changed", () => {
    const capexHigh = evaluateDesign(withVariable(input, "capex", 1.1)).finance.metrics.npvEquity;
    expect(row("capex").atHigh.npvEquity).toBeCloseTo(capexHigh, 6);
    const yieldLow = evaluateDesign({
      ...input,
      site: { ...input.site, pvPerKwp: pvPerKwp.map((x) => x * 0.9) },
    }).finance.metrics.npvEquity;
    expect(row("yield").atLow.npvEquity).toBeCloseTo(yieldLow, 6);
  });

  it("reuses the simulation only where the energy cannot change", () => {
    for (const v of ["capex", "retailEscalation", "cpi", "discountRate"] as const) {
      const x = row(v);
      const full = evaluateDesign(withVariable(input, v, x.high)).finance.metrics;
      expect(x.atHigh.npvEquity).toBeCloseTo(full.npvEquity, 6);
      expect(x.atHigh.irrEquity).toBeCloseTo(full.irrEquity!, 9);
    }
    const degr = evaluateDesign(withVariable(input, "batteryDegradation", 0.03)).finance.metrics;
    expect(row("batteryDegradation").atHigh.npvEquity).toBeCloseTo(degr.npvEquity, 6);
    expect(() =>
      evaluateDesign(input, undefined, { energyByYear: [], year1: evaluateDesign(input).year1 }),
    ).toThrow(/does not cover the horizon/);
  });

  it("moves the metrics the way the economics say", () => {
    expect(row("capex").atHigh.npvEquity).toBeLessThan(r.base.npvEquity);
    expect(row("capex").atLow.npvEquity).toBeGreaterThan(r.base.npvEquity);
    expect(row("yield").atHigh.npvEquity).toBeGreaterThan(r.base.npvEquity);
    expect(row("tariff").atHigh.npvEquity).toBeGreaterThan(r.base.npvEquity);
    expect(row("retailEscalation").atHigh.npvEquity).toBeGreaterThan(r.base.npvEquity);
    expect(row("batteryDegradation").atHigh.npvEquity).toBeLessThan(r.base.npvEquity);
    // the discount rate changes the present value, not the cash flows: IRR and payback stay put
    expect(row("discountRate").atHigh.npvEquity).toBeLessThan(r.base.npvEquity);
    expect(row("discountRate").atHigh.irrEquity).toBeCloseTo(r.base.irrEquity!, 9);
    expect(row("discountRate").atHigh.paybackYears).toBe(r.base.paybackYears);
  });

  it("offers only the variables that can change this design", () => {
    const pvOnly = design({ system: { kwp: 60, battery: null }, metering: "fullSale" });
    expect(sensitivityVariables(pvOnly)).not.toContain("batteryDegradation");
    expect(sensitivityVariables(pvOnly)).not.toContain("loanRate");
    const withLoan = design({
      finance: { ...design().finance, loan: { fraction: 0.6, rate: 0.055, years: 10 } },
    });
    expect(sensitivityVariables(withLoan)).toContain("loanRate");
    const loan = designSensitivity(withLoan, { variables: ["loanRate"] }).rows[0]!;
    expect(loan.low).toBeCloseTo(0.045, 12);
    expect(loan.atHigh.npvEquity).toBeLessThan(loan.atLow.npvEquity);
  });

  it("stops rates that cannot be negative at zero, and accepts other steps", () => {
    const zero = design({ finance: { ...design().finance, discountRate: 0.005 } });
    const s = designSensitivity(zero, {
      variables: ["discountRate", "capex"],
      steps: { capex: { kind: "relative", step: 0.2 } },
    });
    expect(s.rows[0]!.low).toBe(0);
    expect(s.rows[1]).toMatchObject({ low: 0.8, high: 1.2 });
    expect(() => designSensitivity(zero, { steps: { cpi: { kind: "absolute", step: 0 } } })).toThrow(
      /step must be positive/,
    );
  });
});
