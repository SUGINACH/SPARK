import { describe, expect, it } from "vitest";
import {
  catalogPartsCost,
  catalogSizes,
  panelCount,
  partAmount,
  suggestCombinations,
  type BomItemFacts,
} from "../src/index";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const item = (n: number, over: Partial<BomItemFacts>): BomItemFacts => ({
  id: id(n),
  category: "addon",
  manufacturer: "Maker",
  model: `M${n}`,
  sku: null,
  unit: "unit",
  capexGroup: "other",
  active: true,
  specs: {},
  rules: {},
  price: { saleIls: 100 },
  ...over,
});
const panel = (n: number, powerW: number, lengthMm: number, saleIls: number) =>
  item(n, {
    category: "panel",
    capexGroup: "pv",
    specs: { powerW, lengthMm, widthMm: 1134, spacingM2: 0 },
    price: { saleIls },
  });
const inverter = (
  n: number,
  type: string,
  acKw: number,
  saleIls: number,
  extra: Record<string, unknown> = {},
) =>
  item(n, {
    category: "inverter",
    capexGroup: "pv",
    specs: { type, acKw, mpptCount: 2, phases: 3, ...extra },
    price: { saleIls },
  });
const battery = (n: number, nominalKwh: number, saleIls: number, rules: Record<string, unknown> = {}) =>
  item(n, {
    category: "battery",
    capexGroup: "storage",
    specs: { nominalKwh, depthOfDischarge: 0.9, cRate: 0.5 },
    rules,
    price: { saleIls },
  });

// 1.1 m × 1.134 m ≈ 1.25 m² and 2.278 m × 1.134 m ≈ 2.58 m²
const SMALL = panel(1, 300, 1100, 200);
const LARGE = panel(2, 550, 2278, 330);

describe("panelCount (DES-04)", () => {
  it("sizes by power, by area, or by power within the area", () => {
    expect(panelCount(LARGE, { kwp: 11 })).toBe(20);
    expect(panelCount(LARGE, { kwp: 11.1 })).toBe(21);
    expect(panelCount(LARGE, { roofAreaM2: 100 })).toBe(38);
    expect(panelCount(SMALL, { roofAreaM2: 100 })).toBe(80);
    // 11 kWp needs 37 small panels (46 m²) or 20 large ones (52 m²): only the small fit 50 m²
    expect(panelCount(SMALL, { kwp: 11, roofAreaM2: 50 })).toBe(37);
    expect(panelCount(LARGE, { kwp: 11, roofAreaM2: 50 })).toBeNull();
    expect(panelCount(LARGE, {})).toBeNull();
  });
});

describe("suggestCombinations (DES-03)", () => {
  const GRID_10 = inverter(10, "grid", 10, 6_000, { maxDcAcRatio: 1.2 });
  const GRID_25 = inverter(11, "grid", 25, 11_000);
  const HYBRID = inverter(12, "hybrid", 10, 9_000, { batteryGroups: ["HV"], maxDcAcRatio: 1.5 });
  const BAT_HV = battery(20, 5, 7_000, { compatGroup: "HV", maxPerInverter: 3 });
  const BAT_OTHER = battery(21, 10, 9_000, { compatGroup: "LV" });

  it("needs something to aim for, and the parts for it", () => {
    expect(suggestCombinations([SMALL, GRID_10], { defaultMaxDcAcRatio: 1.3 }).shortfall).toBe("NO_TARGET");
    expect(suggestCombinations([GRID_10], { kwp: 5, defaultMaxDcAcRatio: 1.3 }).shortfall).toBe("NO_PANELS");
    expect(suggestCombinations([SMALL], { kwp: 5, defaultMaxDcAcRatio: 1.3 }).shortfall).toBe("NO_INVERTERS");
    expect(suggestCombinations([SMALL, GRID_10], { storageKwh: 5, defaultMaxDcAcRatio: 1.3 }).shortfall).toBe(
      "NO_BATTERIES",
    );
    // a battery no inverter takes
    expect(
      suggestCombinations([BAT_OTHER, HYBRID], { storageKwh: 10, defaultMaxDcAcRatio: 1.3 }).shortfall,
    ).toBe("NONE_FIT");
  });

  it("sizes the inverters by the DC/AC ratio and lists the cheapest combinations first", () => {
    const r = suggestCombinations([SMALL, LARGE, GRID_10, GRID_25], { kwp: 22, defaultMaxDcAcRatio: 1.3 });
    expect(r.shortfall).toBeUndefined();
    const prices = r.combinations.map((c) => c.priceIls);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    // 40 large panels (22 kWp, 13,200 ₪) on one 25 kW inverter (11,000 ₪): it has no ratio in the catalog,
    // so the user's 1.3 applies
    expect(r.combinations[0]).toMatchObject({
      panel: { itemId: LARGE.id, count: 40 },
      inverter: { itemId: GRID_25.id, count: 1 },
      kwp: 22,
      inverterAcKw: 25,
      priceIls: 40 * 330 + 11_000,
    });
    // the 10 kW inverter allows 1.2, so 22 kWp needs two of them (ratio 1.1)
    const tens = r.combinations.find(
      (c) => c.inverter?.itemId === GRID_10.id && c.panel?.itemId === LARGE.id,
    )!;
    expect(tens).toMatchObject({ inverter: { count: 2 }, inverterAcKw: 20, priceIls: 40 * 330 + 2 * 6_000 });
    expect(tens.dcAcRatio).toBeCloseTo(1.1, 10);
  });

  it("pairs batteries with inverters that take them, in one hybrid or next to grid inverters", () => {
    const r = suggestCombinations([LARGE, GRID_10, HYBRID, BAT_HV, BAT_OTHER], {
      kwp: 11,
      storageKwh: 20,
      defaultMaxDcAcRatio: 1.3,
      limit: 50,
    });
    expect(r.combinations.length).toBeGreaterThan(0);
    for (const c of r.combinations) {
      // only the HV battery has an inverter that lists its group
      expect(c.battery).toEqual({ itemId: BAT_HV.id, count: 4 });
      expect(c.batteryKwh).toBe(20);
    }
    // one hybrid model: 4 batteries need 2 inverters (3 per inverter), which also cover 11 kWp
    expect(r.combinations).toContainEqual(
      expect.objectContaining({ inverter: { itemId: HYBRID.id, count: 2 }, storageInverter: null }),
    );
    // AC coupling: a grid inverter for the panels (11 / 1.2 → 1 × 10 kW) and hybrids for the batteries
    expect(r.combinations).toContainEqual(
      expect.objectContaining({
        inverter: { itemId: GRID_10.id, count: 1 },
        storageInverter: { itemId: HYBRID.id, count: 2 },
      }),
    );
  });

  it("respects units in parallel and finds storage alone", () => {
    const limited = battery(22, 5, 6_000, { maxParallel: 3 });
    const r = suggestCombinations([limited, BAT_HV, HYBRID], { storageKwh: 20, defaultMaxDcAcRatio: 1.3 });
    expect(r.combinations.every((c) => c.battery?.itemId === BAT_HV.id && c.panel === null)).toBe(true);
    expect(r.combinations[0]).toMatchObject({ inverter: { itemId: HYBRID.id, count: 2 }, kwp: 0 });
  });

  it("uses the roof when there is no power target, and prices panels billed per kWp by their power", () => {
    const perKwp = item(3, { ...LARGE, id: id(3), unit: "kwp", price: { saleIls: 600 } });
    const r = suggestCombinations([perKwp, GRID_25], { roofAreaM2: 100, defaultMaxDcAcRatio: 1.3 });
    expect(r.combinations[0]).toMatchObject({ panel: { count: 38 }, kwp: 20.9 });
    expect(r.combinations[0]!.priceIls).toBe(Math.round((20.9 * 600 + 11_000) * 100) / 100);
  });
});

