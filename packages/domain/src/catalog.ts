import { z } from "zod";
import { Id, Share } from "./primitives";

// ---- Catalog and price lists (CAT) ----

export const CatalogCategory = z.enum([
  "panel",
  "inverter",
  "battery",
  "mounting",
  "installation",
  "protection",
  "addon",
  "service",
]);
export type CatalogCategory = z.infer<typeof CatalogCategory>;

/** The part of the investment an item belongs to: replacements and operating costs follow it. */
export const CapexGroup = z.enum(["pv", "storage", "other"]);
export type CapexGroup = z.infer<typeof CapexGroup>;

export const DEFAULT_CAPEX_GROUP: Record<CatalogCategory, CapexGroup> = {
  panel: "pv",
  inverter: "pv",
  mounting: "pv",
  installation: "pv",
  protection: "pv",
  battery: "storage",
  addon: "other",
  service: "other",
};

export const CatalogUnit = z.enum(["unit", "kwp", "kwh", "m2", "meter", "hour", "lumpSum"]);
export type CatalogUnit = z.infer<typeof CatalogUnit>;

const positive = z.number().positive();
const optionalPositive = positive.optional().nullable();

/** A panel (CAT-02, CAT-04): the roof area it needs is its own area plus half the spacing it requires. */
export const PanelSpecs = z.object({
  powerW: positive.max(1_500),
  lengthMm: positive.max(4_000),
  widthMm: positive.max(3_000),
  efficiency: Share.optional().nullable(),
  /** Area between rows and around the panel that it needs, in m² (half of it counts for the panel). */
  spacingM2: z.number().min(0).max(20).default(0),
  degradationFirstYear: z.number().min(0).max(0.1).optional().nullable(),
  degradationAnnual: z.number().min(0).max(0.05).optional().nullable(),
  warrantyYears: z.number().int().min(0).max(50).optional().nullable(),
});
export type PanelSpecs = z.infer<typeof PanelSpecs>;

/** Roof area per panel for the roof ceiling (CAT-04): panel area plus half the required spacing. */
export function panelFootprintM2(s: Pick<PanelSpecs, "lengthMm" | "widthMm" | "spacingM2">): number {
  return (s.lengthMm * s.widthMm) / 1e6 + s.spacingM2 / 2;
}

export const InverterType = z.enum(["grid", "hybrid", "offgrid"]);

export const InverterSpecs = z
  .object({
    type: InverterType,
    acKw: positive.max(5_000),
    dcMinV: optionalPositive,
    dcMaxV: optionalPositive,
    mpptCount: z.number().int().min(1).max(50),
    maxDcAcRatio: z.number().min(1).max(3).optional().nullable(),
    phases: z.union([z.literal(1), z.literal(3)]),
    /** Compatibility groups of the batteries it works with (hybrid and off-grid). */
    batteryGroups: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
    warrantyYears: z.number().int().min(0).max(50).optional().nullable(),
  })
  .refine((s) => !s.dcMinV || !s.dcMaxV || s.dcMinV < s.dcMaxV, {
    message: "The DC range must run from low to high.",
    path: ["dcMaxV"],
  });
export type InverterSpecs = z.infer<typeof InverterSpecs>;

export const BatterySpecs = z.object({
  nominalKwh: positive.max(10_000),
  depthOfDischarge: Share,
  roundTripEfficiency: Share.optional().nullable(),
  cRate: positive.max(5),
  voltageV: optionalPositive,
  warrantyYears: z.number().int().min(0).max(50).optional().nullable(),
  warrantyCycles: z.number().int().min(0).max(100_000).optional().nullable(),
  /** Capacity left at the end of the warranty, as a share of nominal. */
  warrantyCapacityShare: Share.optional().nullable(),
  degradationAnnual: z.number().min(0).max(0.2).optional().nullable(),
});
export type BatterySpecs = z.infer<typeof BatterySpecs>;

/** Everything else is described in words. */
export const GeneralSpecs = z.object({ description: z.string().trim().max(2_000).optional().nullable() });

/** Combination rules (CAT-03). */
export const CatalogRules = z.object({
  /** How many units can be connected at all (in parallel). */
  maxParallel: z.number().int().min(1).max(1_000).optional().nullable(),
  /** How many units one inverter can take (chaining). */
  maxPerInverter: z.number().int().min(1).max(1_000).optional().nullable(),
  bmsIncluded: z.boolean().optional().nullable(),
  /** The compatibility group an inverter lists in `batteryGroups`. */
  compatGroup: z.string().trim().min(1).max(60).optional().nullable(),
});
export type CatalogRules = z.infer<typeof CatalogRules>;

