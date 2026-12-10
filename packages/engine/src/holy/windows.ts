import { hebrewFromDays, type HebrewDate } from "../calendar/hebrew";
import { holyChains, isHolyDay, type HolyChain } from "../calendar/holidays";
import { SUNSET_ZENITH, sunTimesForDay } from "../sun/noaa";
import { MS_PER_HOUR, MS_PER_MINUTE } from "../time/civil";
import type { HourGrid } from "../time/grid";
import type { TimeZone } from "../time/tz";

/**
 * Shabbat / Yom Tov windows and the Hebrew-day boundary (CALC-08, HAL-01..05).
 * The engine computes time windows from company settings; it does not rule on halachic suitability (D-07).
 */

export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface HolySettings {
  /** Minutes relative to sunset on the eve of the first holy day (default −20). */
  entryOffsetMinutes: number;
  /** Minutes relative to sunset on the last holy day (default +40). */
  exitOffsetMinutes: number;
  /** Minutes after sunset when an ordinary Hebrew day changes (default +4). */
  dayBoundaryOffsetMinutes: number;
  zenith?: number;
}

/** Neutral defaults (D-07). Every company sets its own according to its rabbinic guidance. */
export const DEFAULT_HOLY_SETTINGS: HolySettings = {
  entryOffsetMinutes: -20,
  exitOffsetMinutes: 40,
  dayBoundaryOffsetMinutes: 4,
};

export interface HolyWindow {
  chain: HolyChain;
  startMs: number;
  endMs: number;
  hours: number;
}

function sunsetMs(day: number, at: GeoPoint, zenith: number): number {
  const s = sunTimesForDay(day, at.lat, at.lon, zenith).sunsetMs;
  if (s === null) throw new RangeError(`No sunset on day ${day} at ${at.lat},${at.lon}`);
  return s;
}

/** Windows of all holy-day chains that overlap [fromDay, toDay): [sunset(D1−1)+entry, sunset(Dn)+exit]. */
export function holyWindows(
  fromDay: number,
  toDay: number,
  at: GeoPoint,
  settings: HolySettings = DEFAULT_HOLY_SETTINGS,
): HolyWindow[] {
  const zenith = settings.zenith ?? SUNSET_ZENITH;
  return holyChains(fromDay, toDay).map((chain) => {
    const startMs = sunsetMs(chain.firstDay - 1, at, zenith) + settings.entryOffsetMinutes * MS_PER_MINUTE;
    const endMs = sunsetMs(chain.lastDay, at, zenith) + settings.exitOffsetMinutes * MS_PER_MINUTE;
    return { chain, startMs, endMs, hours: (endMs - startMs) / MS_PER_HOUR };
  });
}

/**
 * Hebrew date at an instant: the day changes at sunset + boundary offset, and at the entry/exit offsets
 * where a holy chain begins or ends.
 */
export function hebrewDateAt(
  ms: number,
  tz: TimeZone,
  at: GeoPoint,
  settings: HolySettings = DEFAULT_HOLY_SETTINGS,
): HebrewDate {
  const civilDay = tz.toLocal(ms).dayNumber;
  const zenith = settings.zenith ?? SUNSET_ZENITH;
  const todayHoly = isHolyDay(civilDay);
  const tomorrowHoly = isHolyDay(civilDay + 1);
  let offset = settings.dayBoundaryOffsetMinutes;
  if (!todayHoly && tomorrowHoly) offset = settings.entryOffsetMinutes;
  else if (todayHoly && !tomorrowHoly) offset = settings.exitOffsetMinutes;
  const boundary = sunsetMs(civilDay, at, zenith) + offset * MS_PER_MINUTE;
  return hebrewFromDays(ms >= boundary ? civilDay + 1 : civilDay);
}

/**
 * Fraction of each grid hour that falls inside any of the windows (0..1). Used for window energy (CALC-14)
 * and for dispatch rules inside windows (CALC-13).
 */
export function windowCoverage(grid: HourGrid, windows: readonly HolyWindow[]): Float64Array {
  const out = new Float64Array(grid.length);
  const gridStart = grid.startHour * MS_PER_HOUR;
  const gridEnd = gridStart + grid.length * MS_PER_HOUR;
  for (const w of windows) {
    const s = Math.max(w.startMs, gridStart);
    const e = Math.min(w.endMs, gridEnd);
    if (e <= s) continue;
    const first = Math.floor((s - gridStart) / MS_PER_HOUR);
    const last = Math.ceil((e - gridStart) / MS_PER_HOUR);
    for (let i = first; i < last && i < grid.length; i++) {
      const hs = gridStart + i * MS_PER_HOUR;
      const overlap = Math.min(hs + MS_PER_HOUR, e) - Math.max(hs, s);
      if (overlap > 0) out[i] = Math.min(1, out[i]! + overlap / MS_PER_HOUR);
    }
  }
  return out;
}

/** Index of the window each hour belongs to (−1 = none); an hour belongs to a window if it overlaps it. */
export function windowIndexByHour(grid: HourGrid, windows: readonly HolyWindow[]): Int32Array {
  const out = new Int32Array(grid.length).fill(-1);
  const gridStart = grid.startHour * MS_PER_HOUR;
  windows.forEach((w, idx) => {
    const first = Math.max(0, Math.floor((w.startMs - gridStart) / MS_PER_HOUR));
    const last = Math.min(grid.length, Math.ceil((w.endMs - gridStart) / MS_PER_HOUR));
    for (let i = first; i < last; i++) out[i] = idx;
  });
  return out;
}
