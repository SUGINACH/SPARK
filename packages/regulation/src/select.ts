import type { Confidence, EntryStatus, KeyedBy } from "./schema";

export interface DatedEntryLike<T> {
  validFrom: string;
  validTo: string | null;
  sources: string[];
  confidence: Confidence;
  note?: string | undefined;
  status?: EntryStatus | undefined;
  keyedBy?: KeyedBy | undefined;
  value: T;
}

/** Where a resolved value came from. Every engine result that uses regulation carries these. */
export interface Provenance {
  family: string;
  packId: string;
  packVersion: string;
  validFrom: string;
  validTo: string | null;
  sources: string[];
  confidence: Confidence;
  status: EntryStatus;
  note?: string | undefined;
  /** Set when no entry covers the date and the nearest one was used as an explicit assumption. */
  assumedForDate?: string;
}

export interface Resolved<T> {
  value: T;
  provenance: Provenance;
}

export type RegulationLookupCode =
  "NO_ENTRY_FOR_DATE" | "AMBIGUOUS_ENTRIES" | "VALUE_NOT_LOADED" | "OUT_OF_RANGE";

export class RegulationLookupError extends Error {
  readonly code: RegulationLookupCode;
  readonly family: string;
  readonly date: string | undefined;

  constructor(code: RegulationLookupCode, family: string, message: string, date?: string) {
    super(message);
    this.name = "RegulationLookupError";
    this.code = code;
    this.family = family;
    this.date = date;
  }
}

export interface SelectOptions {
  /** Include entries with status "proposed" (consultations). Default false. */
  allowProposed?: boolean;
  /**
   * When no in-force entry covers the date, use the nearest one in time instead of failing.
   * The result is marked (provenance.assumedForDate) and must be shown as an assumption.
   */
  nearest?: boolean;
}

export interface PackMeta {
  id: string;
  version: string;
}

/** True when `date` (YYYY-MM-DD) falls inside the inclusive validity range. ISO dates compare lexically. */
export function isWithin(date: string, validFrom: string, validTo: string | null): boolean {
  return date >= validFrom && (validTo === null || date <= validTo);
}

/**
 * Select the single entry that is valid on `date`.
 * In-force entries win over proposed ones; proposals are considered only when allowed and no in-force entry exists.
 * Throws RegulationLookupError when nothing (or more than one entry) applies: the engine never guesses.
 */
export function selectEntry<T>(
  family: string,
  entries: readonly DatedEntryLike<T>[],
  date: string,
  meta: PackMeta,
  options: SelectOptions = {},
): Resolved<T> {
  const matching = entries.filter((e) => isWithin(date, e.validFrom, e.validTo));
  const inForce = matching.filter((e) => (e.status ?? "inForce") === "inForce");
  const proposed = matching.filter((e) => e.status === "proposed");

  let candidates = inForce;
  if (candidates.length === 0 && options.allowProposed) candidates = proposed;

  if (candidates.length === 0 && options.nearest) {
    const inForceAll = entries.filter((e) => (e.status ?? "inForce") === "inForce");
    const distance = (e: DatedEntryLike<T>) =>
      date < e.validFrom
        ? dayDistance(date, e.validFrom)
        : e.validTo !== null
          ? dayDistance(e.validTo, date)
          : 0;
    const nearest = inForceAll.slice().sort((a, b) => distance(a) - distance(b))[0];
    if (nearest) {
      const r = toResolved(family, nearest, meta);
      r.provenance.assumedForDate = date;
      return r;
    }
  }
  if (candidates.length === 0) {
    const hint = proposed.length > 0 ? " A proposal (not in force) exists for this date." : "";
    throw new RegulationLookupError(
      "NO_ENTRY_FOR_DATE",
      family,
      `No ${family} entry in pack ${meta.id}@${meta.version} is valid on ${date}.${hint}`,
      date,
    );
  }
  if (candidates.length > 1) {
    throw new RegulationLookupError(
      "AMBIGUOUS_ENTRIES",
      family,
      `${candidates.length} ${family} entries overlap on ${date} in pack ${meta.id}@${meta.version}.`,
      date,
    );
  }
  return toResolved(family, candidates[0]!, meta);
}

function toResolved<T>(family: string, entry: DatedEntryLike<T>, meta: PackMeta): Resolved<T> {
  return {
    value: entry.value,
    provenance: {
      family,
      packId: meta.id,
      packVersion: meta.version,
      validFrom: entry.validFrom,
      validTo: entry.validTo,
      sources: entry.sources,
      confidence: entry.confidence,
      status: entry.status ?? "inForce",
      note: entry.note,
    },
  };
}

function dayDistance(a: string, b: string): number {
  return Math.abs(Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;
}

/** Confidence levels that must be flagged to the user (never shown to end customers as verified). */
export function needsVerification(confidence: Confidence): boolean {
  return confidence === "low" || confidence === "unverified";
}