const itemBase = {
  manufacturer: z.string().trim().min(1).max(120),
  model: z.string().trim().min(1).max(160),
  sku: z.string().trim().max(80).optional().nullable(),
  unit: CatalogUnit.default("unit"),
  capexGroup: CapexGroup.optional().nullable(),
  rules: CatalogRules.prefault({}),
  active: z.boolean().default(true),
  /** The item's picture, from the company's image library (CAT-06). */
  imageId: z.uuid().nullable().optional(),
};

/** A catalog item: its specs are checked against its category's schema (CAT-02). */
export const CatalogItemInput = z.discriminatedUnion("category", [
  z.object({ category: z.literal("panel"), specs: PanelSpecs, ...itemBase }),
  z.object({ category: z.literal("inverter"), specs: InverterSpecs, ...itemBase }),
  z.object({ category: z.literal("battery"), specs: BatterySpecs, ...itemBase }),
  ...(["mounting", "installation", "protection", "addon", "service"] as const).map((c) =>
    z.object({ category: z.literal(c), specs: GeneralSpecs.prefault({}), ...itemBase }),
  ),
]);
export type CatalogItemInput = z.input<typeof CatalogItemInput>;
export type CatalogItemParsed = z.output<typeof CatalogItemInput>;

/** A price-list version: from its date on it replaces the one before (CAT-05). */
export const PriceListInput = z.object({
  name: z.string().trim().min(1).max(120),
  validFrom: z.iso.date(),
  /** Start from another version's prices (default: the version in force on `validFrom`). */
  copyFrom: z.uuid().optional().nullable(),
});
export type PriceListInput = z.input<typeof PriceListInput>;

/** A price, in shekels before VAT. */
export const PriceInput = z.object({
  saleIls: z.number().min(0).max(100_000_000),
  costIls: z.number().min(0).max(100_000_000).optional().nullable(),
  supplier: z.string().trim().max(120).optional().nullable(),
});
export type PriceInput = z.input<typeof PriceInput>;

// ---- Bill of quantities of a design (DES-02, DES-05) ----

const Quantity = z.number().positive().max(1_000_000);
const Money = z.number().min(0).max(100_000_000);

/**
 * A line of a design's bill of quantities: an item from the catalog, priced from a price-list version, or a
 * line written for this design only. The quantity is the number of units; a line priced per kWp or kWh that
 * is not a panel or a battery follows the system's size instead, so it needs no quantity.
 */
export const BomLineInput = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("item"),
    itemId: Id,
    quantity: Quantity.optional(),
    /** Share off the line's price-list amount. */
    discountPct: Share.default(0),
  }),
  z.object({
    kind: z.literal("custom"),
    description: z.string().trim().min(1).max(200),
    unit: CatalogUnit.default("unit"),
    capexGroup: CapexGroup,
    quantity: Quantity.optional(),
    unitPriceIls: Money,
    /** Seen and kept only for roles with `catalog:cost`. */
    unitCostIls: Money.optional().nullable(),
  }),
]);
export type BomLineInput = z.input<typeof BomLineInput>;

export const BomInput = z.object({
  /** Default: the price-list version in force on the day the design is made. */
  priceListId: Id.optional().nullable(),
  lines: z.array(BomLineInput).min(1).max(300),
  /** Share off the whole, after the lines' own discounts. */
  discountPct: Share.max(0.9).default(0),
});
export type BomInput = z.input<typeof BomInput>;
export type BomInputParsed = z.output<typeof BomInput>;

/** What pricing and checking a bill of quantities needs to know about a catalog item. */
export interface BomItemFacts {
  id: string;
  category: CatalogCategory;
  manufacturer: string;
  model: string;
  sku: string | null;
  unit: CatalogUnit;
  capexGroup: CapexGroup;
  active: boolean;
  specs: Record<string, unknown>;
  rules: Record<string, unknown>;
  /** The price in the chosen price-list version; null when the item has none there. */
  price: { saleIls: number; costIls?: number | null } | null;
}

/** Where a line's billed quantity comes from. */
export type BomQuantitySource = "entered" | "panelKwp" | "batteryKwh" | "systemKwp" | "systemKwh";

export interface PricedBomLine {
  kind: "item" | "custom";
  itemId: string | null;
  category: CatalogCategory | null;
  manufacturer: string | null;
  model: string | null;
  /** "manufacturer model" for an item, the description for a custom line. */
  description: string;
  sku: string | null;
  unit: CatalogUnit;
  capexGroup: CapexGroup;
  /** Units entered (null when the quantity follows the system's size). */
  count: number | null;
  /** The quantity the unit price applies to. */
  quantity: number;
  quantitySource: BomQuantitySource;
  unitPriceIls: number;
  discountPct: number;
  /** Quantity × unit price, before any discount. */
  listIls: number;
  /** After the line's discount, before the discount on the whole. */
  netIls: number;
  unitCostIls: number | null;
  costIls: number | null;
}

