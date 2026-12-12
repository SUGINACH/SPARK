import { createHash, randomUUID } from "node:crypto";
import {
  CatalogCategory,
  CatalogItemInput,
  CustomerInput,
  ProjectStage,
  type DesignInputParsed,
  type DesignSummary,
} from "@spark/domain";
import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../../audit/audit";
import type { Tx } from "../../db/database";
import {
  activities,
  catalogItems,
  contacts,
  customers,
  designs,
  priceLists,
  prices,
  projects,
  proposals,
  proposalVersions,
  sheetConnections,
  sheetSyncState,
  sites,
} from "../../db/schema";
import { HttpError } from "../../http/errors";
import type { Principal } from "../../http/route";
import { regulationFor } from "../../util/regulation";
import { todayInIsrael } from "../../util/today";
import { stable, storedValues } from "../catalog/import";
import { priceListOn } from "../catalog/routes";
import { signatureOf, type VersionSnapshot } from "../proposals/service";
import { loadCompanySettings } from "../settings/routes";
import type { SheetClient, SheetRow, SheetTable, UpsertResult } from "./client";

/**
 * Two-way sync between the company's data and its Google Sheet (apps/sheet-script). Both sides share ids
 * (UUIDs), so a row made on the phone keeps its id here. Per row, the sync state keeps the sheet's version
 * and a hash of the fields both sides last agreed on: a new version means the sheet changed, a new hash
 * that this side did. When both changed, the later change wins (ADR-0007), and the summary says so.
 *
 * What each side owns: customers, projects (with their site), activities and catalog items go both ways.
 * Designs, proposals and the quick-estimate settings are this side's: they are written to the sheet for
 * the phone and never taken back. A design or estimate that exists only in the sheet, and a project's
 * notes and yearly consumption (fields this side has no column for), become a note in the project's
 * activity. A row deleted in the sheet is not deleted here; the summary counts it.
 */

type Fields = Record<string, unknown>;
interface Local {
  fields: Fields;
  deleted: boolean;
  /** When this side last changed the row (ms). */
  at: number;
}
type LocalRows = Record<SheetTable, Map<string, Local>>;
interface State {
  sheetVersion: number;
  hash: string;
  extraHash: string | null;
}

export interface SyncSummary {
  at: string;
  pulled: Record<string, { created: number; updated: number }>;
  pushed: Record<string, { created: number; updated: number; deleted: number }>;
  /** Notes made in projects from what only the sheet keeps. */
  notes: number;
  conflicts: { table: string; id: string; kept: "sheet" | "here" }[];
  skipped: { table: string; id: string; code: string; detail?: string }[];
  /** Rows deleted in the sheet that are kept here. */
  deletedInSheet: number;
}

const ORDER: SheetTable[] = [
  "customers",
  "projects",
  "designs",
  "proposals",
  "activities",
  "items",
  "settings",
];
/** Tables the sheet may change here. */
const PULLED = new Set<SheetTable>(["customers", "projects", "activities", "items"]);
/** A state hash for rows that were deleted in the sheet (not pushed again) or deleted here (removed there). */
const DELETED_IN_SHEET = "deleted-in-sheet";
const DELETED_HERE = "deleted-here";
const BATCH = 200;
const RULE_KEYS = ["maxParallel", "maxPerInverter", "bmsIncluded", "compatGroup"];

const hashOf = (f: Fields) => createHash("sha256").update(stable(f)).digest("base64url");
const key = (table: string, id: string) => `${table}:${id}`;
const round = (n: number | null | undefined, digits = 0) =>
  n === null || n === undefined || !Number.isFinite(n) ? null : Math.round(n * 10 ** digits) / 10 ** digits;
const isUuid = (s: string) => z.uuid().safeParse(s).success;
const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const ils = (n: number) => new Intl.NumberFormat("he-IL", { maximumFractionDigits: 0 }).format(n);

interface Dated<T> {
  validFrom: string;
  validTo: string | null;
  value: T;
}
/** The entry in force on a day; after the last loaded period, the latest one (as the web estimate does). */
function inForce<T>(entries: readonly Dated<T>[] | undefined, day: string): T | null {
  if (!entries?.length) return null;
  const valid = entries.filter((e) => e.validFrom <= day && (e.validTo === null || e.validTo >= day));
  return (valid[0] ?? [...entries].sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0])?.value ?? null;
}

