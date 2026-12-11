import { israelRegulation } from "@spark/regulation";
import { describe, expect, it } from "vitest";
import { buildHourContext } from "../src/context/hour-context";
import { evaluateDesign, type DesignInput } from "../src/design/evaluate";
import { explainDesign, findNode } from "../src/explain/design";
import type { ExplainNode } from "../src/explain/tree";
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
const load = profileFromTotal(ctx, 150_000, propertyType("office")).series;
const pvPerKwp = pvPerKwpSine(grid, IL, {
  annualKwhPerKwp: 1600,
  monthlyFactors: PROTOTYPE_MONTHLY_FACTORS,
  shapeExponent: 1,
  location,
});

/** A fictional business with storage: illustrative values (D-14). */
const input: DesignInput = {
  regulation: reg,
  site: { location, load, pvPerKwp, existingKwp: 0 },
  system: {
    kwp: 80,
    battery: {
      nominalKwh: 100,
      depthOfDischarge: 0.9,
      chargeEfficiency: 0.95,
      dischargeEfficiency: 0.95,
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
    horizonYears: 20,
    firstYear: 2027,
    customer: { kind: "business", vatReclaim: true, marginalTaxRate: 0.23 },
    capexExVat: { pv: 80 * 2600, storage: 100 * 1800, other: 0 },
    opex: { pvPerKwp: 60, storagePerKwh: 10, fixed: 0, insurance: 1000 },
    replacements: [],
    escalation: { cpi: 0.02, retail: 0.01 },
    loan: null,
    discountRate: 0.06,
  },
};

const all = (n: ExplainNode): ExplainNode[] => [n, ...(n.children ?? []).flatMap(all)];

describe("design explanation tree (CALC-21, E-15)", () => {
  const result = evaluateDesign(input);
  const tree = explainDesign(input, result, { loadEstimated: true });

  it("explains year-one production from size, yield and degradation, and the numbers add up", () => {
    const pv = findNode(tree, "pv1")!;
    const kwp = findNode(pv, "kwp")!.value!;
    const yieldKwh = findNode(pv, "specificYield")!.value!;
    const factor = findNode(pv, "pvFactor1")!.value!;
    expect(kwp).toBe(80);
    expect(Math.abs(yieldKwh - 1600)).toBeLessThan(1); // the sine model sums to 1,599.16 (V-34)
    expect(pv.value).toBeCloseTo(kwp * yieldKwh * factor, 6);
    expect(pv.value).toBeCloseTo(result.energyByYear[0]!.pvKwh, 6);
  });

  it("marks an estimated load and explains self-consumption and the bill", () => {
    const loadNode = findNode(tree, "load")!;
    expect(loadNode.value).toBeCloseTo(150_000, 0);
    expect(loadNode.confidence).toBe("estimate");
    const share = findNode(tree, "selfConsumption1")!;
    const y1 = result.energyByYear[0]!;
    expect(share.value).toBeCloseTo(1 - y1.soldKwh / y1.pvKwh, 9);
    const bill = findNode(tree, "billSavings1")!;
    expect(bill.value).toBeCloseTo(
      findNode(bill, "baselineBill1")!.value! - findNode(bill, "projectBill1")!.value!,
      6,
    );
    expect(bill.params!.every((p) => p.family.startsWith("retail."))).toBe(true);
    expect(bill.params!.length).toBeGreaterThan(0);
  });

  it("explains the battery, and keeps the economics with the parameters behind them", () => {
    const storage = findNode(tree, "storage1")!;
    expect(findNode(storage, "cycles1")!.value).toBeGreaterThan(0);
    expect(findNode(tree, "npvEquity")!.value).toBeCloseTo(result.finance.metrics.npvEquity, 6);
    const vat = findNode(tree, "vatFactor")!;
    expect(vat.params!.map((p) => p.family)).toEqual(["vat"]);
    const fit = findNode(tree, "fitRate1")!;
    expect(fit.params!.every((p) => p.family.startsWith("generation.fit"))).toBe(true);
    const tax = findNode(tree, "tax1")!;
    expect(tax.params!.every((p) => p.family.startsWith("tax."))).toBe(true);
    expect(tax.confidence).toBe("unverified");
  });

  it("gives every node a unique id, a formula and a unit", () => {
    const nodes = all(tree);
    expect(new Set(nodes.map((n) => n.id)).size).toBe(nodes.length);
    for (const n of nodes) {
      expect(n.formula.length).toBeGreaterThan(0);
      expect(typeof n.unit).toBe("string");
    }
  });

  it("leaves out self-consumption under full sale and the battery without one", () => {
    const plain: DesignInput = { ...input, metering: "fullSale", system: { kwp: 80, battery: null } };
    const t = explainDesign(plain, evaluateDesign(plain));
    expect(findNode(t, "selfConsumption1")).toBeNull();
    expect(findNode(t, "storage1")).toBeNull();
    expect(findNode(t, "load")!.confidence).toBeUndefined();
  });
});
