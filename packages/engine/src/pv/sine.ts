import { sunTimesForDay } from "../sun/noaa";
import { MS_PER_HOUR } from "../time/civil";
import type { HourGrid } from "../time/grid";
import type { TimeZone } from "../time/tz";

/**
 * Fallback PV production model (CALC-10, V-34), ported from the prototype's solar-model.js but on UTC
 * instants (so DST cannot shift the curve, V-20):
 *   daily energy = annual × f_month / Σ_m (f_m × nominal days of m);
 *   within the day: sin(π (t − sunrise)/(sunset − sunrise))^k, integrated per hour.
 * A typical-year hourly profile (TMY, e.g. PVGIS) is preferred when available.
 */
export interface SineModelParams {
  /** kWh per kWp per year at this site (after orientation and shading). */
  annualKwhPerKwp: number;
  /** Relative monthly factors (Jan..Dec). Prototype defaults, not validated against production data (V-30). */
  monthlyFactors: readonly number[];
  shapeExponent: number;
  location: { lat: number; lon: number };
}

/** Prototype defaults (settings.js). Estimates: each company sets its own regional yield (D-14 style). */
export const PROTOTYPE_MONTHLY_FACTORS = [
  0.66, 0.77, 0.96, 1.1, 1.19, 1.29, 1.29, 1.24, 1.1, 0.96, 0.77, 0.67,
] as const;
const NOMINAL_DAYS = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** kWh per kWp for each hour of the grid. */
export function pvPerKwpSine(grid: HourGrid, tz: TimeZone, p: SineModelParams): Float64Array {
  if (p.monthlyFactors.length !== 12) throw new RangeError("monthlyFactors needs 12 values");
  const norm = p.monthlyFactors.reduce((s, f, i) => s + f * NOMINAL_DAYS[i]!, 0);
  const out = new Float64Array(grid.length);
  const gridStart = grid.startHour * MS_PER_HOUR;
  const gridEnd = gridStart + grid.length * MS_PER_HOUR;
  const firstDay = tz.toLocal(gridStart).dayNumber;
  const lastDay = tz.toLocal(gridEnd - 1).dayNumber;
  const steps = 6;
  for (let day = firstDay; day <= lastDay; day++) {
    const sun = sunTimesForDay(day, p.location.lat, p.location.lon);
    if (sun.sunriseMs === null || sun.sunsetMs === null || sun.sunsetMs <= sun.sunriseMs) continue;
    const sr = sun.sunriseMs;
    const ss = sun.sunsetMs;
    const month = tz.toLocal(sr).month;
    const daily = (p.annualKwhPerKwp * p.monthlyFactors[month - 1]!) / norm;
    const len = ss - sr;
    const firstHour = Math.floor(sr / MS_PER_HOUR);
    const lastHour = Math.floor(ss / MS_PER_HOUR);
    const weights: number[] = [];
    let total = 0;
    for (let h = firstHour; h <= lastHour; h++) {
      const a = Math.max(h * MS_PER_HOUR, sr);
      const b = Math.min((h + 1) * MS_PER_HOUR, ss);
      let acc = 0;
      if (b > a) {
        for (let s = 0; s < steps; s++) {
          const t = a + ((b - a) * (s + 0.5)) / steps;
          acc += Math.sin((Math.PI * (t - sr)) / len) ** p.shapeExponent * ((b - a) / steps);
        }
      }
      weights.push(acc);
      total += acc;
    }
    if (total <= 0) continue;
    for (let h = firstHour; h <= lastHour; h++) {
      const idx = h - grid.startHour;
      if (idx >= 0 && idx < grid.length) out[idx] = (daily * weights[h - firstHour]!) / total;
    }
  }
  return out;
}
