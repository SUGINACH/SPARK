import { weightedStaircaseRate, type FitStaircase } from "@spark/regulation";
import { EngineError } from "../errors";

/**
 * Weighted staircase feed-in tariff (CALC-11, V-09, decision 70103):
 *   T(P0,P1) = Σ_i t_i · |[P0,P1] ∩ [a_i,b_i]| / (P1 − P0)
 * P0 = capacity already installed at the consumption point, P1 = total after the addition (kW).
 * Returns agorot/kWh. Above the regulation's maximum there is no tariff: an explained error, never zero.
 */
export function staircaseRate(p0Kw: number, p1Kw: number, staircase: FitStaircase): number {
  if (p1Kw > staircase.maxKw + 1e-9) {
    throw new EngineError(
      "TARIFF_OUT_OF_RANGE",
      `The regulation defines no tariff above ${staircase.maxKw} kW (requested ${p1Kw} kW).`,
      { maxKw: staircase.maxKw, p1Kw },
    );
  }
  try {
    return weightedStaircaseRate(p0Kw, p1Kw, staircase.tiers, staircase.maxKw);
  } catch (e) {
    throw new EngineError("INVALID_INPUT", (e as Error).message);
  }
}

export interface TrackPhase {
  fromYear: number;
  toYear: number;
  rate: number | null;
}

/** Rate (agorot/kWh) of a phased track in operating year `year` (1-based). Throws when the value is not loaded. */
export function phasedTrackRate(phases: readonly TrackPhase[], year: number, trackId: string): number {
  const phase = phases.find((p) => year >= p.fromYear && year <= p.toYear);
  if (!phase) return 0;
  if (phase.rate === null) {
    throw new EngineError(
      "MISSING_PARAMETER",
      `The ${trackId} track rate for year ${year} is not loaded; enter it explicitly.`,
      { trackId, year },
    );
  }
  return phase.rate;
}
