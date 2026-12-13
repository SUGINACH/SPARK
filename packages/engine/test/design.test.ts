import { israelRegulation } from "@spark/regulation";
import { describe, expect, it } from "vitest";
import { buildHourContext } from "../src/context/hour-context";
import { evaluateDesign, type DesignInput } from "../src/design/evaluate";
import { searchSizes, type SearchInput } from "../src/design/search";
import { DEFAULT_HOLY_SETTINGS } from "../src/holy/windows";
import { propertyType } from "../src/profiles/property-types";
import { profileFromTotal } from "../src/profiles/synthesize";
import { unifySources } from "../src/profiles/unify";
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

/** A fictional institution: illustrative costs, not a recommendation (D-14). */
function design(overrides: Partial<DesignInput> = {}): DesignInput {
  return {
    regulation: reg,
    site: { location, load, pvPerKwp, existingKwp: 0 },
    system: { kwp: 60, battery: null },
    tariffPlan: { kind: "tou", voltage: "LV" },
    metering: "fullSale",
    policy: DEFAULT_POLICY,
    connectionRequestDate: "2026-06-01",
    fit: { track: "staircase" },
    urbanPremium: { eligible: true },
    degradation: { pvAnnual: 0.004, batteryAnnual: 0.02 },
    finance: {
      horizonYears: 25,
      firstYear: 2027,
      customer: { kind: "nonProfit", vatReclaim: false, marginalTaxRate: 0 },
      capexExVat: { pv: 60 * 2600, storage: 0, other: 0 },
      opex: { pvPerKwp: 60, storagePerKwh: 0, fixed: 0, insurance: 1000 },
      replacements: [{ year: 13, costExVat: 60 * 2600 * 0.12, label: "inverter" }],
      escalation: { cpi: 0.02, retail: 0.01 },
      loan: null,
      discountRate: 0.05,
      tax: { nonProfitIncomeTaxRate: 0 },
    },
    ...overrides,
  };
}

describe("design evaluation (end to end)", () => {
  it("sells all PV under full sale at the staircase rate, with provenance and version", () => {
    const r = evaluateDesign(design());
    const y1 = r.energyByYear[0]!;
    expect(y1.soldKwh).toBeCloseTo(y1.pvKwh, 6);
    expect(y1.billSavingsIls).toBeCloseTo(0, 6);
    expect(r.fitAgorotByYear[0]).toBeCloseTo((15 * 48 + 45 * 37.31) / 60, 6);
    expect(r.fitAgorotByYear[25]).toBeUndefined();
    expect(r.premiumAgorotByYear[0]).toBe(6);
    expect(r.engineVersion).toBe("0.1.0");
    expect(r.provenance.map((p) => p.family)).toEqual(
      expect.arrayContaining(["generation.fitStaircase", "generation.urbanPremium", "vat"]),
    );
    expect(r.energyByYear[24]!.pvKwh).toBeLessThan(r.energyByYear[0]!.pvKwh); // degradation
    expect(r.finance.capex0).toBeCloseTo(60 * 2600 * 1.18, 6);
  });

  it("values self-consumption at the customer's prices under the surplus model", () => {
    const r = evaluateDesign(design({ metering: "selfConsumptionSurplus" }));
    const y1 = r.year1;
    expect(r.energyByYear[0]!.billSavingsIls).toBeCloseTo(y1.baseline.billIls - y1.project.billIls, 6);
    expect(r.energyByYear[0]!.billSavingsIls).toBeGreaterThan(0);
    expect(r.energyByYear[0]!.soldKwh).toBeCloseTo(y1.project.pvExport, 6);
  });

  it("counts generator energy avoided by a Shabbat battery (HAL-04)", () => {
    const r = evaluateDesign(
      design({
        metering: "selfConsumptionSurplus",
        holy: { enabled: true, settings: DEFAULT_HOLY_SETTINGS },
        policy: { ...DEFAULT_POLICY, holyReserve: true },
        system: {
          kwp: 60,
          battery: {
            nominalKwh: 300,
            depthOfDischarge: 0.9,
            chargeEfficiency: 0.95,
            dischargeEfficiency: 0.95,
            cRate: 0.5,
            inverterKw: 100,
          },
        },
        finance: {
          ...design().finance,
          generatorCostPerKwhExVat: 2.2,
          capexExVat: { pv: 156_000, storage: 300 * 900, other: 0 },
        },
      }),
    );
    expect(r.energyByYear[0]!.avoidedGeneratorKwh).toBeGreaterThan(0);
    expect(r.finance.rows[0]!.generator).toBeGreaterThan(0);
    expect(r.year1.project.unserved).toBeLessThan(r.year1.baseline.unserved);
  });

  it("refuses an addition above the regulation maximum", () => {
    expect(() => evaluateDesign(design({ system: { kwp: 700, battery: null } }))).toThrowError(
      /no tariff above 630/,
    );
  });
});

