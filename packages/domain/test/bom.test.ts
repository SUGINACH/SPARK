import { describe, expect, it } from "vitest";
import {
  BomInput,
  bomChecks,
  DesignRequest,
  priceBom,
  type BomInput as BomInputType,
  type BomItemFacts,
} from "../src/index";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function item(n: number, over: Partial<BomItemFacts>): BomItemFacts {
  return {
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
    price: { saleIls: 100, costIls: 60 },
    ...over,
  };
}

const PANEL = item(1, {
  category: "panel",
  capexGroup: "pv",
  specs: { powerW: 550, lengthMm: 2278, widthMm: 1134, spacingM2: 0.6 },
  price: { saleIls: 420, costIls: 300 },
});
const INVERTER = item(2, {
  category: "inverter",
  capexGroup: "pv",
  specs: { type: "hybrid", acKw: 50, mpptCount: 4, phases: 3, maxDcAcRatio: 1.3, batteryGroups: ["HV-A"] },
  price: { saleIls: 30_000, costIls: 22_000 },
});
const BATTERY = item(3, {
  category: "battery",
  capexGroup: "storage",
  specs: { nominalKwh: 10, depthOfDischarge: 0.9, cRate: 0.5 },
  rules: { compatGroup: "HV-A", maxPerInverter: 8, maxParallel: 20 },
  price: { saleIls: 15_000, costIls: 11_000 },
});
const INSTALL = item(4, { category: "installation", capexGroup: "pv", unit: "kwp", price: { saleIls: 500 } });
const items = new Map([PANEL, INVERTER, BATTERY, INSTALL].map((i) => [i.id, i]));
const parse = (b: BomInputType) => BomInput.parse(b);

