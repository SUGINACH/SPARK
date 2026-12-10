import type { Locality } from "./schema";

/**
 * Locality lookup from free-text addresses (ported from the prototype's cities.js, with its test cases).
 * Normalisation: no niqqud or quotes, punctuation to spaces, "קרית"→"קריית", "תקוה"→"תקווה".
 */
export function normalizeHebrew(input: unknown): string {
  return String(input ?? "")
    .toLowerCase()
    .replace(/[֑-ׇ]/g, "")
    .replace(/["'׳״`´]/g, "")
    .replace(/[-־–—_.,;:()/\\|]/g, " ")
    .replace(/קרית/g, "קריית")
    .replace(/תקוה/g, "תקווה")
    .replace(/\s+/g, " ")
    .trim();
}

const STREET_WORDS = new Set([
  "רחוב",
  "רח",
  "שדרות",
  "שד",
  "דרך",
  "סמטת",
  "סמטה",
  "כיכר",
  "שכונת",
  "צומת",
  "מחלף",
]);
const PREFIX_LETTERS = "בלמהוכש";

export interface LocalityMatch {
  name: string;
  lat: number;
  lon: number;
}

export class LocalityIndex {
  private readonly index: { key: string; locality: Locality }[];
  private readonly localities: readonly Locality[];

  constructor(localities: readonly Locality[]) {
    this.localities = localities;
    this.index = localities
      .flatMap((l) => [l.name, ...l.aliases].map((n) => ({ key: normalizeHebrew(n), locality: l })))
      .filter((e) => e.key.length > 0)
      .sort((a, b) => b.key.length - a.key.length);
  }

  get all(): readonly Locality[] {
    return this.localities;
  }

  byName(name: string): LocalityMatch | null {
    const k = normalizeHebrew(name);
    const exact = this.localities.find((l) => normalizeHebrew(l.name) === k);
    const hit = exact ?? this.index.find((e) => e.key === k)?.locality;
    return hit ? { name: hit.name, lat: hit.lat, lon: hit.lon } : null;
  }

  /**
   * Finds the locality in an address. The last comma-separated segment wins; a name that follows a street word
   * ("רחוב ירושלים") is a street, not a city; a one-letter prefix ("בירושלים") is accepted.
   */
  matchAddress(address: string | null | undefined): LocalityMatch | null {
    if (!address) return null;
    const segments = String(address)
      .split(/[,\n;]/)
      .map(normalizeHebrew)
      .filter((s) => s.length > 0);
    for (let s = segments.length - 1; s >= 0; s--) {
      const seg = segments[s]!;
      let found: { key: string; locality: Locality } | null = null;
      let foundAt = -1;
      for (const entry of this.index) {
        const key = entry.key;
        let from = 0;
        let at: number;
        while ((at = seg.indexOf(key, from)) !== -1) {
          from = at + 1;
          const after = seg.charAt(at + key.length);
          if (after !== "" && after !== " ") continue;
          const before = at === 0 ? "" : seg.charAt(at - 1);
          let nameStart = at;
          let startOk = false;
          if (at === 0 || before === " ") startOk = true;
          else if (PREFIX_LETTERS.includes(before) && (at === 1 || seg.charAt(at - 2) === " ")) {
            startOk = true;
            nameStart = at - 1;
          }
          if (!startOk) continue;
          const prevToken = seg.slice(0, nameStart).trim().split(" ").pop();
          if (prevToken && STREET_WORDS.has(prevToken)) continue;
          // "שדרות" is both a city and "boulevard": followed by more words it is a boulevard.
          if (STREET_WORDS.has(key) && /[^\d\s]/.test(seg.slice(at + key.length))) continue;
          if (!found || key.length > found.key.length || (key.length === found.key.length && at > foundAt)) {
            found = entry;
            foundAt = at;
          }
        }
      }
      if (found) return { name: found.locality.name, lat: found.locality.lat, lon: found.locality.lon };
    }
    return null;
  }
}
