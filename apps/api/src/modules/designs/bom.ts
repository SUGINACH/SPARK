import {
  bomChecks,
  priceBom,
  type BomCheck,
  type BomInputParsed,
  type BomItemFacts,
  type CatalogCategory,
  type CatalogUnit,
  type CapexGroup,
  type DesignInputParsed,
  type PricedBom,
} from "@spark/domain";
import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "../../db/database";
import { catalogItems, priceLists, prices } from "../../db/schema";
import { HttpError } from "../../http/errors";
import { priceListOn } from "../catalog/routes";

/** A design's bill of quantities as it was priced and checked when the design was made (`designs.bom`). */
export interface StoredBom {
  priceList: { id: string; name: string; validFrom: string } | null;
  priced: PricedBom;
  /** The catalog items as they were then: their specs and rules feed the engine and the checks. */
  items: Record<string, Omit<BomItemFacts, "price">>;
  checks: BomCheck[];
}

/**
 * Prices a design's bill of quantities from the price-list version it names, or the one in force today.
 * Custom-line costs are kept only for roles that may see costs. Lines that cannot be priced are refused
 * with their indexes, so the form can point at them.
 */
export async function resolveBom(
  t: Tx,
  request: BomInputParsed,
  entered: { kwp: number; batteryKwh: number },
  site: { roofAreaM2: number | null },
  options: { canSeeCost: boolean; today: string },
): Promise<{ stored: StoredBom; input: BomInputParsed }> {
  const list = request.priceListId
    ? ((await t.select().from(priceLists).where(eq(priceLists.id, request.priceListId)))[0] ?? null)
    : await priceListOn(t, options.today);
  if (request.priceListId && !list) {
    throw new HttpError(400, "BOM_PRICE_LIST_NOT_FOUND", "The price list does not exist.");
  }
  const input: BomInputParsed = {
    ...request,
    priceListId: list?.id ?? null,
    lines: request.lines.map((l) =>
      l.kind === "custom" && !options.canSeeCost ? { ...l, unitCostIls: null } : l,
    ),
  };
  const ids = [...new Set(input.lines.flatMap((l) => (l.kind === "item" ? [l.itemId] : [])))];
  const rows = ids.length ? await t.select().from(catalogItems).where(inArray(catalogItems.id, ids)) : [];
  const priceRows =
    ids.length && list
      ? await t
          .select()
          .from(prices)
          .where(and(eq(prices.priceListId, list.id), inArray(prices.itemId, ids)))
      : [];
  const facts = itemFactsFrom(rows, priceRows);
  const priced = priceBom(input, facts, entered);
  if (priced.problems.length > 0) {
    throw new HttpError(400, "BOM_INVALID", "Some lines of the bill of quantities cannot be priced.", {
      problems: priced.problems,
    });
  }
  const items = Object.fromEntries(
    [...facts].map(([id, f]) => {
      const { price: _price, ...rest } = f;
      return [id, rest];
    }),
  );
  return {
    stored: {
      priceList: list ? { id: list.id, name: list.name, validFrom: list.validFrom } : null,
      priced,
      items,
      checks: bomChecks(priced, facts, site),
    },
    input,
  };
}

/** Catalog rows with their prices in one price list, as the pure catalog functions take them. */
export function itemFactsFrom(
  rows: (typeof catalogItems.$inferSelect)[],
  priceRows: (typeof prices.$inferSelect)[],
): Map<string, BomItemFacts> {
  const priceOf = new Map(priceRows.map((p) => [p.itemId, p]));
  return new Map<string, BomItemFacts>(
    rows.map((r) => {
      const p = priceOf.get(r.id);
      return [
        r.id,
        {
          id: r.id,
          category: r.category as CatalogCategory,
          manufacturer: r.manufacturer,
          model: r.model,
          sku: r.sku,
          unit: r.unit as CatalogUnit,
          capexGroup: r.capexGroup as CapexGroup,
          active: r.active,
          specs: r.specs as Record<string, unknown>,
          rules: r.rules as Record<string, unknown>,
          price: p ? { saleIls: p.saleIls, costIls: p.costIls } : null,
        },
      ];
    }),
  );
}