/** Every syncable row on this side, as the sheet's fields. */
export async function readLocal(t: Tx, tenantId: string): Promise<LocalRows> {
  const out: LocalRows = {
    customers: new Map(),
    projects: new Map(),
    designs: new Map(),
    proposals: new Map(),
    activities: new Map(),
    items: new Map(),
    settings: new Map(),
  };
  const firstContact = new Map<string, string>();
  for (const c of await t.select().from(contacts).orderBy(asc(contacts.createdAt))) {
    if (!firstContact.has(c.customerId)) firstContact.set(c.customerId, c.name);
  }
  const removedCustomers = new Set<string>();
  for (const c of await t.select().from(customers)) {
    const deleted = c.deletedAt !== null;
    if (deleted) removedCustomers.add(c.id);
    out.customers.set(c.id, {
      deleted,
      at: c.updatedAt.getTime(),
      fields: {
        kind: c.kind,
        name: c.name,
        contactName: firstContact.get(c.id) ?? null,
        phone: c.phone,
        email: c.email,
        taxId: c.taxId,
        address: c.address,
        locality: c.locality,
        vatReclaim: c.vatReclaim,
        notes: c.notes,
      },
    });
  }
  const siteById = new Map((await t.select().from(sites)).map((s) => [s.id, s]));
  const removedProjects = new Set<string>();
  for (const p of await t.select().from(projects)) {
    const s = p.siteId ? siteById.get(p.siteId) : undefined;
    const deleted = removedCustomers.has(p.customerId);
    if (deleted) removedProjects.add(p.id);
    out.projects.set(p.id, {
      deleted,
      at: Math.max(p.updatedAt.getTime(), s?.updatedAt.getTime() ?? 0),
      fields: {
        customerId: p.customerId,
        title: p.title,
        stage: p.stage,
        expectedValueIls: p.expectedValueIls,
        siteName: s?.name ?? null,
        siteAddress: s?.address ?? null,
        siteLocality: s?.locality ?? null,
        roofAreaM2: s?.roofAreaM2 ?? null,
      },
    });
  }
  for (const d of await t.select().from(designs)) {
    const s = d.summary as DesignSummary;
    const c = (d.input as DesignInputParsed).capexExVat;
    out.designs.set(d.id, {
      deleted: removedProjects.has(d.projectId),
      at: d.createdAt.getTime(),
      fields: {
        projectId: d.projectId,
        name: d.name,
        kind: "design",
        pvKwp: round(s.kwp, 2),
        batteryKwh: round(s.batteryKwh, 2),
        annualPvKwh: round(s.annualPvKwh),
        capexExVatIls: c ? round(c.pv + (c.storage ?? 0) + (c.other ?? 0)) : null,
        firstYearValueIls: round(s.year1BenefitIls),
        paybackYears: round(s.paybackYears, 1),
        irrPct: s.irr === null ? null : round(s.irr * 100, 1),
        npvIls: round(s.npvIls),
        profitIls: round(s.totalProfitIls),
        horizonYears: s.horizonYears,
      },
    });
  }
  const proposalRows = await t.select().from(proposals);
  const versionIds = proposalRows.map((p) => p.currentVersionId).filter((v): v is string => !!v);
  const versions = versionIds.length
    ? await t.select().from(proposalVersions).where(inArray(proposalVersions.id, versionIds))
    : [];
  const versionById = new Map(versions.map((v) => [v.id, v]));
  for (const p of proposalRows) {
    const v = p.currentVersionId ? versionById.get(p.currentVersionId) : undefined;
    if (!v) continue;
    const pricing = (v.snapshot as VersionSnapshot).data.pricing;
    const signature = await signatureOf(t, v);
    out.proposals.set(p.id, {
      deleted: removedProjects.has(p.projectId),
      at: p.updatedAt.getTime(),
      fields: {
        projectId: p.projectId,
        designId: v.designId,
        number: p.number,
        revision: v.version,
        status: v.status,
        netExVatIls: round(pricing.netExVat, 2),
        vatIls: round(pricing.vatIls, 2),
        totalInclVatIls: round(pricing.totalInclVat, 2),
        validUntil: v.validUntil,
        signedBy: signature?.name || null,
        signedAt: signature?.at ?? null,
      },
    });
  }
  for (const a of await t.select().from(activities)) {
    out.activities.set(a.id, {
      deleted: removedProjects.has(a.projectId),
      at: Math.max(a.createdAt.getTime(), a.doneAt?.getTime() ?? 0),
      fields: {
        projectId: a.projectId,
        kind: a.kind,
        text: a.text,
        dueAt: a.dueAt?.toISOString() ?? null,
        doneAt: a.doneAt?.toISOString() ?? null,
      },
    });
  }
  const list = await priceListOn(t, todayInIsrael());
  const priceOf = new Map(
    (list ? await t.select().from(prices).where(eq(prices.priceListId, list.id)) : []).map((p) => [
      p.itemId,
      p,
    ]),
  );
  for (const it of await t.select().from(catalogItems)) {
    const { description, ...specs } = it.specs as Fields;
    const rules = Object.fromEntries(
      Object.entries(it.rules as Fields).filter(([, v]) => v !== null && v !== undefined),
    );
    const price = priceOf.get(it.id);
    out.items.set(it.id, {
      deleted: false,
      at: Math.max(it.updatedAt.getTime(), price?.updatedAt.getTime() ?? 0),
      fields: {
        category: it.category,
        manufacturer: it.manufacturer,
        model: it.model,
        sku: it.sku,
        unit: it.unit,
        // the sale price only: cost, margin and supplier never leave this side
        priceExVatIls: price?.saleIls ?? null,
        description: typeof description === "string" && description ? description : null,
        specs: { ...specs, ...rules },
        active: it.active,
      },
    });
  }
  // what the phone's quick estimate needs: the company's assumptions and the regulation in force today
  const company = await loadCompanySettings(t, tenantId);
  const pack = regulationFor(company).pack as unknown as {
    version: string;
    vat: Dated<{ rate: number }>[];
    generation: {
      fitStaircase: Dated<{ tiers: { fromKw: number; toKw: number; rate: number }[]; maxKw: number }>[];
    };
    retail: { flatTariff: Record<string, Dated<{ price: number }>[]> };
  };
  const day = todayInIsrael();
  const flat = inForce(pack.retail.flatTariff.residential, day);
  out.settings.set("estimate", {
    deleted: false,
    at: 0,
    fields: {
      value: {
        regulationVersion: pack.version,
        vatRate: inForce(pack.vat, day)?.rate ?? null,
        staircase: inForce(pack.generation.fitStaircase, day),
        residentialPriceIlsExclVat: flat ? flat.price / 100 : null,
        m2PerKwp: company.production.m2PerKwp,
        yieldKwhPerKwp: company.production.yieldKwhPerKwp,
      },
    },
  });
  return out;
}

