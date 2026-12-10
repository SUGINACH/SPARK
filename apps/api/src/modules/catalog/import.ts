import {
  CapexGroup,
  CatalogCategory,
  CatalogItemInput,
  CatalogUnit,
  DEFAULT_CAPEX_GROUP,
  type CatalogItemParsed,
} from "@spark/domain";
import type { MessageKey, Translator } from "@spark/i18n";
import { GENERAL, RULES, SPECS, type Spec } from "../../export/catalog-columns";
import type { CellValue, SheetData } from "../../import/xlsx-read";

/**
 * Reading the catalog workbook back (CAT-07): the sheets the export writes, one per category, matched by
 * name, and their columns by header, so a workbook can go out, be edited in Excel and come back. Pure: it
 * turns cells into checked item inputs and prices, with the problems found and where.
 */

export type ImportIssueCode =
  "NO_HEADER" | "REQUIRED" | "INVALID" | "DUPLICATE_IN_FILE" | "CATEGORY_MISMATCH" | "DUPLICATE_SKU";

export interface ImportIssue {
  sheet: string;
  /** The row as Excel numbers it; null for a problem with the sheet. */
  row: number | null;
  /** The column's header; null when the problem is the whole row. */
  column: string | null;
  code: ImportIssueCode;
}

export interface ImportRow {
  sheet: string;
  row: number;
  item: CatalogItemParsed;
  /** The price columns of the row; null when the sale price is empty. */
  price: { saleIls: number; costIls: number | null; supplier: string | null } | null;
}

export interface ParsedWorkbook {
  rows: ImportRow[];
  issues: ImportIssue[];
  sheets: { name: string; category: CatalogCategory | null; rows: number }[];
  /** Columns read but not used, e.g. cost for a role that may not see costs. */
  ignoredColumns: string[];
}

const agorot = (v: number) => Math.round(v * 100) / 100;

/** "1,250.5", "21.5%", " 12 " → numbers; anything else → NaN. */
function toNumber(v: CellValue): number {
  if (typeof v === "number") return v;
  if (typeof v === "boolean" || v === null) return Number.NaN;
  const s = v.replace(/[,\s₪]/g, "");
  return s === "" ? Number.NaN : Number(s.replace(/%$/, ""));
}

const isEmpty = (v: CellValue | undefined) =>
  v === undefined || v === null || (typeof v === "string" && !v.trim());
const text = (v: CellValue) => (typeof v === "string" ? v.trim() : String(v));