export type BomProblemCode = "ITEM_NOT_FOUND" | "ITEM_INACTIVE" | "NO_PRICE" | "QUANTITY_REQUIRED";
export interface BomProblem {
  /** Index of the line in the input. */
  line: number;
  code: BomProblemCode;
}

export interface PricedBom {
  lines: PricedBomLine[];
  /** Lines that cannot be priced; a design is not saved while there are any. */
  problems: BomProblem[];
  /** The system the design evaluates: from the panels and batteries listed, or as entered. */
  system: { kwp: number; batteryKwh: number; kwpFromPanels: boolean; kwhFromBatteries: boolean };
  panels: { count: number; areaM2: number | null };
  /** AC power of the inverters listed (all types), kW. */
  inverterAcKw: number;
  /** DC/AC ratio: the panels' kWp over the inverters' AC power. */
  dcAcRatio: number | null;
  /** Before any discount. */
  listIls: number;
  /** After the lines' discounts. */
  linesNetIls: number;
  discountPct: number;
  /** The discount on the whole, in shekels. */
  discountIls: number;
  /** The price before VAT: what the design's investment is. */
  netIls: number;
  byGroup: Record<CapexGroup, number>;
  /** Sum of the known costs; null when no line has one. */
  costIls: number | null;
  linesWithoutCost: number;
  /** Price less cost, only when every line has a cost. */
  marginIls: number | null;
  /** Margin as a share of the price. */
  marginShare: number | null;
}

const toAgorot = (v: number) => Math.round(v * 100) / 100;
const numberOr = (v: unknown, fallback: number | null = null): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;

/** How a line's billed quantity is found (see `BomLineInput`). */
export function bomQuantitySource(category: CatalogCategory | null, unit: CatalogUnit): BomQuantitySource {
  if (category === "panel") return unit === "kwp" ? "panelKwp" : "entered";
  if (category === "battery") return unit === "kwh" ? "batteryKwh" : "entered";
  if (unit === "kwp") return "systemKwp";
  if (unit === "kwh") return "systemKwh";
  return "entered";
}

/** Whether a line asks for a quantity: everything but lines that follow the system's size. */
export const bomNeedsCount = (s: BomQuantitySource) => s !== "systemKwp" && s !== "systemKwh";

/**
 * Prices a bill of quantities (DES-02). Pure, so the form previews exactly what the server saves. Amounts are
 * in shekels before VAT, rounded to agorot per line and per investment group; the discount on the whole is
 * spread over the groups, so the groups always add up to the total. The panels and batteries listed set the
 * system's kWp and kWh; without them the entered sizes stand.
 */