interface ApplyContext {
  tenantId: string;
  principal: Principal;
  defaults: { kind: string; vatReclaim: boolean };
  summary: SyncSummary;
}

const skip = (c: ApplyContext, table: string, id: string, code: string, detail?: string) => {
  c.summary.skipped.push({ table, id, code, ...(detail ? { detail } : {}) });
};
const count = (c: ApplyContext, table: string, created: boolean) => {
  const p = (c.summary.pulled[table] ??= { created: 0, updated: 0 });
  if (created) p.created++;
  else p.updated++;
};

async function applyCustomer(t: Tx, row: SheetRow, c: ApplyContext): Promise<boolean> {
  const [existing] = await t.select().from(customers).where(eq(customers.id, row.id));
  // removed or erased here: the sheet does not bring it back (the push removes or erases it there)
  if (existing?.deletedAt || existing?.erasedAt) return false;
  if (!existing && !isUuid(row.id)) return (skip(c, "customers", row.id, "id_not_uuid"), false);
  const candidate: Record<string, unknown> = {
    kind: typeof row.kind === "string" ? row.kind : (existing?.kind ?? c.defaults.kind),
    name: row.name,
    taxId: row.taxId ?? null,
    phone: row.phone ?? null,
    email: row.email ?? null,
    address: row.address ?? null,
    locality: row.locality ?? null,
    vatReclaim:
      typeof row.vatReclaim === "boolean" ? row.vatReclaim : (existing?.vatReclaim ?? c.defaults.vatReclaim),
    notes: row.notes ?? null,
  };
  let parsed = CustomerInput.safeParse(candidate);
  if (!parsed.success) {
    // a phone, an e-mail or an id in a form this side does not take: the customer comes without it
    const bad = new Set(parsed.error.issues.map((i) => String(i.path[0])));
    for (const f of ["phone", "email", "taxId"]) {
      if (bad.has(f) && candidate[f] !== null) {
        candidate[f] = null;
        skip(c, "customers", row.id, "field_dropped", f);
      }
    }
    parsed = CustomerInput.safeParse(candidate);
    if (!parsed.success)
      return (skip(c, "customers", row.id, "invalid", String(parsed.error.issues[0]?.path[0])), false);
  }
  const v = parsed.data;
  const values = {
    kind: v.kind,
    name: v.name,
    taxId: v.taxId ?? null,
    phone: v.phone ?? null,
    email: v.email ?? null,
    address: v.address ?? null,
    locality: v.locality ?? null,
    vatReclaim: v.vatReclaim,
    notes: v.notes ?? null,
  };
  if (existing)
    await t
      .update(customers)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(customers.id, row.id));
  else await t.insert(customers).values({ id: row.id, tenantId: c.tenantId, ...values });
  const contactName = str(row.contactName, 200);
  if (contactName) {
    const [first] = await t
      .select()
      .from(contacts)
      .where(eq(contacts.customerId, row.id))
      .orderBy(asc(contacts.createdAt))
      .limit(1);
    if (!first)
      await t.insert(contacts).values({ tenantId: c.tenantId, customerId: row.id, name: contactName });
    else if (first.name !== contactName)
      await t.update(contacts).set({ name: contactName }).where(eq(contacts.id, first.id));
  }
  count(c, "customers", !existing);
  return true;
}