/** The stored bill of quantities as a role sees it: cost and margin only with `catalog:cost`. */
export function bomDto(b: StoredBom, canSeeCost: boolean) {
  if (canSeeCost) return { ...b, costVisible: true };
  const p = b.priced;
  return {
    priceList: b.priceList,
    checks: b.checks,
    costVisible: false,
    priced: {
      ...p,
      lines: p.lines.map(({ unitCostIls: _u, costIls: _c, ...l }) => l),
      costIls: null,
      linesWithoutCost: null,
      marginIls: null,
      marginShare: null,
    },
  };
}

/** The design's input as a role sees it: custom-line costs only with `catalog:cost`. */
export function inputDto(input: DesignInputParsed, canSeeCost: boolean): DesignInputParsed {
  if (canSeeCost || !input.bom) return input;
  return {
    ...input,
    bom: {
      ...input.bom,
      lines: input.bom.lines.map((l) => (l.kind === "custom" ? { ...l, unitCostIls: null } : l)),
    },
  };
}

/** What the engine takes from the components listed, where the catalog has it (DES-07). */
export interface BomComponents {
  battery?: {
    depthOfDischarge: number;
    /** Round-trip efficiency, when every battery listed has one. */
    roundTripEfficiency: number | null;
    cRate: number;
    degradationAnnual: number | null;
    /** AC power of the hybrid and off-grid inverters listed, kW (null when there are none). */
    storageInverterKw: number | null;
    models: string[];
  };
  panels?: { degradationAnnual: number | null; models: string[] };
  /** AC power of every inverter listed, kW; null when one of them has no AC rating (F-08). */
  inverterAcKw?: number | null;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Averages weighted by size: by kWh for batteries, by kWp for panels; null when an item lacks the value. */
function weighted(parts: { weight: number; value: number | null }[]): number | null {
  const total = parts.reduce((s, p) => s + p.weight, 0);
  if (total <= 0 || parts.some((p) => p.value === null)) return null;
  return parts.reduce((s, p) => s + p.weight * p.value!, 0) / total;
}

export function componentsFromBom(b: StoredBom | null | undefined): BomComponents {
  if (!b) return {};
  const out: BomComponents = {};
  const units = new Map<string, number>();
  for (const l of b.priced.lines) {
    if (l.itemId && l.count !== null) units.set(l.itemId, (units.get(l.itemId) ?? 0) + l.count);
  }
  const listed = [...units].flatMap(([id, count]) => {
    const item = b.items[id];
    return item ? [{ item, count }] : [];
  });
  const name = (i: { manufacturer: string; model: string }) => `${i.manufacturer} ${i.model}`;
  const batteries = listed
    .filter((x) => x.item.category === "battery")
    .map((x) => ({ ...x, kwh: x.count * (num(x.item.specs.nominalKwh) ?? 0) }));
  if (batteries.length > 0) {
    const of = (key: string) => batteries.map((x) => ({ weight: x.kwh, value: num(x.item.specs[key]) }));
    const dod = weighted(of("depthOfDischarge"));
    const cRate = weighted(of("cRate"));
    const storageInverters = listed.filter(
      (x) =>
        x.item.category === "inverter" && (x.item.specs.type === "hybrid" || x.item.specs.type === "offgrid"),
    );
    if (dod !== null && cRate !== null) {
      out.battery = {
        depthOfDischarge: dod,
        roundTripEfficiency: weighted(of("roundTripEfficiency")),
        cRate,
        degradationAnnual: weighted(of("degradationAnnual")),
        storageInverterKw: storageInverters.length
          ? storageInverters.reduce((s, x) => s + x.count * (num(x.item.specs.acKw) ?? 0), 0)
          : null,
        models: [...new Set(batteries.map((x) => name(x.item)))],
      };
    }
  }
  const inverters = listed.filter((x) => x.item.category === "inverter");
  if (inverters.length > 0) {
    out.inverterAcKw = inverters.some((x) => num(x.item.specs.acKw) === null)
      ? null
      : inverters.reduce((sum, x) => sum + x.count * num(x.item.specs.acKw)!, 0);
  }
  const panels = listed
    .filter((x) => x.item.category === "panel")
    .map((x) => ({ ...x, kwp: (x.count * (num(x.item.specs.powerW) ?? 0)) / 1000 }));
  if (panels.length > 0) {
    out.panels = {
      degradationAnnual: weighted(
        panels.map((x) => ({ weight: x.kwp, value: num(x.item.specs.degradationAnnual) })),
      ),
      models: [...new Set(panels.map((x) => name(x.item)))],
    };
  }
  return out;
}