export function priceBom(
  input: BomInputParsed,
  items: ReadonlyMap<string, BomItemFacts>,
  entered: { kwp: number; batteryKwh: number },
): PricedBom {
  const problems: BomProblem[] = [];
  // the system's size first: per-kWp and per-kWh lines follow it
  let panelKw = 0;
  let panelCount = 0;
  let panelArea = 0;
  let panelAreaKnown = true;
  let batteryKwh = 0;
  let hasPanels = false;
  let hasBatteries = false;
  let inverterAcKw = 0;
  input.lines.forEach((l) => {
    if (l.kind !== "item") return;
    const it = items.get(l.itemId);
    if (!it || l.quantity === undefined) return;
    const s = it.specs;
    if (it.category === "panel") {
      hasPanels = true;
      panelCount += l.quantity;
      panelKw += (l.quantity * (numberOr(s.powerW) ?? 0)) / 1000;
      const length = numberOr(s.lengthMm);
      const width = numberOr(s.widthMm);
      if (length !== null && width !== null) {
        panelArea +=
          l.quantity *
          panelFootprintM2({ lengthMm: length, widthMm: width, spacingM2: numberOr(s.spacingM2, 0)! });
      } else panelAreaKnown = false;
    } else if (it.category === "battery") {
      hasBatteries = true;
      batteryKwh += l.quantity * (numberOr(s.nominalKwh) ?? 0);
    } else if (it.category === "inverter") {
      inverterAcKw += l.quantity * (numberOr(s.acKw) ?? 0);
    }
  });
  const kwp = hasPanels ? Math.round(panelKw * 1000) / 1000 : entered.kwp;
  const kwh = hasBatteries ? Math.round(batteryKwh * 1000) / 1000 : entered.batteryKwh;

  const lines: PricedBomLine[] = [];
  input.lines.forEach((l, index) => {
    if (l.kind === "custom") {
      const source = bomQuantitySource(null, l.unit);
      const quantity = source === "systemKwp" ? kwp : source === "systemKwh" ? kwh : l.quantity;
      if (quantity === undefined) {
        problems.push({ line: index, code: "QUANTITY_REQUIRED" });
        return;
      }
      const list = toAgorot(quantity * l.unitPriceIls);
      const unitCost = l.unitCostIls ?? null;
      lines.push({
        kind: "custom",
        itemId: null,
        category: null,
        manufacturer: null,
        model: null,
        description: l.description,
        sku: null,
        unit: l.unit,
        capexGroup: l.capexGroup,
        count: bomNeedsCount(source) ? quantity : null,
        quantity,
        quantitySource: source,
        unitPriceIls: l.unitPriceIls,
        discountPct: 0,
        listIls: list,
        netIls: list,
        unitCostIls: unitCost,
        costIls: unitCost === null ? null : toAgorot(quantity * unitCost),
      });
      return;
    }
    const it = items.get(l.itemId);
    if (!it) {
      problems.push({ line: index, code: "ITEM_NOT_FOUND" });
      return;
    }
    if (!it.active) problems.push({ line: index, code: "ITEM_INACTIVE" });
    if (!it.price) {
      problems.push({ line: index, code: "NO_PRICE" });
      return;
    }
    const source = bomQuantitySource(it.category, it.unit);
    let quantity: number;
    if (source === "systemKwp") quantity = kwp;
    else if (source === "systemKwh") quantity = kwh;
    else if (l.quantity === undefined) {
      problems.push({ line: index, code: "QUANTITY_REQUIRED" });
      return;
    } else if (source === "panelKwp") quantity = (l.quantity * (numberOr(it.specs.powerW) ?? 0)) / 1000;
    else if (source === "batteryKwh") quantity = l.quantity * (numberOr(it.specs.nominalKwh) ?? 0);
    else quantity = l.quantity;
    const list = toAgorot(quantity * it.price.saleIls);
    const unitCost = it.price.costIls ?? null;
    lines.push({
      kind: "item",
      itemId: it.id,
      category: it.category,
      manufacturer: it.manufacturer,
      model: it.model,
      description: `${it.manufacturer} ${it.model}`,
      sku: it.sku,
      unit: it.unit,
      capexGroup: it.capexGroup,
      count: bomNeedsCount(source) ? (l.quantity ?? null) : null,
      quantity,
      quantitySource: source,
      unitPriceIls: it.price.saleIls,
      discountPct: l.discountPct,
      listIls: list,
      netIls: toAgorot(list * (1 - l.discountPct)),
      unitCostIls: unitCost,
      costIls: unitCost === null ? null : toAgorot(quantity * unitCost),
    });
  });

  const sum = (f: (l: PricedBomLine) => number) => toAgorot(lines.reduce((s, l) => s + f(l), 0));
  const listIls = sum((l) => l.listIls);
  const linesNetIls = sum((l) => l.netIls);
  const byGroup: Record<CapexGroup, number> = { pv: 0, storage: 0, other: 0 };
  for (const g of CapexGroup.options) {
    const groupNet = lines.filter((l) => l.capexGroup === g).reduce((s, l) => s + l.netIls, 0);
    byGroup[g] = toAgorot(groupNet * (1 - input.discountPct));
  }
  const netIls = toAgorot(byGroup.pv + byGroup.storage + byGroup.other);
  const withCost = lines.filter((l) => l.costIls !== null);
  const costIls = withCost.length > 0 ? toAgorot(withCost.reduce((s, l) => s + l.costIls!, 0)) : null;
  const linesWithoutCost = lines.length - withCost.length;
  const marginIls = costIls !== null && linesWithoutCost === 0 ? toAgorot(netIls - costIls) : null;
  return {
    lines,
    problems,
    system: { kwp, batteryKwh: kwh, kwpFromPanels: hasPanels, kwhFromBatteries: hasBatteries },
    panels: {
      count: panelCount,
      areaM2: hasPanels && panelAreaKnown ? Math.round(panelArea * 100) / 100 : null,
    },
    inverterAcKw: Math.round(inverterAcKw * 1000) / 1000,
    dcAcRatio: inverterAcKw > 0 && kwp > 0 ? kwp / inverterAcKw : null,
    listIls,
    linesNetIls,
    discountPct: input.discountPct,
    discountIls: toAgorot(linesNetIls - netIls),
    netIls,
    byGroup,
    costIls,
    linesWithoutCost,
    marginIls,
    marginShare: marginIls !== null && netIls > 0 ? marginIls / netIls : null,
  };
}

