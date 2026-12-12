/**
 * The company's Google Sheet, as the field app sees it: the sheet's data server (apps/sheet-script, Apps
 * Script v3) answers one POST with {action, args, token}, after Google's redirect. Text/plain keeps the
 * browser from a CORS preflight; the script's answers allow any origin.
 */

export type Table = "customers" | "projects" | "designs" | "proposals" | "activities" | "items" | "settings";

export interface Row {
  id: string;
  version: number;
  deleted: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
}
export type CustomerKind = "individual" | "business" | "nonProfit";
export interface Customer extends Row {
  kind: CustomerKind | null;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  taxId: string | null;
  address: string | null;
  locality: string | null;
  vatReclaim: boolean | null;
  notes: string | null;
  legacyId: string | null;
}
export type Stage =
  | "lead"
  | "survey"
  | "analysis"
  | "design"
  | "proposal"
  | "negotiation"
  | "won"
  | "lost"
  | "installation"
  | "operation";
export interface Project extends Row {
  customerId: string;
  title: string;
  stage: Stage | null;
  siteName: string | null;
  siteAddress: string | null;
  siteLocality: string | null;
  roofAreaM2: number | null;
  annualKwh: number | null;
  expectedValueIls: number | null;
  notes: string | null;
  legacyId: string | null;
}
export interface Design extends Row {
  projectId: string;
  name: string;
  kind: "design" | "estimate" | null;
  pvKwp: number | null;
  batteryKwh: number | null;
  annualPvKwh: number | null;
  capexExVatIls: number | null;
  firstYearValueIls: number | null;
  paybackYears: number | null;
  irrPct: number | null;
  npvIls: number | null;
  profitIls: number | null;
  horizonYears: number | null;
  details: Record<string, unknown> | null;
}
export type ProposalStatus =
  "draft" | "pendingApproval" | "approved" | "sent" | "viewed" | "signed" | "declined" | "superseded";
export interface Proposal extends Row {
  projectId: string;
  designId: string | null;
  number: string | null;
  revision: number | null;
  status: ProposalStatus | null;
  netExVatIls: number | null;
  vatIls: number | null;
  totalInclVatIls: number | null;
  validUntil: string | null;
  signedBy: string | null;
  signedAt: string | null;
}
export type ActivityKind = "note" | "call" | "meeting" | "task" | "stageChange";
export interface Activity extends Row {
  projectId: string;
  kind: ActivityKind | null;
  text: string;
  dueAt: string | null;
  doneAt: string | null;
}
export interface Item extends Row {
  category: string;
  manufacturer: string | null;
  model: string;
  sku: string | null;
  unit: string | null;
  priceExVatIls: number | null;
  description: string | null;
  specs: Record<string, unknown> | null;
  active: boolean | null;
}
/** What the computer's SPARK writes for the phone's quick estimate (settings row "estimate"). */
export interface EstimateSettings {
  regulationVersion?: string;
  vatRate: number | null;
  staircase: { tiers: { fromKw: number; toKw: number; rate: number }[]; maxKw: number } | null;
  residentialPriceIlsExclVat: number | null;
  m2PerKwp: number;
  yieldKwhPerKwp: number;
}
export interface Setting extends Row {
  value: unknown;
}

export interface Tables {
  customers: Customer[];
  projects: Project[];
  designs: Design[];
  proposals: Proposal[];
  activities: Activity[];
  items: Item[];
  settings: Setting[];
}
export const TABLES: Table[] = [
  "customers",
  "projects",
  "designs",
  "proposals",
  "activities",
  "items",
  "settings",
];

export interface Session {
  token: string;
  username: string;
  role: "editor" | "viewer";
  expiresInSec: number;
  deviceToken?: string;
}

export interface WriteResult {
  id: string | null;
  status: "created" | "updated" | "deleted" | "error";
  version?: number;
  stale?: boolean;
  code?: string;
  error?: string;
  field?: string;
}

/** A refusal from the sheet, or no answer at all ("offline"). */
export class SheetError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "SheetError";
  }
}

export const SHEET_URL = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;

export async function call<T>(url: string, action: string, args: unknown[] = [], token?: string): Promise<T> {
  let text: string;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, args, ...(token ? { token } : {}) }),
      redirect: "follow",
    });
    text = await res.text();
  } catch {
    throw new SheetError("offline", "No answer from the sheet");
  }
  let body: { ok?: unknown; result?: unknown; code?: unknown; error?: unknown };
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    throw new SheetError("not_a_script", "The address did not answer as the sheet's script");
  }
  if (body.ok === true) return body.result as T;
  throw new SheetError(
    typeof body.code === "string" ? body.code : "error",
    typeof body.error === "string" ? body.error : "",
  );
}

/** Rows merged by id: the higher version wins (a pull since a time returns only what changed). */
export function merge(into: Tables, changed: Partial<Record<Table, Row[]>>): Tables {
  const out = { ...into } as Record<Table, Row[]>;
  for (const table of TABLES) {
    const rows = changed[table];
    if (!rows?.length) continue;
    const byId = new Map(out[table].map((r) => [r.id, r]));
    for (const r of rows) {
      const old = byId.get(r.id);
      if (!old || r.version >= old.version) byId.set(r.id, r);
    }
    out[table] = [...byId.values()];
  }
  return out as unknown as Tables;
}

export const emptyTables = (): Tables => ({
  customers: [],
  projects: [],
  designs: [],
  proposals: [],
  activities: [],
  items: [],
  settings: [],
});