function search(overrides: Partial<SearchInput> = {}): SearchInput {
  const d = design({ metering: "selfConsumptionSurplus" });
  const { capexExVat: _c, replacements: _r, ...finance } = d.finance;
  return {
    ...d,
    finance,
    pvCandidatesKwp: [0, 20, 40, 60, 80, 100],
    storageCandidatesKwh: [0, 50, 100],
    batteryTemplate: { depthOfDischarge: 0.9, chargeEfficiency: 0.95, dischargeEfficiency: 0.95, cRate: 0.5 },
    costs: { pvPerKwp: 2600, pvFixed: 5000, storagePerKwh: 1400, storageFixed: 15_000, otherFixed: 0 },
    replacementRule: {
      inverter: { year: 13, fractionOfPvCapex: 0.12 },
      battery: { year: 12, fractionOfStorageCapex: 0.6 },
    },
    constraints: { maxKwp: 90 },
    objective: "npvAtHurdle",
    hurdleRate: 0.05,
    ...overrides,
  };
}

describe("joint size search (CALC-17)", () => {
  it("scans every PV × storage pair, respects limits and re-evaluates the best exactly", () => {
    const r = searchSizes(search());
    expect(r.table).toHaveLength(18);
    expect(r.table.filter((x) => x.reason === "exceeds the PV limit").map((x) => x.kwp)).toEqual([
      100, 100, 100,
    ]);
    expect(r.best.kwp).toBeLessThanOrEqual(90);
    const bestRow = r.table.find((x) => x.kwp === r.best.kwp && x.storageKwh === r.best.storageKwh)!;
    const better = r.table.filter(
      (x) => x.feasible && (x.objectiveValue ?? -Infinity) > bestRow.objectiveValue! * 1.005 + 1e-6,
    );
    expect(better).toHaveLength(0);
    expect(r.alternatives.length).toBe(3);
    // the exact re-evaluation stays close to the scan's approximation
    const exactNpv = r.best.finance.equityFlows.reduce((s, cf, y) => s + cf / 1.05 ** y, 0);
    expect(Math.abs(exactNpv / bestRow.npvAtHurdle! - 1)).toBeLessThan(0.05);
    expect(r.rationale.length).toBeGreaterThan(10);
  });

  it("reports progress from 0 to 1", () => {
    const seen: number[] = [];
    searchSizes(search({ onProgress: (d) => seen.push(d) }));
    expect(seen.length).toBe(6);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.at(-1)).toBe(1);
  });

  it("adds the catalog parts' cost to the cost model, and rules out sizes without valid parts", () => {
    // parts for whole sizes only; nothing above 50 kWh (say, too many modules in parallel)
    const partsCost = (kwp: number, kwh: number) =>
      kwh > 50 ? null : { pv: 900 * kwp, storage: 1000 * kwh };
    const r = searchSizes(search({ partsCost }));
    const row = r.table.find((x) => x.kwp === 40 && x.storageKwh === 50)!;
    // linear: 5,000 + 2,600 × 40 + 15,000 + 1,400 × 50; parts: 900 × 40 + 1,000 × 50
    expect(row.capexExVat).toBe(5000 + 2600 * 40 + 15_000 + 1400 * 50 + 900 * 40 + 1000 * 50);
    expect(
      r.table.filter((x) => x.reason === "no catalog combination").map((x) => [x.kwp, x.storageKwh]),
    ).toEqual([0, 20, 40, 60, 80].map((k) => [k, 100]));
    expect(r.best.storageKwh).toBeLessThanOrEqual(50);
    const capex = r.best.finance.capex0;
    expect(capex).toBeGreaterThan(0);
  });

  it("honours a backup floor on storage", () => {
    const r = searchSizes(search({ constraints: { maxKwp: 90, minStorageKwh: 100 } }));
    expect(r.best.storageKwh).toBe(100);
    expect(r.table.filter((x) => x.reason === "below the backup floor").length).toBe(9); // (0, 0) is "empty system"
  });

  it("carries the first-year figures the sizing wizard shows", () => {
    const r = searchSizes(search());
    const y1 = r.best.energyByYear[0]!;
    expect(y1.billSavingsIls).toEqual(expect.any(Number));
    expect(y1.soldKwh).toBeGreaterThanOrEqual(0);
    expect(r.best.fitAgorotByYear[0]).toBeGreaterThan(0);
    expect(r.best.storageKwh).toBeGreaterThanOrEqual(0);
  });
});

describe("source unification (CALC-06)", () => {
  it("lets a full meter year lead and fills its gaps from the next source", () => {
    const meter = {
      ...load,
      values: Float64Array.from(load.values, (v, i) => (i % 500 === 0 ? Number.NaN : v * 1.1)),
    };
    const estimate = profileFromTotal(ctx, 100_000, propertyType("office")).series;
    const r = unifySources(ctx, [
      { kind: "annualTotal", series: estimate },
      { kind: "iec", series: meter },
    ]);
    expect(r.primary).toBe("iec");
    expect(r.confidence).toBe("high");
    expect(r.filledHours).toBe(Math.ceil(grid.length / 500));
    expect(r.series.values.every((v) => Number.isFinite(v))).toBe(true);
    expect(r.warnings.map((w) => w.code)).toContain("SOURCES_DISAGREE");
  });

  it("blends the shapes of two estimates with the most reliable total", () => {
    const a = profileFromTotal(ctx, 100_000, propertyType("office")).series;
    const b = profileFromTotal(ctx, 90_000, propertyType("retail")).series;
    const r = unifySources(ctx, [
      { kind: "matrix", series: b },
      { kind: "annualTotal", series: a },
    ]);
    expect(r.primary).toBe("annualTotal");
    expect(r.series.values.reduce((s, v) => s + v, 0)).toBeCloseTo(100_000, 3);
  });
});