export type BomCheckCode =
  | "NO_INVERTER"
  | "DC_AC_HIGH"
  | "BATTERY_NO_INVERTER"
  | "BATTERY_INCOMPATIBLE"
  | "BATTERY_PER_INVERTER"
  | "MAX_PARALLEL"
  | "ROOF_AREA";

/** An engineering check that failed (DES-05). Checks warn; the engineer decides. */
export interface BomCheck {
  code: BomCheckCode;
  params: Record<string, string | number>;
}

/**
 * Engineering checks of a bill of quantities (DES-05) from the catalog's specs and combination rules
 * (CAT-03): inverters for the panels and the DC/AC ratio they allow, an inverter that can take the batteries
 * and how many of them, units in parallel, and the roof area the panels need. A check runs only when the
 * catalog has the data it needs. The regulation's size limits are applied when the design is evaluated.
 */
export function bomChecks(
  bom: PricedBom,
  items: ReadonlyMap<string, BomItemFacts>,
  site: { roofAreaM2: number | null },
): BomCheck[] {
  const checks: BomCheck[] = [];
  // units of each item over all its lines
  const counts = new Map<string, number>();
  for (const l of bom.lines) {
    if (l.itemId && l.count !== null) counts.set(l.itemId, (counts.get(l.itemId) ?? 0) + l.count);
  }
  const listed = [...counts].flatMap(([id, count]) => {
    const item = items.get(id);
    return item ? [{ item, count }] : [];
  });
  const name = (it: BomItemFacts) => `${it.manufacturer} ${it.model}`;
  const inverters = listed.filter((x) => x.item.category === "inverter");
  const storageInverters = inverters.filter(
    (x) => x.item.specs.type === "hybrid" || x.item.specs.type === "offgrid",
  );
  const batteries = listed.filter((x) => x.item.category === "battery");
  const groupsOf = (it: BomItemFacts) =>
    Array.isArray(it.specs.batteryGroups)
      ? (it.specs.batteryGroups as unknown[]).filter((g) => typeof g === "string")
      : [];

  if (bom.system.kwpFromPanels && bom.system.kwp > 0 && inverters.length === 0) {
    checks.push({ code: "NO_INVERTER", params: {} });
  }
  if (bom.dcAcRatio !== null) {
    const limits = inverters
      .map((x) => numberOr(x.item.specs.maxDcAcRatio))
      .filter((v): v is number => v !== null);
    if (limits.length > 0) {
      const max = Math.min(...limits);
      if (bom.dcAcRatio > max + 1e-9) {
        checks.push({ code: "DC_AC_HIGH", params: { ratio: Math.round(bom.dcAcRatio * 100) / 100, max } });
      }
    }
  }
  if (batteries.length > 0 && storageInverters.length === 0) {
    checks.push({ code: "BATTERY_NO_INVERTER", params: {} });
  }
  const declared = storageInverters.some((x) => groupsOf(x.item).length > 0);
  for (const b of batteries) {
    const group = typeof b.item.rules.compatGroup === "string" ? b.item.rules.compatGroup : null;
    const compatible =
      group && declared ? storageInverters.filter((x) => groupsOf(x.item).includes(group)) : storageInverters;
    if (group && declared && storageInverters.length > 0 && compatible.length === 0) {
      checks.push({ code: "BATTERY_INCOMPATIBLE", params: { model: name(b.item), group } });
      continue;
    }
    const perInverter = numberOr(b.item.rules.maxPerInverter);
    const inverterUnits = compatible.reduce((s, x) => s + x.count, 0);
    if (perInverter !== null && inverterUnits > 0 && b.count > perInverter * inverterUnits) {
      checks.push({
        code: "BATTERY_PER_INVERTER",
        params: { model: name(b.item), count: b.count, max: perInverter * inverterUnits },
      });
    }
  }
  for (const x of listed) {
    const max = numberOr(x.item.rules.maxParallel);
    if (max !== null && x.count > max) {
      checks.push({ code: "MAX_PARALLEL", params: { model: name(x.item), count: x.count, max } });
    }
  }
  if (site.roofAreaM2 !== null && bom.panels.areaM2 !== null && bom.panels.areaM2 > site.roofAreaM2 + 1e-9) {
    checks.push({
      code: "ROOF_AREA",
      params: { needed: Math.round(bom.panels.areaM2 * 10) / 10, available: site.roofAreaM2 },
    });
  }
  return checks;
}