describe("sizing from the catalog (F-09, DES-03)", () => {
  const PANEL = panel(30, 500, 2000, 250); // per unit
  const GRID = inverter(31, "grid", 20, 8_000);
  const HYBRID = inverter(32, "hybrid", 10, 9_000, { batteryGroups: ["HV"] });
  const BAT = battery(33, 5, 6_000, { compatGroup: "HV", maxPerInverter: 4, maxParallel: 8 });
  const parts = { panel: PANEL, battery: BAT, inverters: [GRID, HYBRID] };

  it("rounds each size up to whole panels and whole battery modules, keeping zero storage", () => {
    expect(catalogSizes({ pv: [0, 10, 10.2, 20], storage: [0, 7, 10, 12] }, parts)).toEqual({
      pv: [0, 10, 10.5, 20],
      storage: [0, 10, 15],
    });
    expect(catalogSizes({ pv: [5], storage: [0, 10] }, { ...parts, battery: null })).toEqual({
      pv: [5],
      storage: [0],
    });
  });

  it("prices the cheapest valid parts for a size, split into PV and storage", () => {
    const pvOnly = catalogPartsCost(parts, 10, 0, 1.3)!;
    // 20 panels × ₪250, one 20 kW grid inverter ₪8,000 (cheaper than a hybrid pair)
    expect(pvOnly).toMatchObject({ pv: 5_000 + 8_000, storage: 0 });
    expect(pvOnly.combination.panel).toEqual({ itemId: PANEL.id, count: 20 });
    const both = catalogPartsCost(parts, 10, 10, 1.3)!;
    // the hybrid inverter takes the panels and up to 4 batteries; it counts as the PV inverter
    expect(both.combination.battery).toEqual({ itemId: BAT.id, count: 2 });
    expect(both.pv + both.storage).toBeCloseTo(both.combination.priceIls, 6);
    expect(both.storage).toBe(2 * 6_000 + amountOfStorageInverter(both));
    const storageOnly = catalogPartsCost(parts, 0, 10, 1.3)!;
    // with no panels, the inverter is there for the batteries
    expect(storageOnly.pv).toBe(0);
    expect(storageOnly.storage).toBeCloseTo(storageOnly.combination.priceIls, 6);
  });

  it("has no parts for a size the rules forbid, or for an empty system", () => {
    expect(catalogPartsCost(parts, 0, 0, 1.3)).toBeNull();
    // 9 modules of 5 kWh: more than the 8 allowed in parallel
    expect(catalogPartsCost(parts, 10, 45, 1.3)).toBeNull();
    expect(partAmount(PANEL, 4)).toBe(1_000);
  });
});

function amountOfStorageInverter(c: ReturnType<typeof catalogPartsCost>) {
  const s = c!.combination.storageInverter;
  return s ? s.count * 9_000 : 0;
}
