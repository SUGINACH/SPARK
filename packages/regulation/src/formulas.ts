/**
 * Formulas that are part of a regulation's definition (shared by the full engine and the offline estimate).
 */

export interface StaircaseTier {
  fromKw: number;
  toKw: number;
  rate: number;
}

/**
 * Weighted staircase feed-in rate (decision 70103, CALC-11):
 *   T(P0,P1) = Σ_i t_i · |[P0,P1] ∩ [a_i,b_i]| / (P1 − P0)
 * Throws RangeError for P1 ≤ P0, P0 < 0 or P1 above the regulation's maximum (no tariff exists there).
 */
export function weightedStaircaseRate(
  p0Kw: number,
  p1Kw: number,
  tiers: readonly StaircaseTier[],
  maxKw: number,
): number {
  if (!(p1Kw > p0Kw) || p0Kw < 0)
    throw new RangeError(`Staircase needs 0 ≤ P0 < P1 (got P0=${p0Kw}, P1=${p1Kw}).`);
  if (p1Kw > maxKw + 1e-9)
    throw new RangeError(`The regulation defines no tariff above ${maxKw} kW (requested ${p1Kw} kW).`);
  let weighted = 0;
  for (const tier of tiers) {
    const overlap = Math.min(p1Kw, tier.toKw) - Math.max(p0Kw, tier.fromKw);
    if (overlap > 0) weighted += tier.rate * overlap;
  }
  return weighted / (p1Kw - p0Kw);
}