describe("priceBom", () => {
  it("prices the lines, takes the system from the panels and batteries, and spreads the discount", () => {
    const bom = priceBom(
      parse({
        lines: [
          { kind: "item", itemId: PANEL.id, quantity: 100 },
          { kind: "item", itemId: INVERTER.id, quantity: 1, discountPct: 0.1 },
          { kind: "item", itemId: BATTERY.id, quantity: 4 },
          { kind: "item", itemId: INSTALL.id },
        ],
        discountPct: 0.05,
      }),
      items,
      { kwp: 0, batteryKwh: 0 },
    );
    expect(bom.problems).toEqual([]);
    expect(bom.system).toEqual({ kwp: 55, batteryKwh: 40, kwpFromPanels: true, kwhFromBatteries: true });
    // the installation follows the system's kWp
    const install = bom.lines[3]!;
    expect(install).toMatchObject({
      quantity: 55,
      quantitySource: "systemKwp",
      count: null,
      listIls: 27_500,
    });
    expect(bom.listIls).toBe(42_000 + 30_000 + 60_000 + 27_500);
    expect(bom.linesNetIls).toBe(42_000 + 27_000 + 60_000 + 27_500);
    expect(bom.byGroup).toEqual({ pv: (42_000 + 27_000 + 27_500) * 0.95, storage: 60_000 * 0.95, other: 0 });
    expect(bom.netIls).toBe(bom.byGroup.pv + bom.byGroup.storage);
    expect(bom.discountIls).toBe(bom.linesNetIls - bom.netIls);
    // the installation has no cost, so the margin is not shown
    expect(bom.linesWithoutCost).toBe(1);
    expect(bom.costIls).toBe(30_000 + 22_000 + 44_000);
    expect(bom.marginIls).toBeNull();
    expect(bom.dcAcRatio).toBeCloseTo(55 / 50, 10);
    expect(bom.panels.count).toBe(100);
    // 100 × (2.278 × 1.134 + 0.6 / 2) m², to the cm²
    expect(bom.panels.areaM2).toBe(288.33);
  });

  it("keeps the entered size when nothing sets it, and rounds to agorot so the groups add up", () => {
    const bom = priceBom(
      parse({
        lines: [
          {
            kind: "custom",
            description: "System",
            capexGroup: "pv",
            unit: "kwp",
            unitPriceIls: 3_333.33,
            unitCostIls: 2_000,
          },
          {
            kind: "custom",
            description: "Crane",
            capexGroup: "other",
            quantity: 1,
            unitPriceIls: 1_000.01,
            unitCostIls: 900,
          },
        ],
        discountPct: 0.07,
      }),
      items,
      { kwp: 12.3, batteryKwh: 0 },
    );
    expect(bom.system).toEqual({ kwp: 12.3, batteryKwh: 0, kwpFromPanels: false, kwhFromBatteries: false });
    expect(bom.lines[0]).toMatchObject({ quantity: 12.3, listIls: 40_999.96 });
    expect(bom.netIls).toBe(Math.round((bom.byGroup.pv + bom.byGroup.other) * 100) / 100);
    expect(bom.byGroup.pv).toBe(38_129.96);
    expect(bom.byGroup.other).toBe(930.01);
    expect(bom.netIls).toBe(39_059.97);
    expect(bom.marginIls).toBe(13_559.97);
    expect(bom.marginShare).toBeCloseTo(bom.marginIls! / bom.netIls, 12);
  });

  it("reports lines it cannot price", () => {
    const bom = priceBom(
      parse({
        lines: [
          { kind: "item", itemId: id(99), quantity: 1 },
          { kind: "item", itemId: PANEL.id },
          { kind: "custom", description: "Labour", capexGroup: "pv", unit: "hour", unitPriceIls: 200 },
        ],
      }),
      new Map([
        [PANEL.id, PANEL],
        [id(5), item(5, { price: null })],
      ]),
      { kwp: 10, batteryKwh: 0 },
    );
    expect(bom.problems).toEqual([
      { line: 0, code: "ITEM_NOT_FOUND" },
      { line: 1, code: "QUANTITY_REQUIRED" },
      { line: 2, code: "QUANTITY_REQUIRED" },
    ]);
    const unpriced = priceBom(
      parse({ lines: [{ kind: "item", itemId: id(5), quantity: 1 }] }),
      new Map([[id(5), item(5, { price: null, active: false })]]),
      { kwp: 0, batteryKwh: 0 },
    );
    expect(unpriced.problems).toEqual([
      { line: 0, code: "ITEM_INACTIVE" },
      { line: 0, code: "NO_PRICE" },
    ]);
  });

  it("bills panels priced per kWp and batteries priced per kWh by their size", () => {
    const perKwp = item(6, { ...PANEL, id: id(6), unit: "kwp", price: { saleIls: 1_200 } });
    const perKwh = item(7, { ...BATTERY, id: id(7), unit: "kwh", price: { saleIls: 1_000 } });
    const bom = priceBom(
      parse({
        lines: [
          { kind: "item", itemId: perKwp.id, quantity: 20 },
          { kind: "item", itemId: perKwh.id, quantity: 2 },
        ],
      }),
      new Map([
        [perKwp.id, perKwp],
        [perKwh.id, perKwh],
      ]),
      { kwp: 0, batteryKwh: 0 },
    );
    expect(bom.lines[0]).toMatchObject({
      count: 20,
      quantity: 11,
      quantitySource: "panelKwp",
      listIls: 13_200,
    });
    expect(bom.lines[1]).toMatchObject({
      count: 2,
      quantity: 20,
      quantitySource: "batteryKwh",
      listIls: 20_000,
    });
  });
});

