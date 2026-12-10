import { EngineError } from "../errors";
import { MS_PER_HOUR } from "../time/civil";
import { alignToGrid, countFinite, localRangeGrid, type HourGrid, type HourlySeries } from "../time/grid";
import type { TimeZone } from "../time/tz";

export interface MeterYear {
  /** 365 local days ending with the last day that has a reading. */
  grid: HourGrid;
  /** The meter's readings on that grid; hours without a reading are NaN. */
  series: HourlySeries;
  /** Local day numbers: first day (inclusive) and the day after the last (exclusive). */
  fromDay: number;
  toDay: number;
  /** Share of the window's hours that have a reading. */
  coverage: number;
}

/**
 * The base year of a design from a meter file: the most recent 365 local days of readings. A design repeats
 * its base year over the system's life (with degradation), so the latest year is the best guess of the next
 * ones. Gaps are left for the caller to fill (unifySources with a typical profile as the helper source).
 */
export function meterBaseYear(series: HourlySeries, tz: TimeZone): MeterYear {
  let last = -1;
  for (let i = series.length - 1; i >= 0; i--) {
    if (Number.isFinite(series.values[i]!)) {
      last = i;
      break;
    }
  }
  if (last < 0) throw new EngineError("NO_DATA", "The meter series has no readings.");
  const toDay = tz.toLocal((series.startHour + last) * MS_PER_HOUR).dayNumber + 1;
  const fromDay = toDay - 365;
  const grid = localRangeGrid(tz, fromDay, toDay);
  const aligned = alignToGrid(series, grid);
  return { grid, series: aligned, fromDay, toDay, coverage: countFinite(aligned.values) / grid.length };
}
