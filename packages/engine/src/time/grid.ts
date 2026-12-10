import { EngineError } from "../errors";
import { MS_PER_HOUR, daysFromCivil } from "./civil";
import type { TimeZone } from "./tz";

/**
 * A contiguous run of UTC hours. Series values are indexed from `startHour` (hours since 1970-01-01T00:00Z).
 * One element = the energy of that hour, labelled by its start (docs/product/01 §8.0).
 */
export interface HourGrid {
  startHour: number;
  length: number;
}

export interface HourlySeries extends HourGrid {
  /** kWh per hour; NaN marks a missing hour. */
  values: Float64Array;
}

export function hourOf(ms: number): number {
  return Math.floor(ms / MS_PER_HOUR);
}

export function msOfHour(hour: number): number {
  return hour * MS_PER_HOUR;
}

/** The UTC hours that make up a local calendar year (8760/8784 hours; DST does not change the count). */
export function localYearGrid(tz: TimeZone, year: number): HourGrid {
  return localRangeGrid(tz, daysFromCivil(year, 1, 1), daysFromCivil(year + 1, 1, 1));
}

/** The UTC hours from the start of local day `fromDay` (inclusive) to the start of `toDay` (exclusive). */
export function localRangeGrid(tz: TimeZone, fromDay: number, toDay: number): HourGrid {
  const start = tz.startOfLocalDay(fromDay);
  const end = tz.startOfLocalDay(toDay);
  if (start % MS_PER_HOUR !== 0 || end % MS_PER_HOUR !== 0) {
    throw new EngineError(
      "UNSUPPORTED_TIMEZONE",
      `Time zone ${tz.id} has a non-whole-hour offset; the hourly grid needs whole-hour offsets.`,
    );
  }
  return { startHour: start / MS_PER_HOUR, length: (end - start) / MS_PER_HOUR };
}

export function emptySeries(grid: HourGrid, fill = Number.NaN): HourlySeries {
  return { startHour: grid.startHour, length: grid.length, values: new Float64Array(grid.length).fill(fill) };
}

/** Sum of the finite values (missing hours are skipped). */
export function sumFinite(values: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (Number.isFinite(v)) s += v;
  }
  return s;
}

export function countFinite(values: ArrayLike<number>): number {
  let n = 0;
  for (let i = 0; i < values.length; i++) if (Number.isFinite(values[i]!)) n++;
  return n;
}

/** Copies the overlapping part of `series` onto `grid` (missing elsewhere). */
export function alignToGrid(series: HourlySeries, grid: HourGrid): HourlySeries {
  const out = emptySeries(grid);
  const from = Math.max(series.startHour, grid.startHour);
  const to = Math.min(series.startHour + series.length, grid.startHour + grid.length);
  for (let h = from; h < to; h++) out.values[h - grid.startHour] = series.values[h - series.startHour]!;
  return out;
}