describe("bomChecks", () => {
  const check = (lines: BomInputType["lines"], roofAreaM2: number | null = null) => {
    const bom = priceBom(parse({ lines }), items, { kwp: 0, batteryKwh: 0 });
    return bomChecks(bom, items, { roofAreaM2 }).map((c) => c.code);
  };

  it("passes a combination that fits", () => {
    expect(
      check(
        [
          { kind: "item", itemId: PANEL.id, quantity: 100 },
          { kind: "item", itemId: INVERTER.id, quantity: 1 },
          { kind: "item", itemId: BATTERY.id, quantity: 8 },
        ],
        400,
      ),
    ).toEqual([]);
  });

  it("warns when panels have no inverter, and when the DC/AC ratio is above the inverter's limit", () => {
    expect(check([{ kind: "item", itemId: PANEL.id, quantity: 10 }])).toEqual(["NO_INVERTER"]);
    expect(
      check([
        { kind: "item", itemId: PANEL.id, quantity: 120 },
        { kind: "item", itemId: INVERTER.id, quantity: 1 },
      ]),
    ).toEqual(["DC_AC_HIGH"]);
  });

  it("checks that the batteries have an inverter that takes them, and how many", () => {
    const grid = item(8, {
      category: "inverter",
      capexGroup: "pv",
      specs: { type: "grid", acKw: 50, mpptCount: 4, phases: 3 },
    });
    const other = item(9, {
      ...INVERTER,
      id: id(9),
      specs: { ...INVERTER.specs, batteryGroups: ["LV-B"] },
    });
    const more = new Map([...items, [grid.id, grid], [other.id, other]]);
    const run = (lines: BomInputType["lines"]) =>
      bomChecks(priceBom(parse({ lines }), more, { kwp: 0, batteryKwh: 0 }), more, { roofAreaM2: null });
    expect(run([{ kind: "item", itemId: BATTERY.id, quantity: 2 }]).map((c) => c.code)).toEqual([
      "BATTERY_NO_INVERTER",
    ]);
    expect(
      run([
        { kind: "item", itemId: grid.id, quantity: 1 },
        { kind: "item", itemId: BATTERY.id, quantity: 2 },
      ]).map((c) => c.code),
    ).toEqual(["BATTERY_NO_INVERTER"]);
    expect(
      run([
        { kind: "item", itemId: other.id, quantity: 1 },
        { kind: "item", itemId: BATTERY.id, quantity: 2 },
      ]),
    ).toEqual([{ code: "BATTERY_INCOMPATIBLE", params: { model: "Maker M3", group: "HV-A" } }]);
    expect(
      run([
        { kind: "item", itemId: INVERTER.id, quantity: 2 },
        { kind: "item", itemId: BATTERY.id, quantity: 17 },
      ]),
    ).toEqual([{ code: "BATTERY_PER_INVERTER", params: { model: "Maker M3", count: 17, max: 16 } }]);
    expect(
      run([
        { kind: "item", itemId: INVERTER.id, quantity: 3 },
        { kind: "item", itemId: BATTERY.id, quantity: 12 },
        { kind: "item", itemId: BATTERY.id, quantity: 12 },
      ]),
    ).toEqual([{ code: "MAX_PARALLEL", params: { model: "Maker M3", count: 24, max: 20 } }]);
  });

  it("compares the panels' area with the roof", () => {
    expect(
      check(
        [
          { kind: "item", itemId: PANEL.id, quantity: 100 },
          { kind: "item", itemId: INVERTER.id, quantity: 1 },
        ],
        250,
      ),
    ).toEqual(["ROOF_AREA"]);
  });
});

describe("DesignRequest", () => {
  const base = {
    name: "A",
    load: { kind: "annual", annualKwh: 10_000, propertyType: "office" },
    system: { kwp: 10 },
    metering: "selfConsumptionSurplus",
  } as const;
  it("needs the investment or a bill of quantities", () => {
    expect(DesignRequest.safeParse(base).success).toBe(false);
    expect(DesignRequest.safeParse({ ...base, capexExVat: { pv: 40_000 } }).success).toBe(true);
    expect(
      DesignRequest.safeParse({ ...base, bom: { lines: [{ kind: "item", itemId: id(1), quantity: 1 }] } })
        .success,
    ).toBe(true);
  });
});
