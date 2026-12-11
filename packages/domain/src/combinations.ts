import { panelFootprintM2, type BomItemFacts } from "./catalog";

/**
 * "Suggest combinations" (DES-03, DES-04): panels, inverters and batteries from the catalog that meet the
 * targets and the combination rules (CAT-03), cheapest first. One model of each kind per combination. Pure,
 * so every client can run it on the catalog it already has; the server prices whatever the user then saves.
 */

export interface CombinationTargets {
  /** PV power wanted, kWp. */
  kwp?: number | null;
  /** Roof area the panels may use, m². */
  roofAreaM2?: number | null;
  /** Nominal storage capacity wanted, kWh. */
  storageKwh?: number | null;
  /** Inverter AC power wanted, kW (optional; the panels set a minimum anyway). */
  inverterKw?: number | null;
  /** DC/AC ratio allowed for an inverter whose catalog entry has none (an assumption the user sees and sets). */
  defaultMaxDcAcRatio: number;
  /** How many combinations to return (default 10). */
  limit?: number;
}

export interface CombinationPart {
  itemId: string;
  count: number;
}

export interface Combination {
  panel: CombinationPart | null;
  /** The inverters for the panels; with batteries and no `storageInverter`, they take the batteries too. */
  inverter: CombinationPart | null;
  /** Battery inverters added next to grid inverters (AC coupling). */
  storageInverter: CombinationPart | null;
  battery: CombinationPart | null;
  kwp: number;
  batteryKwh: number;
  inverterAcKw: number;
  dcAcRatio: number | null;
  panelAreaM2: number | null;
  /** The parts at their price-list prices, before VAT. */
  priceIls: number;
}

export type CombinationShortfall = "NO_TARGET" | "NO_PANELS" | "NO_BATTERIES" | "NO_INVERTERS" | "NONE_FIT";

