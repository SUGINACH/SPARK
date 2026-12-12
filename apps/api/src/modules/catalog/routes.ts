import {
  CatalogCategory,
  CatalogItemInput,
  DEFAULT_CAPEX_GROUP,
  hasPermission,
  ListQuery,
  panelFootprintM2,
  PriceInput,
  PriceListInput,
  type CatalogItemParsed,
  type PanelSpecs,
} from "@spark/domain";
import { and, asc, desc, eq, ilike, lte, or, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit/audit";
import type { Tx } from "../../db/database";
import { catalogItems, priceLists, prices } from "../../db/schema";
import { HttpError, notFound } from "../../http/errors";
import { checkImagesExist } from "../images/routes";
import { IdParams, routeFactory, type AppDeps, type Principal, type RouteRegistry } from "../../http/route";
import { todayInIsrael } from "../../util/today";

/**
 * The catalog and its price lists (CAT-01..07). Sale prices are open to everyone in the company; cost and
 * margin only to roles with `catalog:cost` (§3.2), and they are left out of every answer for the others.
 */

type ItemRow = typeof catalogItems.$inferSelect;
type PriceListRow = typeof priceLists.$inferSelect;
type PriceRow = typeof prices.$inferSelect;

const agorot = (x: number) => Math.round(x * 100) / 100;

/** A unique index refused the row (PostgreSQL and PGlite, possibly wrapped by the query builder). */
export function isUniqueViolation(e: unknown): boolean {
  for (let x: unknown = e, i = 0; x && i < 4; x = (x as { cause?: unknown }).cause, i++) {
    if ((x as { code?: unknown }).code === "23505") return true;
  }
  return false;
}

export const canSeeCost = (p: Principal) => hasPermission(p.roles, "catalog:cost");

function priceDto(r: PriceRow | undefined, cost: boolean) {
  if (!r) return null;
  return {
    saleIls: r.saleIls,
    ...(cost
      ? {
          costIls: r.costIls,
          // margin as a share of the sale price
          marginShare: r.costIls !== null && r.saleIls > 0 ? (r.saleIls - r.costIls) / r.saleIls : null,
          supplier: r.supplier,
        }
      : {}),
  };
}

export function itemDto(r: ItemRow) {
  const specs = r.specs as Record<string, unknown>;
  return {
    id: r.id,
    category: r.category as CatalogCategory,
    manufacturer: r.manufacturer,
    model: r.model,
    sku: r.sku,
    unit: r.unit,
    capexGroup: r.capexGroup,
    specs,
    rules: r.rules as Record<string, unknown>,
    active: r.active,
    imageId: r.imageId,
    ...(r.category === "panel" ? { footprintM2: panelFootprintM2(specs as unknown as PanelSpecs) } : {}),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function priceListDto(r: PriceListRow, current: string | null, items: number) {
  return {
    id: r.id,
    name: r.name,
    validFrom: r.validFrom,
    currency: r.currency,
    current: r.id === current,
    items,
    createdAt: r.createdAt.toISOString(),
  };
}

/** The price-list version in force on a date (the latest one that started on or before it). */
export async function priceListOn(t: Tx, date: string): Promise<PriceListRow | null> {
  const [row] = await t
    .select()
    .from(priceLists)
    .where(lte(priceLists.validFrom, date))
    .orderBy(desc(priceLists.validFrom))
    .limit(1);
  return row ?? null;
}

async function loadPriceList(t: Tx, id: string): Promise<PriceListRow> {
  const [row] = await t.select().from(priceLists).where(eq(priceLists.id, id));
  if (!row) throw notFound("Price list");
  return row;
}

/** An item's price in the list in force today, as the list of items shows it. */
async function priceToday(t: Tx, itemId: string, cost: boolean) {
  const list = await priceListOn(t, todayInIsrael());
  if (!list) return null;
  const [p] = await t
    .select()
    .from(prices)
    .where(and(eq(prices.priceListId, list.id), eq(prices.itemId, itemId)));
  return priceDto(p, cost);
}

export async function loadItem(t: Tx, id: string): Promise<ItemRow> {
  const [row] = await t.select().from(catalogItems).where(eq(catalogItems.id, id));
  if (!row) throw notFound("Catalog item");
  return row;
}

function itemValues(body: CatalogItemParsed) {
  return {
    category: body.category,
    manufacturer: body.manufacturer,
    model: body.model,
    sku: body.sku || null,
    unit: body.unit,
    capexGroup: body.capexGroup ?? DEFAULT_CAPEX_GROUP[body.category],
    specs: body.specs,
    rules: body.rules,
    active: body.active,
    // left out (an Excel import knows no pictures): the picture stays as it is
    ...(body.imageId !== undefined ? { imageId: body.imageId } : {}),
  };
}

const duplicateItem = () =>
  new HttpError(
    409,
    "DUPLICATE_ITEM",
    "An item with this manufacturer and model, or this SKU, already exists.",
  );

const ItemQuery = ListQuery.extend({
  category: CatalogCategory.optional(),
  /** "all" includes items taken out of use. */
  active: z.enum(["true", "all"]).default("true"),
  priceListId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(500),
});

const PriceParams = z.object({ id: z.uuid(), itemId: z.uuid() });

export function registerCatalogRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "GET",
      url: "/v1/catalog/items",
      summary: "Catalog items with their price in a price-list version (the one in force today by default)",
      tag: "Catalog",
      permission: "catalog:read",
      query: ItemQuery,
    },
    async ({ query, principal, tx }) =>
      tx(async (t) => {
        const list = query.priceListId
          ? await loadPriceList(t, query.priceListId)
          : await priceListOn(t, todayInIsrael());
        const conditions = [
          query.category ? eq(catalogItems.category, query.category) : undefined,
          query.active === "true" ? eq(catalogItems.active, true) : undefined,
          query.q
            ? or(
                ilike(catalogItems.manufacturer, `%${query.q}%`),
                ilike(catalogItems.model, `%${query.q}%`),
                ilike(catalogItems.sku, `%${query.q}%`),
              )
            : undefined,
        ].filter((c) => c !== undefined);
        const rows = await t
          .select()
          .from(catalogItems)
          .where(conditions.length ? and(...conditions) : undefined)
          .orderBy(asc(catalogItems.category), asc(catalogItems.manufacturer), asc(catalogItems.model))
          .limit(query.limit)
          .offset(query.offset);
        const priced = list
          ? new Map(
              (await t.select().from(prices).where(eq(prices.priceListId, list.id))).map((p) => [
                p.itemId,
                p,
              ]),
            )
          : new Map<string, PriceRow>();
        const cost = canSeeCost(principal);
        return {
          priceList: list ? priceListDto(list, list.id, priced.size) : null,
          costVisible: cost,
          items: rows.map((r) => ({ ...itemDto(r), price: priceDto(priced.get(r.id), cost) })),
        };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/catalog/items",
      summary: "Add an item; its specs are checked against its category",
      tag: "Catalog",
      permission: "catalog:write",
      body: CatalogItemInput,
      successStatus: 201,
    },
    async ({ body, principal, req, tx }) =>
      tx(async (t) => {
        if (body.imageId) await checkImagesExist(t, [body.imageId]);
        let row: ItemRow;
        try {
          [row] = (await t
            .insert(catalogItems)
            .values({ ...itemValues(body), tenantId: principal.tenantId, createdBy: principal.userId })
            .returning()) as [ItemRow];
        } catch (e) {
          if (isUniqueViolation(e)) throw duplicateItem();
          throw e;
        }
        await audit(t, principal, req.id, "create", "catalog_item", row.id, {
          model: { from: null, to: `${body.manufacturer} ${body.model}` },
        });
        return { ...itemDto(row), price: null };
      }),
  );

  route(
    {
      method: "PUT",
      url: "/v1/catalog/items/:id",
      summary: "Replace an item's details (its category stays)",
      tag: "Catalog",
      permission: "catalog:write",
      params: IdParams,
      body: CatalogItemInput,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        const before = await loadItem(t, params.id);
        if (before.category !== body.category) {
          throw new HttpError(400, "CATEGORY_FIXED", "An item's category cannot change; add a new item.");
        }
        if (body.imageId) await checkImagesExist(t, [body.imageId]);
        let row: ItemRow;
        try {
          [row] = (await t
            .update(catalogItems)
            .set({ ...itemValues(body), updatedAt: new Date() })
            .where(eq(catalogItems.id, params.id))
            .returning()) as [ItemRow];
        } catch (e) {
          if (isUniqueViolation(e)) throw duplicateItem();
          throw e;
        }
        const changes: Record<string, unknown> = {};
        for (const k of [
          "manufacturer",
          "model",
          "sku",
          "unit",
          "capexGroup",
          "active",
          "imageId",
        ] as const) {
          if (before[k] !== row[k]) changes[k] = { from: before[k], to: row[k] };
        }
        for (const k of ["specs", "rules"] as const) {
          if (JSON.stringify(before[k]) !== JSON.stringify(row[k]))
            changes[k] = { from: before[k], to: row[k] };
        }
        if (Object.keys(changes).length)
          await audit(t, principal, req.id, "update", "catalog_item", row.id, changes);
        return { ...itemDto(row), price: await priceToday(t, row.id, canSeeCost(principal)) };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/catalog/items/:id/duplicate",
      summary: "Copy an item, with its prices in every price list (CAT-07)",
      tag: "Catalog",
      permission: "catalog:write",
      params: IdParams,
      successStatus: 201,
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        const src = await loadItem(t, params.id);
        // the first free "(copy n)" name for this manufacturer and model
        let model = `${src.model} (עותק)`;
        for (let n = 2; ; n++) {
          const [taken] = await t
            .select({ id: catalogItems.id })
            .from(catalogItems)
            .where(
              and(
                eq(catalogItems.category, src.category),
                sql`lower(${catalogItems.manufacturer}) = lower(${src.manufacturer})`,
                sql`lower(${catalogItems.model}) = lower(${model})`,
              ),
            );
          if (!taken) break;
          model = `${src.model} (עותק ${n})`;
        }
        const [row] = await t
          .insert(catalogItems)
          .values({
            tenantId: principal.tenantId,
            category: src.category,
            manufacturer: src.manufacturer,
            model,
            sku: null,
            unit: src.unit,
            capexGroup: src.capexGroup,
            specs: src.specs,
            rules: src.rules,
            active: src.active,
            imageId: src.imageId,
            createdBy: principal.userId,
          })
          .returning();
        const copied = await t.select().from(prices).where(eq(prices.itemId, src.id));
        if (copied.length) {
          await t
            .insert(prices)
            .values(copied.map((p) => ({ ...p, itemId: row!.id, updatedAt: new Date() })));
        }
        await audit(t, principal, req.id, "create", "catalog_item", row!.id, {
          duplicateOf: { from: null, to: src.id },
        });
        // the copy has the original's prices
        return { ...itemDto(row!), price: await priceToday(t, row!.id, canSeeCost(principal)) };
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/catalog/price-lists",
      summary: "Price-list versions, newest first, with the one in force today marked",
      tag: "Catalog",
      permission: "catalog:read",
    },
    async ({ tx }) =>
      tx(async (t) => {
        const current = await priceListOn(t, todayInIsrael());
        const rows = await t.select().from(priceLists).orderBy(desc(priceLists.validFrom));
        const counts = await t
          .select({ id: prices.priceListId, n: sql<number>`count(*)::int` })
          .from(prices)
          .groupBy(prices.priceListId);
        const count = new Map(counts.map((c) => [c.id, c.n]));
        return { items: rows.map((r) => priceListDto(r, current?.id ?? null, count.get(r.id) ?? 0)) };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/catalog/price-lists",
      summary: "Start a price-list version on a date, from another version's prices (CAT-05)",
      tag: "Catalog",
      permission: "catalog:write",
      body: PriceListInput,
      successStatus: 201,
    },
    async ({ body, principal, req, tx }) =>
      tx(async (t) => {
        const from = body.copyFrom
          ? await loadPriceList(t, body.copyFrom)
          : await priceListOn(t, body.validFrom);
        let row: PriceListRow;
        try {
          [row] = (await t
            .insert(priceLists)
            .values({
              tenantId: principal.tenantId,
              name: body.name,
              validFrom: body.validFrom,
              createdBy: principal.userId,
            })
            .returning()) as [PriceListRow];
        } catch (e) {
          if (isUniqueViolation(e)) {
            throw new HttpError(
              409,
              "DUPLICATE_PRICE_LIST_DATE",
              "A price list already starts on this date.",
            );
          }
          throw e;
        }
        let copied = 0;
        if (from) {
          const src = await t.select().from(prices).where(eq(prices.priceListId, from.id));
          if (src.length) {
            await t
              .insert(prices)
              .values(src.map((p) => ({ ...p, priceListId: row.id, updatedAt: new Date() })));
          }
          copied = src.length;
        }
        await audit(t, principal, req.id, "create", "price_list", row.id, {
          validFrom: { from: null, to: body.validFrom },
          ...(from ? { copyFrom: { from: null, to: from.id } } : {}),
        });
        const current = await priceListOn(t, todayInIsrael());
        return priceListDto(row, current?.id ?? null, copied);
      }),
  );

  route(
    {
      method: "PUT",
      url: "/v1/catalog/price-lists/:id/prices/:itemId",
      summary: "Set an item's price in a price-list version (shekels before VAT)",
      tag: "Catalog",
      permission: "catalog:write",
      params: PriceParams,
      body: PriceInput,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        await loadPriceList(t, params.id);
        await loadItem(t, params.itemId);
        const [before] = await t
          .select()
          .from(prices)
          .where(and(eq(prices.priceListId, params.id), eq(prices.itemId, params.itemId)));
        const values = {
          saleIls: agorot(body.saleIls),
          costIls: body.costIls === undefined || body.costIls === null ? null : agorot(body.costIls),
          supplier: body.supplier || null,
          updatedAt: new Date(),
        };
        const [row] = before
          ? await t
              .update(prices)
              .set(values)
              .where(and(eq(prices.priceListId, params.id), eq(prices.itemId, params.itemId)))
              .returning()
          : await t
              .insert(prices)
              .values({
                ...values,
                tenantId: principal.tenantId,
                priceListId: params.id,
                itemId: params.itemId,
              })
              .returning();
        // logged on the item, with the version it was priced in
        await audit(t, principal, req.id, before ? "update" : "create", "price", params.itemId, {
          priceListId: { from: null, to: params.id },
          saleIls: { from: before?.saleIls ?? null, to: row!.saleIls },
          costIls: { from: before?.costIls ?? null, to: row!.costIls },
        });
        return priceDto(row, canSeeCost(principal));
      }),
  );

  route(
    {
      method: "DELETE",
      url: "/v1/catalog/price-lists/:id/prices/:itemId",
      summary: "Remove an item's price from a price-list version",
      tag: "Catalog",
      permission: "catalog:write",
      params: PriceParams,
      successStatus: 204,
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        const gone = await t
          .delete(prices)
          .where(and(eq(prices.priceListId, params.id), eq(prices.itemId, params.itemId)))
          .returning();
        if (!gone.length) throw notFound("Price");
        await audit(t, principal, req.id, "delete", "price", params.itemId, {
          priceListId: { from: params.id, to: null },
          saleIls: { from: gone[0]!.saleIls, to: null },
        });
        return null;
      }),
  );
}