async function applyProject(t: Tx, row: SheetRow, c: ApplyContext): Promise<boolean> {
  const [existing] = await t.select().from(projects).where(eq(projects.id, row.id));
  if (!existing && !isUuid(row.id)) return (skip(c, "projects", row.id, "id_not_uuid"), false);
  const customerId = typeof row.customerId === "string" ? row.customerId : "";
  if (existing && existing.customerId !== customerId)
    return (skip(c, "projects", row.id, "customer_changed"), false);
  const [customer] = isUuid(customerId)
    ? await t.select().from(customers).where(eq(customers.id, customerId))
    : [];
  if (!customer || customer.deletedAt) return (skip(c, "projects", row.id, "customer_missing"), false);
  const title = str(row.title, 200);
  if (!title) return (skip(c, "projects", row.id, "invalid", "title"), false);
  const stage = ProjectStage.safeParse(row.stage).success
    ? (row.stage as string)
    : (existing?.stage ?? "lead");
  const expected = num(row.expectedValueIls);
  const site = {
    name: str(row.siteName, 200),
    address: str(row.siteAddress, 300),
    locality: str(row.siteLocality, 100),
    roofAreaM2: num(row.roofAreaM2) && (row.roofAreaM2 as number) > 0 ? (row.roofAreaM2 as number) : null,
  };
  let siteId = existing?.siteId ?? null;
  if (Object.values(site).some((v) => v !== null)) {
    if (siteId) {
      const [current] = await t.select().from(sites).where(eq(sites.id, siteId));
      await t
        .update(sites)
        .set({ ...site, name: site.name ?? current?.name ?? title, updatedAt: new Date() })
        .where(eq(sites.id, siteId));
    } else {
      siteId = randomUUID();
      await t.insert(sites).values({
        id: siteId,
        tenantId: c.tenantId,
        customerId,
        ...site,
        name: site.name ?? "אתר",
        existingKwp: 0,
      });
    }
  }
  const values = {
    title,
    stage,
    expectedValueIls: expected !== null && expected >= 0 ? expected : null,
    siteId,
  };
  if (existing && existing.stage !== stage) {
    await t.insert(activities).values({
      tenantId: c.tenantId,
      projectId: row.id,
      kind: "stageChange",
      text: `${existing.stage} → ${stage}: מהגיליון`,
      createdBy: c.principal.userId,
    });
  }
  if (existing)
    await t
      .update(projects)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(projects.id, row.id));
  else await t.insert(projects).values({ id: row.id, tenantId: c.tenantId, customerId, ...values });
  count(c, "projects", !existing);
  return true;
}

