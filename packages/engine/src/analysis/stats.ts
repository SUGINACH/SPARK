/** Robust statistics used by the analysis screens (ANL-08). Inputs are not modified. */

function sorted(values: readonly number[]): number[] {
  return values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
}

export function median(values: readonly number[]): number | null {
  const s = sorted(values);
  if (s.length === 0) return null;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export function mean(values: readonly number[]): number | null {
  const s = values.filter((v) => Number.isFinite(v));
  return s.length ? s.reduce((a, b) => a + b, 0) / s.length : null;
}

/** Mean after removing `fraction` of the values at each end (default 15%). */
export function trimmedMean(values: readonly number[], fraction = 0.15): number | null {
  const s = sorted(values);
  if (s.length === 0) return null;
  const cut = Math.round(s.length * fraction);
  const kept = s.slice(cut, s.length - cut);
  return mean(kept.length ? kept : s);
}

/** Mean of the top (or bottom) `fraction` of the values (at least one value). */
export function tailMean(
  values: readonly number[],
  fraction = 0.15,
  tail: "top" | "bottom" = "top",
): number | null {
  const s = sorted(values);
  if (s.length === 0) return null;
  const k = Math.max(1, Math.round(s.length * fraction));
  return mean(tail === "top" ? s.slice(-k) : s.slice(0, k));
}

export interface Summary {
  count: number;
  median: number | null;
  trimmedMean: number | null;
  topMean: number | null;
  bottomMean: number | null;
}

export function summarize(values: readonly number[], fraction = 0.15): Summary {
  return {
    count: values.filter((v) => Number.isFinite(v)).length,
    median: median(values),
    trimmedMean: trimmedMean(values, fraction),
    topMean: tailMean(values, fraction, "top"),
    bottomMean: tailMean(values, fraction, "bottom"),
  };
}

export interface RobustScore {
  value: number;
  score: number;
}

/**
 * Modified z-scores (Iglewicz & Hoaglin): M = (x − median) / (1.4826 · MAD);
 * when MAD = 0: M = (x − median) / (1.253314 · mean absolute deviation). CALC-09.
 */
export function modifiedZScores(values: readonly number[]): RobustScore[] {
  const med = median(values);
  if (med === null) return [];
  const absDev = values.map((v) => Math.abs(v - med));
  const mad = median(absDev)!;
  let scale: number;
  if (mad > 0) scale = 1.4826 * mad;
  else {
    const meanAd = mean(absDev)!;
    scale = 1.253314 * meanAd;
  }
  return values.map((v) => ({ value: v, score: scale > 0 ? (v - med) / scale : 0 }));
}