export function parseCatalogWorkbook(
  t: Translator,
  sheets: readonly SheetData[],
  options: { readCost: boolean },
): ParsedWorkbook {
  const byLabel = <K extends string>(keys: readonly K[], label: (k: K) => string) => {
    const m = new Map<string, K>();
    for (const k of keys) {
      m.set(label(k).trim(), k);
      m.set(k, k);
    }
    return m;
  };
  const categories = byLabel(CatalogCategory.options, (c) => t.t(`catalog.category.${c}`));
  const units = byLabel(CatalogUnit.options, (u) => t.t(`catalog.unit.${u}`));
  const groups = byLabel(CapexGroup.options, (g) => t.t(`catalog.group.${g}`));
  const types = byLabel(["grid", "hybrid", "offgrid"] as const, (k) => t.t(`spec.type.${k}`));
  const yes = new Set([t.t("common.yes"), "yes", "true", "1"]);
  const no = new Set([t.t("common.no"), "no", "false", "0"]);
  const L = (k: MessageKey) => t.t(k);

  const out: ParsedWorkbook = { rows: [], issues: [], sheets: [], ignoredColumns: [] };
  const ignored = new Set<string>();
  const seen = new Map<string, { sheet: string; row: number }>();

  for (const sheet of sheets) {
    const category = categories.get(sheet.name.trim()) ?? null;
    if (!category) {
      out.sheets.push({ name: sheet.name, category: null, rows: 0 });
      continue;
    }
    // the header row: the first, within the first rows, with both manufacturer and model
    const headerAt = sheet.rows
      .slice(0, 12)
      .findIndex(
        (r) => r.some((c) => c === L("catalog.manufacturer")) && r.some((c) => c === L("catalog.model")),
      );
    if (headerAt < 0) {
      out.issues.push({ sheet: sheet.name, row: null, column: null, code: "NO_HEADER" });
      out.sheets.push({ name: sheet.name, category, rows: 0 });
      continue;
    }
    const header = new Map<string, number>();
    sheet.rows[headerAt]!.forEach((c, i) => {
      if (typeof c === "string" && c.trim()) header.set(c.trim(), i);
    });
    const specs = (SPECS[category] ?? GENERAL).filter((s) => !s.derived);
    const rules = RULES[category] ?? [];
    if (!options.readCost) {
      for (const k of ["catalog.cost", "catalog.supplier"] as const) if (header.has(L(k))) ignored.add(L(k));
    }

    let count = 0;
    for (let r = headerAt + 1; r < sheet.rows.length; r++) {
      const cells = sheet.rows[r] ?? [];
      if (cells.every((c) => isEmpty(c))) continue;
      const rowNumber = r + 1;
      const issue = (column: string | null, code: ImportIssueCode) =>
        out.issues.push({ sheet: sheet.name, row: rowNumber, column, code });
      const cell = (label: string): CellValue | undefined => {
        const i = header.get(label);
        return i === undefined ? undefined : cells[i];
      };
      let bad = false;
      const fail = (label: string) => {
        issue(label, "INVALID");
        bad = true;
      };
      const read = (s: Spec): unknown => {
        const label = L(s.label);
        const v = cell(label);
        if (isEmpty(v)) return undefined;
        switch (s.kind) {
          case "list":
            return text(v!)
              .split(/[,;،]/)
              .map((x) => x.trim())
              .filter(Boolean);
          case "type": {
            const k = types.get(text(v!));
            if (!k) fail(label);
            return k;
          }
          case "bool": {
            const x = text(v!).toLowerCase();
            if (yes.has(x)) return true;
            if (no.has(x)) return false;
            fail(label);
            return undefined;
          }
          default: {
            if (!s.style || s.style === "text") return text(v!);
            const n = toNumber(v!);
            if (!Number.isFinite(n)) {
              fail(label);
              return undefined;
            }
            // a share: a typed 21.5 or "21.5%" means 21.5%
            if (s.style === "pct")
              return typeof v === "string" && v.trim().endsWith("%") ? n / 100 : n > 1 ? n / 100 : n;
            return n;
          }
        }
      };
      const unitCell = cell(L("catalog.unit"));
      const unit = isEmpty(unitCell) ? undefined : units.get(text(unitCell!));
      if (!isEmpty(unitCell) && !unit) fail(L("catalog.unit"));
      const groupCell = cell(L("catalog.group"));
      const capexGroup = isEmpty(groupCell) ? undefined : groups.get(text(groupCell!));
      if (!isEmpty(groupCell) && !capexGroup) fail(L("catalog.group"));
      const activeCell = cell(L("catalog.active"));
      let active = true;
      if (!isEmpty(activeCell)) {
        const x = text(activeCell!).toLowerCase();
        if (no.has(x)) active = false;
        else if (!yes.has(x)) fail(L("catalog.active"));
      }
      const pick = (label: string) => {
        const v = cell(label);
        return isEmpty(v) ? undefined : text(v!);
      };
      const candidate = {
        category,
        manufacturer: pick(L("catalog.manufacturer")),
        model: pick(L("catalog.model")),
        sku: pick(L("catalog.sku")) ?? null,
        ...(unit ? { unit } : {}),
        capexGroup: capexGroup ?? null,
        active,
        specs: Object.fromEntries(
          specs.flatMap((s) => {
            const v = read(s);
            return v === undefined ? [] : [[s.key, v]];
          }),
        ),
        rules: Object.fromEntries(
          rules.flatMap((s) => {
            const v = read(s);
            return v === undefined ? [] : [[s.key, v]];
          }),
        ),
      };
      const parsed = CatalogItemInput.safeParse(candidate);
      if (!parsed.success) {
        for (const i of parsed.error.issues) {
          const [head, key] = i.path as string[];
          const spec =
            head === "specs"
              ? specs.find((s) => s.key === key)
              : head === "rules"
                ? rules.find((s) => s.key === key)
                : undefined;
          const column = spec
            ? L(spec.label)
            : head === "manufacturer" || head === "model" || head === "sku"
              ? L(`catalog.${head}`)
              : null;
          issue(column, i.code === "invalid_type" && i.input === undefined ? "REQUIRED" : "INVALID");
        }
        bad = true;
      }
      // prices: the sale price, and cost and supplier for those who may see costs
      let price: ImportRow["price"] = null;
      const sale = cell(L("catalog.sale"));
      if (!isEmpty(sale)) {
        const s = toNumber(sale!);
        const costCell = options.readCost ? cell(L("catalog.cost")) : undefined;
        const c = isEmpty(costCell) ? null : toNumber(costCell!);
        if (!(s >= 0 && s <= 100_000_000)) fail(L("catalog.sale"));
        else if (c !== null && !(c >= 0 && c <= 100_000_000)) fail(L("catalog.cost"));
        else {
          const supplier = options.readCost ? (pick(L("catalog.supplier")) ?? null) : null;
          price = { saleIls: agorot(s), costIls: c === null ? null : agorot(c), supplier };
        }
      }
      if (bad || !parsed.success) continue;
      const item = parsed.data;
      // the same item twice in the file
      const keys = [
        `${item.category}|${item.manufacturer.toLowerCase()}|${item.model.toLowerCase()}`,
        ...(item.sku ? [`sku|${item.sku.toLowerCase()}`] : []),
      ];
      if (keys.some((k) => seen.has(k))) {
        issue(null, "DUPLICATE_IN_FILE");
        continue;
      }
      for (const k of keys) seen.set(k, { sheet: sheet.name, row: rowNumber });
      out.rows.push({ sheet: sheet.name, row: rowNumber, item, price });
      count++;
    }
    out.sheets.push({ name: sheet.name, category, rows: count });
  }
  out.ignoredColumns = [...ignored];
  return out;
}

/** An item's stored values, as the create and update routes write them. */
export function storedValues(item: CatalogItemParsed) {
  return {
    category: item.category,
    manufacturer: item.manufacturer,
    model: item.model,
    sku: item.sku || null,
    unit: item.unit,
    capexGroup: item.capexGroup ?? DEFAULT_CAPEX_GROUP[item.category],
    specs: item.specs as Record<string, unknown>,
    rules: item.rules as Record<string, unknown>,
    active: item.active,
  };
}

/**
 * JSON with sorted keys and without empty values, to compare stored objects whatever order their keys were
 * written in, and whether a blank was stored as null or left out.
 */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v)
      .filter(
        (k) => (v as Record<string, unknown>)[k] !== undefined && (v as Record<string, unknown>)[k] !== null,
      )
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}