async function applyActivity(t: Tx, row: SheetRow, c: ApplyContext): Promise<boolean> {
  const [existing] = await t.select().from(activities).where(eq(activities.id, row.id));
  if (!existing && !isUuid(row.id)) return (skip(c, "activities", row.id, "id_not_uuid"), false);
  const projectId = typeof row.projectId === "string" ? row.projectId : "";
  const [project] = isUuid(projectId)
    ? await t.select().from(projects).where(eq(projects.id, projectId))
    : [];
  if (!project) return (skip(c, "activities", row.id, "project_missing"), false);
  const text = str(row.text, 5000);
  const kind = ["note", "call", "meeting", "task", "stageChange"].includes(String(row.kind))
    ? String(row.kind)
    : "note";
  if (!text) return (skip(c, "activities", row.id, "invalid", "text"), false);
  const when = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v) : null);
  const values = { text, dueAt: when(row.dueAt), doneAt: when(row.doneAt) };
  if (existing) await t.update(activities).set(values).where(eq(activities.id, row.id));
  else {
    await t.insert(activities).values({
      id: row.id,
      tenantId: c.tenantId,
      projectId,
      kind,
      createdBy: c.principal.userId,
      ...values,
    });
  }
  count(c, "activities", !existing);
  return true;
}

/** A catalog item from the sheet: its specs and its combination rules come in one JSON there. */
async function applyItem(
  t: Tx,
  row: SheetRow,
  c: ApplyContext,
  list: () => Promise<string>,
): Promise<boolean> {
  const [existing] = await t.select().from(catalogItems).where(eq(catalogItems.id, row.id));
  if (!existing && !isUuid(row.id)) return (skip(c, "items", row.id, "id_not_uuid"), false);
  const category = CatalogCategory.safeParse(row.category);
  if (!category.success) return (skip(c, "items", row.id, "invalid", "category"), false);
  if (existing && existing.category !== category.data)
    return (skip(c, "items", row.id, "category_fixed"), false);
  const all =
    row.specs && typeof row.specs === "object" && !Array.isArray(row.specs) ? (row.specs as Fields) : {};
  const specs: Fields = {};
  const rules: Fields = {};
  for (const [k, v] of Object.entries(all)) {
    if (k === "legacy") continue;
    (RULE_KEYS.includes(k) ? rules : specs)[k] = v;
  }
  if (typeof row.description === "string" && row.description) specs.description = row.description;
  const parsed = CatalogItemInput.safeParse({
    category: category.data,
    manufacturer: str(row.manufacturer, 120) ?? "—",
    model: row.model,
    sku: str(row.sku, 80),
    unit: row.unit ?? existing?.unit ?? "unit",
    capexGroup: existing?.capexGroup ?? null,
    specs,
    rules,
    active: typeof row.active === "boolean" ? row.active : (existing?.active ?? true),
    ...(existing ? { imageId: existing.imageId } : {}),
  });
  if (!parsed.success) {
    // say which specs are missing, for whoever completes the item
    const missing = [...new Set(parsed.error.issues.map((i) => i.path.join(".")))].join(", ");
    return (skip(c, "items", row.id, "specs_incomplete", missing), false);
  }
  const values = storedValues(parsed.data);
  // the same model or code under another id would break the catalog's uniqueness
  const same = await t
    .select({ id: catalogItems.id })
    .from(catalogItems)
    .where(
      or(
        and(
          eq(catalogItems.category, values.category),
          sql`lower(${catalogItems.manufacturer}) = lower(${values.manufacturer})`,
          sql`lower(${catalogItems.model}) = lower(${values.model})`,
        ),
        values.sku ? sql`lower(${catalogItems.sku}) = lower(${values.sku})` : sql`false`,
      ),
    );
  if (same.some((s) => s.id !== row.id))
    return (skip(c, "items", row.id, "duplicate_item", values.model), false);
  if (existing)
    await t
      .update(catalogItems)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(catalogItems.id, row.id));
  else
    await t
      .insert(catalogItems)
      .values({ id: row.id, tenantId: c.tenantId, ...values, createdBy: c.principal.userId });
  const price = num(row.priceExVatIls);
  if (price !== null && price >= 0) {
    const listId = await list();
    const [old] = await t
      .select()
      .from(prices)
      .where(and(eq(prices.priceListId, listId), eq(prices.itemId, row.id)));
    if (!old)
      await t
        .insert(prices)
        .values({ tenantId: c.tenantId, priceListId: listId, itemId: row.id, saleIls: price });
    else if (old.saleIls !== price) {
      await t
        .update(prices)
        .set({ saleIls: price, updatedAt: new Date() })
        .where(and(eq(prices.priceListId, listId), eq(prices.itemId, row.id)));
    }
  }
  count(c, "items", !existing);
  return true;
}

