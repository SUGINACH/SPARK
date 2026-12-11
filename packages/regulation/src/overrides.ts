import { RegulationPackError } from "./errors";
import type { RegulationPack } from "./schema";

/**
 * A company's own value for one dated family of the pack (B-08, F-11): it wins over the pack's entries for the
 * days it covers, on the company's responsibility (confidence "tenant"), with the company's note as its source.
 */
export interface PackOverride {
  /** The family's path in the pack, e.g. "vat", "retail.flatTariff.residential", "tax.individual". */
  family: string;
  validFrom: string;
  validTo: string | null;
  value: unknown;
  note: string;
  source?: string | undefined;
}

interface DatedEntry {
  validFrom: string;
  validTo: string | null;
  [k: string]: unknown;
}

const isDatedList = (v: unknown): v is DatedEntry[] =>
  Array.isArray(v) &&
  v.length > 0 &&
  v.every((e) => typeof e === "object" && e !== null && typeof (e as DatedEntry).validFrom === "string");

/** Every family that has dated entries, by path: the families a company may override. */
export function overridableFamilies(pack: RegulationPack): string[] {
  const out: string[] = [];
  const walk = (node: unknown, path: string[]) => {
    if (isDatedList(node)) {
      out.push(path.join("."));
      return;
    }
    if (node && typeof node === "object" && !Array.isArray(node)) {
      for (const [k, v] of Object.entries(node))
        if (k !== "sources" && k !== "$comment") walk(v, [...path, k]);
    }
  };
  walk(pack, []);
  return out;
}

const DAY = 86_400_000;
const shift = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const end = (e: { validTo: string | null }) => e.validTo ?? "9999-12-31";

/** The entries of a family once an override covers [from, to]: the pack's are cut around it. */
function insert(entries: DatedEntry[], o: DatedEntry): DatedEntry[] {
  const from = o.validFrom;
  const to = end(o);
  const out: DatedEntry[] = [];
  for (const e of entries) {
    if (end(e) < from || e.validFrom > to) {
      out.push(e);
      continue;
    }
    if (e.validFrom < from) out.push({ ...e, validTo: shift(from, -1) });
    if (end(e) > to) out.push({ ...e, validFrom: shift(to, 1) });
  }
  out.push(o);
  return out.sort((a, b) => a.validFrom.localeCompare(b.validFrom));
}

/** A short, stable fingerprint of the overrides: it goes into the pack's version, so results record them. */
export function overridesTag(overrides: readonly PackOverride[]): string {
  const text = JSON.stringify(overrides);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/**
 * The pack with a company's overrides in place (not yet validated: parse it with parsePack). Each override
 * gets its own source entry, and confidence "tenant".
 */
export function applyOverrides(pack: RegulationPack, overrides: readonly PackOverride[]): RegulationPack {
  const copy = structuredClone(pack) as unknown as Record<string, unknown> & {
    sources: Record<string, unknown>;
  };
  const families = new Set(overridableFamilies(pack));
  const problems: string[] = [];
  overrides.forEach((o, k) => {
    if (!families.has(o.family)) {
      problems.push(`${o.family}: not a dated family of the pack`);
      return;
    }
    if (o.validTo !== null && o.validTo < o.validFrom) {
      problems.push(`${o.family}: validTo is before validFrom`);
      return;
    }
    const sourceId = `TENANT-OVERRIDE-${k + 1}`;
    copy.sources[sourceId] = {
      title: o.note,
      kind: "internal",
      ...(o.source && /^https?:\/\//.test(o.source) ? { url: o.source } : {}),
      ...(o.source && !/^https?:\/\//.test(o.source) ? { note: o.source } : {}),
    };
    const keys = o.family.split(".");
    const parent = keys
      .slice(0, -1)
      .reduce<Record<string, unknown>>((n, key) => n[key] as Record<string, unknown>, copy);
    const last = keys[keys.length - 1]!;
    const entries = parent[last] as DatedEntry[];
    const keyedBy = entries.find((e) => e.keyedBy !== undefined)?.keyedBy;
    parent[last] = insert(entries, {
      validFrom: o.validFrom,
      validTo: o.validTo,
      value: o.value,
      sources: [sourceId],
      confidence: "tenant",
      note: o.note,
      ...(keyedBy !== undefined ? { keyedBy } : {}),
    });
  });
  if (problems.length > 0) throw new RegulationPackError("Company overrides do not fit the pack", problems);
  return copy as unknown as RegulationPack;
}
