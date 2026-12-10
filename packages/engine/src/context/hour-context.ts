import type { Provenance, RegulationView, TouCalendar, TouHolidayDefinition } from "@spark/regulation";
import { dayInfo, isYomTov } from "../calendar/holidays";
import { isoFromDays, MS_PER_HOUR } from "../time/civil";
import type { HourGrid } from "../time/grid";
import type { TimeZone } from "../time/tz";

/** Season codes used across the engine. */
export const Season = { Winter: 0, Transition: 1, Summer: 2 } as const;
export type SeasonCode = (typeof Season)[keyof typeof Season];
export const SEASON_IDS = ["winter", "transition", "summer"] as const;

/** TOU day types (CALC-07). */
export const DayType = { Weekday: 0, Friday: 1, RestDay: 2 } as const;

/**
 * Per-hour local-calendar facts for a grid, computed once and shared by every calculation on that grid
 * (typed arrays, no object per hour: docs/product/02 §5.1).
 */
export interface HourContext {
  grid: HourGrid;
  tz: TimeZone;
  /** Local civil day (days since 1970-01-01). */
  day: Int32Array;
  year: Int16Array;
  month: Uint8Array;
  hour: Uint8Array;
  /** 0 = Sunday ... 6 = Saturday */
  weekday: Uint8Array;
  season: Uint8Array;
  dayType: Uint8Array;
  /** 1 = TOU peak hour. */
  peak: Uint8Array;
  /** Regulation entries used for the classification. */
  provenance: Provenance[];
}

function touDayType(day: number, weekday: number, cal: TouCalendar, def: TouHolidayDefinition): number {
  const info = dayInfo(day);
  const holiday =
    (def.restDayHolidays === "yomTov" || def.restDayHolidays === "yomTovAndIndependenceDay") &&
    info.yomTov !== null;
  const independence =
    def.restDayHolidays === "yomTovAndIndependenceDay" && info.special.includes("yom_haatzmaut");
  if (cal.restDayDays.includes(weekday) || holiday || independence) return DayType.RestDay;
  if (cal.fridayDays.includes(weekday)) return DayType.Friday;
  if (def.holidayEveAs === "friday" && isYomTov(day + 1)) return DayType.Friday;
  return DayType.Weekday;
}

export interface HourContextOptions {
  /**
   * Classify dates outside the loaded TOU calendar with the nearest known calendar (an explicit assumption,
   * recorded in provenance.assumedForDate). Default: fail.
   */
  assumeNearest?: boolean;
}

export function buildHourContext(
  grid: HourGrid,
  tz: TimeZone,
  regulation: RegulationView,
  options: HourContextOptions = {},
): HourContext {
  const n = grid.length;
  const ctx: HourContext = {
    grid,
    tz,
    day: new Int32Array(n),
    year: new Int16Array(n),
    month: new Uint8Array(n),
    hour: new Uint8Array(n),
    weekday: new Uint8Array(n),
    season: new Uint8Array(n),
    dayType: new Uint8Array(n),
    peak: new Uint8Array(n),
    provenance: [],
  };
  const seen = new Set<string>();
  let lastDay = Number.NaN;
  let seasonByMonth: Uint8Array = new Uint8Array(13);
  let peakTable: Uint8Array[] = []; // [season*3 + dayType] → 24 flags
  let dayTypeToday = 0;

  for (let i = 0; i < n; i++) {
    const l = tz.toLocal((grid.startHour + i) * MS_PER_HOUR);
    if (l.dayNumber !== lastDay) {
      lastDay = l.dayNumber;
      const iso = isoFromDays(l.dayNumber);
      const select = { nearest: options.assumeNearest === true };
      const cal = regulation.touCalendar(iso, select);
      const def = regulation.touHolidayDefinition(iso, select);
      for (const p of [cal.provenance, def.provenance]) {
        const key = `${p.family}@${p.validFrom}@${p.assumedForDate ? "assumed" : ""}`;
        if (!seen.has(key)) {
          seen.add(key);
          ctx.provenance.push(p);
        }
      }
      seasonByMonth = new Uint8Array(13);
      peakTable = [];
      for (const s of cal.value.seasons) {
        const code = SEASON_IDS.indexOf(s.id);
        for (const m of s.months) seasonByMonth[m] = code;
        (["weekday", "friday", "restDay"] as const).forEach((dt, dtIdx) => {
          const flags = new Uint8Array(24);
          for (const [from, to] of s.peakWindows[dt]) for (let h = from; h < to; h++) flags[h] = 1;
          peakTable[code * 3 + dtIdx] = flags;
        });
      }
      dayTypeToday = touDayType(l.dayNumber, l.weekday, cal.value, def.value);
    }
    const season = seasonByMonth[l.month]!;
    ctx.day[i] = l.dayNumber;
    ctx.year[i] = l.year;
    ctx.month[i] = l.month;
    ctx.hour[i] = l.hour;
    ctx.weekday[i] = l.weekday;
    ctx.season[i] = season;
    ctx.dayType[i] = dayTypeToday;
    ctx.peak[i] = peakTable[season * 3 + dayTypeToday]![l.hour]!;
  }
  return ctx;
}

/** Number of distinct local days that contain at least one peak hour, per season (V-25 day counts). */
export function peakDayCounts(ctx: HourContext): Record<(typeof SEASON_IDS)[number], number> {
  const days = [new Set<number>(), new Set<number>(), new Set<number>()];
  for (let i = 0; i < ctx.grid.length; i++) if (ctx.peak[i]) days[ctx.season[i]!]!.add(ctx.day[i]!);
  return { winter: days[0]!.size, transition: days[1]!.size, summer: days[2]!.size };
}