/** A note in the project's activity, for what only the sheet keeps; false when there is no such project. */
async function note(t: Tx, c: ApplyContext, projectId: string, text: string): Promise<boolean> {
  const [project] = isUuid(projectId)
    ? await t.select().from(projects).where(eq(projects.id, projectId))
    : [];
  if (!project) return false;
  await t.insert(activities).values({
    tenantId: c.tenantId,
    projectId,
    kind: "note",
    text: text.slice(0, 5000),
    createdBy: c.principal.userId,
  });
  c.summary.notes++;
  return true;
}

function projectExtras(row: SheetRow): { hash: string | null; text: string | null } {
  const notes = str(row.notes, 4000);
  const kwh = num(row.annualKwh);
  const legacy = str(row.legacyId, 40);
  if (!notes && kwh === null && !legacy) return { hash: null, text: null };
  const lines = [
    "מהגיליון:",
    ...(notes ? [notes] : []),
    ...(kwh !== null ? [`צריכה שנתית: ${ils(kwh)} קוט"ש`] : []),
    ...(legacy ? [`מזהה במערכת הקודמת: ${legacy}`] : []),
  ];
  return { hash: hashOf({ notes, kwh, legacy }), text: lines.join("\n") };
}

function estimateNote(row: SheetRow): string {
  const d = row.details && typeof row.details === "object" ? (row.details as Fields) : {};
  const parts: [string, unknown, string][] = [
    ["הספק", row.pvKwp, ' קוו"ט'],
    ["אגירה", row.batteryKwh, ' קוט"ש'],
    ['עלות לפני מע"מ', row.capexExVatIls, " ₪"],
    ["ערך בשנה הראשונה", row.firstYearValueIls, " ₪"],
    ["רווח מצטבר", row.profitIls, " ₪"],
    ["תשואה פנימית", row.irrPct, "%"],
  ];
  const lines = parts.flatMap(([label, v, unit]) =>
    num(v) !== null ? [`${label}: ${ils(v as number)}${unit}`] : [],
  );
  if (typeof d.legacyReturn === "string" && d.legacyReturn)
    lines.push(`"תשואה" במערכת הקודמת: ${d.legacyReturn}`);
  const kind = row.kind === "design" ? "חלופה" : "הערכה";
  return [`${kind} מהגיליון: ${str(row.name, 200) ?? ""}`, ...lines].join("\n");
}

async function loadStates(t: Tx): Promise<Map<string, State>> {
  return new Map(
    (await t.select().from(sheetSyncState)).map((s) => [
      key(s.tbl, s.id),
      { sheetVersion: s.sheetVersion, hash: s.hash, extraHash: s.extraHash },
    ]),
  );
}

async function saveStates(t: Tx, tenantId: string, changed: Map<string, State>): Promise<void> {
  const now = new Date();
  for (const [k, s] of changed) {
    const [tbl, ...rest] = k.split(":");
    const id = rest.join(":");
    await t
      .insert(sheetSyncState)
      .values({
        tenantId,
        tbl: tbl!,
        id,
        sheetVersion: s.sheetVersion,
        hash: s.hash,
        extraHash: s.extraHash,
        syncedAt: now,
      })
      .onConflictDoUpdate({
        target: [sheetSyncState.tenantId, sheetSyncState.tbl, sheetSyncState.id],
        set: { sheetVersion: s.sheetVersion, hash: s.hash, extraHash: s.extraHash, syncedAt: now },
      });
  }
}

export interface SyncDeps {
  /** Runs `fn` in a transaction of the company (row-level security). */
  tx<T>(fn: (t: Tx) => Promise<T>): Promise<T>;
  principal: Principal;
  requestId: string;
  client: SheetClient;
  deviceToken: string;
}

