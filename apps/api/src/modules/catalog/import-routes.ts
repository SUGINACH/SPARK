import { createTranslator } from "@spark/i18n";
import { and, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit/audit";
import { catalogItems, priceLists, prices } from "../../db/schema";
import { HttpError } from "../../http/errors";
import { routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { readXlsx } from "../../import/xlsx-read";
import { parseCatalogWorkbook, stable, storedValues, type ImportIssue, type ImportRow } from "./import";
import { canSeeCost, isUniqueViolation } from "./routes";

const he = createTranslator("he");

/** Largest workbook accepted, as base64 (about 10 MB of file). */
const MAX_BASE64 = 14 * 1024 * 1024;

const ImportBody = z.object({
  /** The .xlsx file, base64. */
  file: z
    .string()
    .min(1)
    .max(MAX_BASE64)
    .regex(/^[A-Za-z0-9+/=\s]+$/),
  /** The price list the prices go to; without one, only items are imported. */
  priceListId: z.uuid().optional().nullable(),
  /** False: check and report only. True: write, all or nothing. */
  apply: z.boolean().default(false),
});

type ItemRow = typeof catalogItems.$inferSelect;
type Action = "create" | "update" | "unchanged";

/** Importing the catalog workbook (CAT-07): check first, then write in one transaction. */
export function registerCatalogImportRoutes(
  app: FastifyInstance,
  deps: AppDeps,
  registry: RouteRegistry,
): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "POST",
      url: "/v1/catalog/import",
      summary:
        "Import the catalog workbook (the export's format): items matched by SKU or by manufacturer and model, and prices",
      tag: "Catalog",
      permission: "catalog:write",
      body: ImportBody,
      bodyLimit: MAX_BASE64 + 64 * 1024,
    },
    async ({ body, principal, req, tx }) => {
      const cost = canSeeCost(principal);
      const sheets = readXlsx(new Uint8Array(Buffer.from(body.file, "base64")));
      const parsed = parseCatalogWorkbook(he, sheets, { readCost: cost });
      return tx(async (t) => {
        if (body.priceListId) {
          const [list] = await t.select().from(priceLists).where(eq(priceLists.id, body.priceListId));
          if (!list) throw new HttpError(400, "PRICE_LIST_NOT_FOUND", "The price list does not exist.");
        }
        const existing = await t.select().from(catalogItems);
        const bySku = new Map(existing.filter((i) => i.sku).map((i) => [i.sku!.toLowerCase(), i]));
        const byKey = new Map(
          existing.map((i) => [`${i.category}|${i.manufacturer.toLowerCase()}|${i.model.toLowerCase()}`, i]),
        );
        const issues: ImportIssue[] = [...parsed.issues];
        const plan: { row: ImportRow; action: Action; target: ItemRow | null }[] = [];
        const claimed = new Set<string>();
        for (const row of parsed.rows) {
          const v = storedValues(row.item);
          const key = `${v.category}|${v.manufacturer.toLowerCase()}|${v.model.toLowerCase()}`;
          const skuOwner = v.sku ? bySku.get(v.sku.toLowerCase()) : undefined;
          const target = skuOwner ?? byKey.get(key) ?? null;
          if (target && target.category !== v.category) {
            issues.push({ sheet: row.sheet, row: row.row, column: null, code: "CATEGORY_MISMATCH" });
            continue;
          }
          // matched by name, but the SKU (or the new name) belongs to another item
          const nameOwner = byKey.get(key);
          if (
            target &&
            ((skuOwner && skuOwner.id !== target.id) || (nameOwner && nameOwner.id !== target.id))
          ) {
            issues.push({ sheet: row.sheet, row: row.row, column: null, code: "DUPLICATE_SKU" });
            continue;
          }
          // two rows of the file land on the same item
          if (target && claimed.has(target.id)) {
            issues.push({ sheet: row.sheet, row: row.row, column: null, code: "DUPLICATE_IN_FILE" });
            continue;
          }
          if (target) claimed.add(target.id);
          const same =
            target &&
            target.manufacturer === v.manufacturer &&
            target.model === v.model &&
            (target.sku ?? null) === v.sku &&
            target.unit === v.unit &&
            target.capexGroup === v.capexGroup &&
            target.active === v.active &&
            stable(target.specs) === stable(v.specs) &&
            stable(target.rules) === stable(v.rules);
          plan.push({ row, action: !target ? "create" : same ? "unchanged" : "update", target });
        }

        // prices that would change in the chosen version
        const listId = body.priceListId ?? null;
        const before = new Map<string, typeof prices.$inferSelect>();
        if (listId) {
          const ids = plan.flatMap((p) => (p.target ? [p.target.id] : []));
          if (ids.length) {
            for (const p of await t
              .select()
              .from(prices)
              .where(and(eq(prices.priceListId, listId), inArray(prices.itemId, ids)))) {
              before.set(p.itemId, p);
            }
          }
        }
        const priceChanges = listId
          ? plan.filter(({ row, target }) => {
              if (!row.price) return false;
              const b = target ? before.get(target.id) : undefined;
              if (!b) return true;
              return (
                b.saleIls !== row.price.saleIls ||
                (cost &&
                  ((b.costIls ?? null) !== row.price.costIls || (b.supplier ?? null) !== row.price.supplier))
              );
            })
          : [];
        const count = (a: Action) => plan.filter((p) => p.action === a).length;
        const report = {
          created: count("create"),
          updated: count("update"),
          unchanged: count("unchanged"),
          prices: priceChanges.length,
          sheets: parsed.sheets,
          issues,
          ignoredColumns: parsed.ignoredColumns,
          lines: plan.slice(0, 1000).map((p) => ({
            sheet: p.row.sheet,
            row: p.row.row,
            action: p.action,
            name: `${p.row.item.manufacturer} ${p.row.item.model}`,
          })),
        };
        if (!body.apply) return { ...report, applied: false };
        if (issues.length > 0) {
          throw new HttpError(422, "IMPORT_HAS_ISSUES", "Fix the problems in the workbook first.", {
            issues: issues.length,
          });
        }

        // write: new items, changed items, then prices
        const ids = new Map<ImportRow, string>();
        try {
          const creates = plan.filter((p) => p.action === "create");
          if (creates.length) {
            const rows = await t
              .insert(catalogItems)
              .values(
                creates.map((p) => ({
                  ...storedValues(p.row.item),
                  tenantId: principal.tenantId,
                  createdBy: principal.userId,
                })),
              )
              .returning({ id: catalogItems.id });
            creates.forEach((p, i) => ids.set(p.row, rows[i]!.id));
          }
          for (const p of plan) {
            if (p.target) ids.set(p.row, p.target.id);
            if (p.action !== "update") continue;
            await t
              .update(catalogItems)
              .set({ ...storedValues(p.row.item), updatedAt: new Date() })
              .where(eq(catalogItems.id, p.target!.id));
          }
        } catch (e) {
          if (isUniqueViolation(e)) {
            throw new HttpError(
              409,
              "DUPLICATE_ITEM",
              "An item with this manufacturer and model, or this SKU, already exists.",
            );
          }
          throw e;
        }
        for (const p of priceChanges) {
          const itemId = ids.get(p.row)!;
          const price = p.row.price!;
          const old = before.get(itemId);
          const values = {
            saleIls: price.saleIls,
            // without permission to see costs, the cost and supplier already there stay
            costIls: cost ? price.costIls : (old?.costIls ?? null),
            supplier: cost ? price.supplier : (old?.supplier ?? null),
            updatedAt: new Date(),
          };
          if (old) {
            await t
              .update(prices)
              .set(values)
              .where(and(eq(prices.priceListId, listId!), eq(prices.itemId, itemId)));
          } else {
            await t
              .insert(prices)
              .values({ ...values, tenantId: principal.tenantId, priceListId: listId!, itemId });
          }
        }
        await audit(t, principal, req.id, "import", "catalog", null, {
          created: { from: null, to: report.created },
          updated: { from: null, to: report.updated },
          prices: { from: null, to: report.prices },
          ...(listId ? { priceListId: { from: null, to: listId } } : {}),
        });
        return { ...report, applied: true };
      });
    },
  );
}