export interface CombinationResult {
  combinations: Combination[];
  /** Why nothing was found (absent when something was). */
  shortfall?: CombinationShortfall;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const positive = (v: number | null | undefined): number | null =>
  v !== null && v !== undefined && v > 0 ? v : null;
const EPS = 1e-9;

/** The price of `count` units, billed as the catalog bills the item (per unit, per kWp or per kWh). */
export function partAmount(item: BomItemFacts, count: number): number {
  return amount(item, count);
}

function amount(item: BomItemFacts, count: number): number {
  const sale = item.price!.saleIls;
  if (item.category === "panel" && item.unit === "kwp")
    return (count * (num(item.specs.powerW) ?? 0) * sale) / 1000;
  if (item.category === "battery" && item.unit === "kwh")
    return count * (num(item.specs.nominalKwh) ?? 0) * sale;
  return count * sale;
}

const isStorageInverter = (i: BomItemFacts) => i.specs.type === "hybrid" || i.specs.type === "offgrid";

/** A battery with a compatibility group works only with inverters that list it; one without, with any. */
function compatible(inverter: BomItemFacts, battery: BomItemFacts): boolean {
  if (!isStorageInverter(inverter)) return false;
  const group = typeof battery.rules.compatGroup === "string" ? battery.rules.compatGroup : null;
  if (!group) return true;
  return Array.isArray(inverter.specs.batteryGroups) && inverter.specs.batteryGroups.includes(group);
}

const withinParallel = (item: BomItemFacts, count: number) => {
  const max = num(item.rules.maxParallel);
  return max === null || count <= max;
};

interface PanelOption {
  item: BomItemFacts;
  count: number;
  kwp: number;
  areaM2: number;
  price: number;
}
interface BatteryOption {
  item: BomItemFacts;
  count: number;
  kwh: number;
  price: number;
}

/**
 * How many panels of a model (DES-04): with a power target and no roof, enough for the power; with a roof
 * and no power target, as many as fit; with both, enough for the power and only if they fit. Without
 * either, no panels.
 */
export function panelCount(
  panel: BomItemFacts,
  targets: Pick<CombinationTargets, "kwp" | "roofAreaM2">,
): number | null {
  const powerW = num(panel.specs.powerW);
  const length = num(panel.specs.lengthMm);
  const width = num(panel.specs.widthMm);
  if (powerW === null) return null;
  const kwp = positive(targets.kwp);
  const roof = positive(targets.roofAreaM2);
  const footprint =
    length !== null && width !== null
      ? panelFootprintM2({ lengthMm: length, widthMm: width, spacingM2: num(panel.specs.spacingM2) ?? 0 })
      : null;
  if (kwp !== null) {
    const count = Math.ceil((kwp * 1000) / powerW - EPS);
    if (roof !== null && (footprint === null || count * footprint > roof + EPS)) return null;
    return count;
  }
  if (roof !== null) {
    if (footprint === null) return null;
    const count = Math.floor(roof / footprint + EPS);
    return count > 0 ? count : null;
  }
  return null;
}

export function suggestCombinations(
  items: readonly BomItemFacts[],
  targets: CombinationTargets,
): CombinationResult {
  const limit = targets.limit ?? 10;
  const usable = items.filter((i) => i.active && i.price);
  const wantPv = positive(targets.kwp) !== null || positive(targets.roofAreaM2) !== null;
  const storage = positive(targets.storageKwh);
  if (!wantPv && storage === null) return { combinations: [], shortfall: "NO_TARGET" };

  const panels = usable.filter((i) => i.category === "panel" && num(i.specs.powerW) !== null);
  const batteries = usable.filter((i) => i.category === "battery" && num(i.specs.nominalKwh) !== null);
  const inverters = usable.filter((i) => i.category === "inverter" && num(i.specs.acKw) !== null);
  if (wantPv && panels.length === 0) return { combinations: [], shortfall: "NO_PANELS" };
  if (storage !== null && batteries.length === 0) return { combinations: [], shortfall: "NO_BATTERIES" };
  if (inverters.length === 0) return { combinations: [], shortfall: "NO_INVERTERS" };

  const panelOptions: (PanelOption | null)[] = wantPv
    ? panels.flatMap((item) => {
        const count = panelCount(item, targets);
        if (count === null || !withinParallel(item, count)) return [];
        const s = item.specs;
        return [
          {
            item,
            count,
            kwp: (count * num(s.powerW)!) / 1000,
            areaM2:
              count *
              panelFootprintM2({
                lengthMm: num(s.lengthMm) ?? 0,
                widthMm: num(s.widthMm) ?? 0,
                spacingM2: num(s.spacingM2) ?? 0,
              }),
            price: amount(item, count),
          },
        ];
      })
    : [null];
  const batteryOptions: (BatteryOption | null)[] =
    storage !== null
      ? batteries.flatMap((item) => {
          const kwh = num(item.specs.nominalKwh)!;
          const count = Math.ceil(storage / kwh - EPS);
          if (!withinParallel(item, count)) return [];
          return [{ item, count, kwh: count * kwh, price: amount(item, count) }];
        })
      : [null];

  /** AC power the inverters must give for the panels: the target, and the panels over the allowed ratio. */
  const acNeeded = (inv: BomItemFacts, kwp: number) =>
    Math.max(
      positive(targets.inverterKw) ?? 0,
      kwp > 0 ? kwp / (num(inv.specs.maxDcAcRatio) ?? targets.defaultMaxDcAcRatio) : 0,
    );
  const unitsFor = (inv: BomItemFacts, ac: number) =>
    ac > 0 ? Math.ceil(ac / num(inv.specs.acKw)! - EPS) : 0;
  const batteryUnits = (b: BatteryOption) => {
    const per = num(b.item.rules.maxPerInverter);
    return per === null ? 1 : Math.ceil(b.count / per - EPS);
  };
  const cheapest = <T extends { price: number }>(xs: T[]) =>
    xs.sort((a, b) => a.price - b.price).slice(0, limit);

  const out: Combination[] = [];
  const push = (
    p: PanelOption | null,
    b: BatteryOption | null,
    inverter: { item: BomItemFacts; count: number } | null,
    storageInverter: { item: BomItemFacts; count: number } | null,
  ) => {
    const kwp = p?.kwp ?? 0;
    const ac =
      (inverter ? inverter.count * num(inverter.item.specs.acKw)! : 0) +
      (storageInverter ? storageInverter.count * num(storageInverter.item.specs.acKw)! : 0);
    const pvAc = inverter ? inverter.count * num(inverter.item.specs.acKw)! : 0;
    out.push({
      panel: p ? { itemId: p.item.id, count: p.count } : null,
      inverter: inverter ? { itemId: inverter.item.id, count: inverter.count } : null,
      storageInverter: storageInverter
        ? { itemId: storageInverter.item.id, count: storageInverter.count }
        : null,
      battery: b ? { itemId: b.item.id, count: b.count } : null,
      kwp: Math.round(kwp * 1000) / 1000,
      batteryKwh: Math.round((b?.kwh ?? 0) * 1000) / 1000,
      inverterAcKw: Math.round(ac * 1000) / 1000,
      dcAcRatio: kwp > 0 && pvAc > 0 ? kwp / pvAc : null,
      panelAreaM2: p ? Math.round(p.areaM2 * 100) / 100 : null,
      priceIls:
        Math.round(
          ((p?.price ?? 0) +
            (b?.price ?? 0) +
            (inverter ? amount(inverter.item, inverter.count) : 0) +
            (storageInverter ? amount(storageInverter.item, storageInverter.count) : 0)) *
            100,
        ) / 100,
    });
  };

  for (const p of panelOptions) {
    const kwp = p?.kwp ?? 0;
    // grid inverters for the panels alone, cheapest first: they pair with a separate battery inverter
    const gridOnly =
      kwp > 0
        ? cheapest(
            inverters
              .filter((i) => i.specs.type === "grid")
              .flatMap((item) => {
                const count = unitsFor(item, acNeeded(item, kwp));
                return count > 0 && withinParallel(item, count)
                  ? [{ item, count, price: amount(item, count) }]
                  : [];
              }),
          )
        : [];
    for (const b of batteryOptions) {
      // one inverter model for everything listed (a hybrid one when there are batteries)
      for (const inv of inverters) {
        if (b && !compatible(inv, b.item)) continue;
        const count = Math.max(unitsFor(inv, acNeeded(inv, kwp)), b ? batteryUnits(b) : 0, 1);
        if (!withinParallel(inv, count)) continue;
        push(p, b, { item: inv, count }, null);
      }
      // AC coupling: grid inverters for the panels and a battery inverter for the batteries
      if (b && gridOnly.length > 0) {
        const storageSide = cheapest(
          inverters
            .filter((i) => compatible(i, b.item))
            .flatMap((item) => {
              const count = Math.max(batteryUnits(b), 1);
              return withinParallel(item, count) ? [{ item, count, price: amount(item, count) }] : [];
            }),
        );
        for (const g of gridOnly) for (const s of storageSide) push(p, b, g, s);
      }
    }
  }
  const target = positive(targets.kwp);
  out.sort(
    (a, b) =>
      a.priceIls - b.priceIls ||
      (target !== null ? Math.abs(a.kwp - target) - Math.abs(b.kwp - target) : b.kwp - a.kwp) ||
      a.batteryKwh - b.batteryKwh,
  );
  const combinations = out.slice(0, limit);
  return combinations.length > 0 ? { combinations } : { combinations, shortfall: "NONE_FIT" };
}

/** What sizing from the catalog uses (F-09): one panel model, one battery model or none, and the inverters. */
export interface CatalogSizingParts {
  panel: BomItemFacts;
  battery: BomItemFacts | null;
  inverters: BomItemFacts[];
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/**
 * The sizes a catalog sizing run tries: each PV target rounded up to whole panels, each storage target up to
 * whole battery modules (no storage without a battery model), duplicates removed, zero kept.
 */
export function catalogSizes(
  targets: { pv: number[]; storage: number[] },
  parts: Pick<CatalogSizingParts, "panel" | "battery">,
): { pv: number[]; storage: number[] } {
  const panelKw = (num(parts.panel.specs.powerW) ?? 0) / 1000;
  const moduleKwh = parts.battery ? (num(parts.battery.specs.nominalKwh) ?? 0) : 0;
  const up = (x: number, unit: number) => (x <= 0 ? 0 : r3(Math.ceil(x / unit - EPS) * unit));
  const unique = (xs: number[]) => [...new Set(xs)].sort((a, b) => a - b);
  return {
    pv: panelKw > 0 ? unique(targets.pv.map((x) => up(x, panelKw))) : [],
    storage: moduleKwh > 0 ? unique(targets.storage.map((x) => up(x, moduleKwh))) : [0],
  };
}

/**
 * The cheapest valid parts for one size (CAT-03, DES-03) at their price-list prices before VAT, split
 * into the PV side (panels and the inverter that takes them) and the storage side (batteries, and the
 * battery inverter, or the inverter when there are no panels). Null when no combination fits the rules,
 * or for an empty system.
 */
export function catalogPartsCost(
  parts: CatalogSizingParts,
  kwp: number,
  kwh: number,
  defaultMaxDcAcRatio: number,
): { pv: number; storage: number; combination: Combination } | null {
  if (kwp <= 0 && kwh <= 0) return null;
  if (kwh > 0 && !parts.battery) return null;
  const items = [parts.panel, ...(kwh > 0 && parts.battery ? [parts.battery] : []), ...parts.inverters];
  const found = suggestCombinations(items, {
    kwp: kwp > 0 ? kwp : null,
    storageKwh: kwh > 0 ? kwh : null,
    defaultMaxDcAcRatio,
    limit: 1,
  }).combinations[0];
  if (!found) return null;
  const byId = new Map(items.map((i) => [i.id, i]));
  const cost = (p: CombinationPart | null) => {
    const item = p ? byId.get(p.itemId) : undefined;
    return item && p ? amount(item, p.count) : 0;
  };
  const inverter = cost(found.inverter);
  const pv = cost(found.panel) + (found.panel ? inverter : 0);
  const storage = cost(found.battery) + cost(found.storageInverter) + (found.panel ? 0 : inverter);
  return { pv: Math.round(pv * 100) / 100, storage: Math.round(storage * 100) / 100, combination: found };
}