/** One sync: take what changed in the sheet, then send what changed here. */
export async function syncWithSheet(deps: SyncDeps): Promise<SyncSummary> {
  const { tx, principal } = deps;
  const tenantId = principal.tenantId;
  // one sync at a time per company; a sync that died ten minutes ago no longer blocks
  const started = await tx((t) =>
    t
      .update(sheetConnections)
      .set({ syncStartedAt: new Date() })
      .where(
        or(
          isNull(sheetConnections.syncStartedAt),
          lt(sheetConnections.syncStartedAt, new Date(Date.now() - 600_000)),
        ),
      )
      .returning({
        lastPullAt: sheetConnections.lastPullAt,
        kind: sheetConnections.defaultCustomerKind,
        vat: sheetConnections.defaultVatReclaim,
      }),
  );
  const conn = started[0];
  if (!conn) throw new HttpError(409, "SHEET_SYNC_RUNNING", "A sync with the sheet is already running.");
  const summary: SyncSummary = {
    at: new Date().toISOString(),
    pulled: {},
    pushed: {},
    notes: 0,
    conflicts: [],
    skipped: [],
    deletedInSheet: 0,
  };
  try {
    const session = await deps.client.refresh(deps.deviceToken);
    // a little overlap: a row written while the last pull ran is read again, and recognised by its version
    const since = conn.lastPullAt ? new Date(Date.parse(conn.lastPullAt) - 120_000).toISOString() : null;
    const pulled = await deps.client.pull(session.token, since);
    const c: ApplyContext = {
      tenantId,
      principal,
      defaults: { kind: conn.kind, vatReclaim: conn.vat },
      summary,
    };

    const { local, states } = await tx(async (t) => {
      const states = await loadStates(t);
      const before = await readLocal(t, tenantId);
      const applied = new Map<string, number>();
      const extras = new Map<string, string | null>();
      let listId: string | null = null;
      const list = async () => {
        if (listId) return listId;
        const today = todayInIsrael();
        const current = await priceListOn(t, today);
        listId =
          current?.id ??
          (
            await t
              .insert(priceLists)
              .values({
                tenantId,
                name: "מחירון",
                validFrom: today,
                currency: "ILS",
                createdBy: principal.userId,
              })
              .returning({ id: priceLists.id })
          )[0]!.id;
        return listId;
      };
      for (const table of ORDER) {
        for (const row of pulled.tables[table] ?? []) {
          const k = key(table, row.id);
          const st = states.get(k);
          if (st && st.sheetVersion === row.version) continue; // nothing new in the sheet
          const mine = before[table].get(row.id);
          if (row.deleted) {
            if (mine && !mine.deleted) summary.deletedInSheet++;
            states.set(k, { sheetVersion: row.version, hash: DELETED_IN_SHEET, extraHash: null });
            continue;
          }
          if (table === "designs" && !mine) {
            // an estimate made on the phone, or a summary from the old system: a note, once per change
            if (await note(t, c, String(row.projectId ?? ""), estimateNote(row))) {
              states.set(k, { sheetVersion: row.version, hash: "noted", extraHash: null });
            } else skip(c, "designs", row.id, "project_missing");
            continue;
          }
          if (!PULLED.has(table)) continue;
          // both sides changed: the later change wins
          if (mine && st && st.hash !== hashOf(mine.fields)) {
            const sheetAt = Date.parse(row.updatedAt ?? "") || 0;
            if (mine.at >= sheetAt) {
              summary.conflicts.push({ table, id: row.id, kept: "here" });
              continue;
            }
            summary.conflicts.push({ table, id: row.id, kept: "sheet" });
          }
          const ok =
            table === "customers"
              ? await applyCustomer(t, row, c)
              : table === "projects"
                ? await applyProject(t, row, c)
                : table === "activities"
                  ? await applyActivity(t, row, c)
                  : await applyItem(t, row, c, list);
          if (!ok) continue;
          applied.set(k, row.version);
          if (table === "projects") {
            const extra = projectExtras(row);
            if (extra.hash && extra.hash !== (st?.extraHash ?? null)) await note(t, c, row.id, extra.text!);
            extras.set(k, extra.hash);
          }
        }
      }
      // the agreed state of each applied row: this side's fields as they now read
      const after = await readLocal(t, tenantId);
      for (const [k, version] of applied) {
        const [table, id] = k.split(":") as [SheetTable, string];
        const now = after[table].get(id);
        if (now)
          states.set(k, {
            sheetVersion: version,
            hash: hashOf(now.fields),
            extraHash: extras.get(k) ?? null,
          });
      }
      await saveStates(t, tenantId, states);
      return { local: after, states };
    });

    // send what changed here, parents before children
    const changed = new Map<string, State>();
    for (const table of ORDER) {
      const rows: { id: string; fields: Fields; baseVersion?: number }[] = [];
      const removals: string[] = [];
      for (const [id, mine] of local[table]) {
        const st = states.get(key(table, id));
        if (st?.hash === DELETED_IN_SHEET || st?.hash === DELETED_HERE) continue;
        if (mine.deleted) {
          if (!st) continue; // never reached the sheet
          // an erased customer's details are cleared there before the row is marked deleted (without the
          // links to its parents: the parent may already be marked deleted, and the links do not change)
          if (st.hash !== hashOf(mine.fields)) {
            const { customerId: _c, projectId: _p, designId: _d, ...fields } = mine.fields;
            rows.push({ id, fields, baseVersion: st.sheetVersion });
          }
          removals.push(id);
          continue;
        }
        if (st && st.hash === hashOf(mine.fields)) continue;
        rows.push({ id, fields: mine.fields, ...(st ? { baseVersion: st.sheetVersion } : {}) });
      }
      // rows that are gone here altogether (an erased customer's activities, a deleted design)
      for (const [k, st] of states) {
        const [tbl, ...rest] = k.split(":");
        const id = rest.join(":");
        if (tbl !== table || local[table].has(id)) continue;
        if (st.hash === DELETED_HERE || st.hash === DELETED_IN_SHEET || st.hash === "noted") continue;
        // an activity's text may be personal: it is blanked before the row is marked deleted
        if (table === "activities") rows.push({ id, fields: { text: "-" }, baseVersion: st.sheetVersion });
        removals.push(id);
      }
      const pushed = (summary.pushed[table] ??= { created: 0, updated: 0, deleted: 0 });
      for (let i = 0; i < rows.length; i += BATCH) {
        const batch = rows.slice(i, i + BATCH);
        const r = await deps.client.upsert(
          session.token,
          table,
          batch.map((b) => ({
            id: b.id,
            ...(b.baseVersion !== undefined ? { baseVersion: b.baseVersion } : {}),
            ...b.fields,
          })),
        );
        r.results.forEach((res: UpsertResult, j) => {
          const b = batch[j]!;
          const k = key(table, b.id);
          if (res.status === "created" || res.status === "updated") {
            pushed[res.status]++;
            changed.set(k, {
              sheetVersion: res.version ?? 1,
              hash: hashOf(b.fields),
              extraHash: states.get(k)?.extraHash ?? null,
            });
          } else if (res.code === "deleted") {
            summary.deletedInSheet++;
            changed.set(k, {
              sheetVersion: states.get(k)?.sheetVersion ?? 0,
              hash: DELETED_IN_SHEET,
              extraHash: null,
            });
          } else {
            summary.skipped.push({
              table,
              id: b.id,
              code: `sheet_${res.code ?? "error"}`,
              ...(res.field ? { detail: res.field } : {}),
            });
          }
        });
      }
      for (let i = 0; i < removals.length; i += BATCH) {
        const batch = removals.slice(i, i + BATCH);
        const r = await deps.client.remove(session.token, table, batch);
        r.results.forEach((res, j) => {
          const id = batch[j]!;
          if (res.status === "deleted") {
            pushed.deleted++;
            changed.set(key(table, id), {
              sheetVersion: res.version ?? 0,
              hash: DELETED_HERE,
              extraHash: null,
            });
          }
        });
      }
    }

    await tx(async (t) => {
      await saveStates(t, tenantId, changed);
      await t
        .update(sheetConnections)
        .set({ lastPullAt: pulled.serverTime, lastSync: summary, syncStartedAt: null, updatedAt: new Date() })
        .where(eq(sheetConnections.tenantId, tenantId));
      await audit(t, principal, deps.requestId, "sync", "sheet_connection", null, {
        pulled: { from: null, to: summary.pulled },
        pushed: { from: null, to: summary.pushed },
        conflicts: { from: null, to: summary.conflicts.length },
        skipped: { from: null, to: summary.skipped.length },
      });
    });
    return summary;
  } catch (e) {
    await tx((t) =>
      t.update(sheetConnections).set({ syncStartedAt: null }).where(eq(sheetConnections.tenantId, tenantId)),
    );
    throw e;
  }
}
