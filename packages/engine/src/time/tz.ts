import {
  MS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  civilFromDays,
  daysFromCivil,
  weekdayFromDays,
} from "./civil";

/**
 * Time-zone conversions through the IANA database (Intl), with per-year transition caching.
 * No hand-written DST rules (ADR-0005, V-20).
 */

export interface LocalTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  /** 0 = Sunday ... 6 = Saturday */
  weekday: number;
  /** Local calendar date as days since 1970-01-01. */
  dayNumber: number;
  /** UTC offset in minutes at this instant (e.g. 120 or 180 for Asia/Jerusalem). */
  offsetMinutes: number;
}

export interface Transition {
  /** First UTC instant (ms) with the new offset. */
  atMs: number;
  offsetBefore: number;
  offsetAfter: number;
}

interface YearInfo {
  startMs: number;
  startOffset: number;
  transitions: Transition[];
}

export class TimeZone {
  private static readonly instances = new Map<string, TimeZone>();

  static of(id: string): TimeZone {
    let tz = TimeZone.instances.get(id);
    if (!tz) {
      tz = new TimeZone(id);
      TimeZone.instances.set(id, tz);
    }
    return tz;
  }

  readonly id: string;
  private readonly dtf: Intl.DateTimeFormat;
  private readonly years = new Map<number, YearInfo>();

  private constructor(id: string) {
    this.id = id;
    this.dtf = new Intl.DateTimeFormat("en-US", {
      timeZone: id,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
  }

  /** Offset straight from Intl (slow path). */
  private intlOffsetMinutes(ms: number): number {
    const wholeSecond = Math.floor(ms / 1000) * 1000;
    const parts = this.dtf.formatToParts(new Date(wholeSecond));
    let y = 0;
    let mo = 0;
    let d = 0;
    let h = 0;
    let mi = 0;
    let s = 0;
    for (const p of parts) {
      switch (p.type) {
        case "year":
          y = Number(p.value);
          break;
        case "month":
          mo = Number(p.value);
          break;
        case "day":
          d = Number(p.value);
          break;
        case "hour":
          h = Number(p.value);
          break;
        case "minute":
          mi = Number(p.value);
          break;
        case "second":
          s = Number(p.value);
          break;
        default:
          break;
      }
    }
    const asUtc = daysFromCivil(y, mo, d) * MS_PER_DAY + h * MS_PER_HOUR + mi * MS_PER_MINUTE + s * 1000;
    return Math.round((asUtc - wholeSecond) / MS_PER_MINUTE);
  }

  private yearInfo(year: number): YearInfo {
    let info = this.years.get(year);
    if (info) return info;
    const startMs = daysFromCivil(year, 1, 1) * MS_PER_DAY;
    const endMs = daysFromCivil(year + 1, 1, 1) * MS_PER_DAY;
    const startOffset = this.intlOffsetMinutes(startMs);
    const transitions: Transition[] = [];
    let prevMs = startMs;
    let prevOffset = startOffset;
    for (let t = startMs + MS_PER_DAY; t <= endMs; t += MS_PER_DAY) {
      const off = this.intlOffsetMinutes(t);
      if (off !== prevOffset) {
        // Binary search (minute resolution) for the first instant with the new offset.
        let lo = prevMs;
        let hi = t;
        while (hi - lo > MS_PER_MINUTE) {
          const mid = lo + Math.floor((hi - lo) / 2 / MS_PER_MINUTE) * MS_PER_MINUTE;
          if (this.intlOffsetMinutes(mid) === prevOffset) lo = mid;
          else hi = mid;
        }
        if (hi < endMs) transitions.push({ atMs: hi, offsetBefore: prevOffset, offsetAfter: off });
        prevOffset = off;
      }
      prevMs = t;
    }
    info = { startMs, startOffset, transitions };
    this.years.set(year, info);
    return info;
  }

  /** UTC offset in minutes at the given instant. */
  offsetMinutes(ms: number): number {
    const year = civilFromDays(Math.floor(ms / MS_PER_DAY)).year;
    const info = this.yearInfo(year);
    let off = info.startOffset;
    for (const tr of info.transitions) {
      if (ms >= tr.atMs) off = tr.offsetAfter;
      else break;
    }
    return off;
  }

  /** Offset transitions during a Gregorian year (UTC-based year boundaries). */
  transitions(year: number): readonly Transition[] {
    return this.yearInfo(year).transitions;
  }

  toLocal(ms: number): LocalTime {
    const offsetMinutes = this.offsetMinutes(ms);
    const local = ms + offsetMinutes * MS_PER_MINUTE;
    const dayNumber = Math.floor(local / MS_PER_DAY);
    const c = civilFromDays(dayNumber);
    const inDay = local - dayNumber * MS_PER_DAY;
    return {
      year: c.year,
      month: c.month,
      day: c.day,
      hour: Math.floor(inDay / MS_PER_HOUR),
      minute: Math.floor((inDay % MS_PER_HOUR) / MS_PER_MINUTE),
      weekday: weekdayFromDays(dayNumber),
      dayNumber,
      offsetMinutes,
    };
  }

  /**
   * UTC instants (ms, ascending) that show the given local wall-clock time:
   * none in a spring-forward gap, two in a fall-back overlap, otherwise one.
   */
  localToUtc(year: number, month: number, day: number, hour: number, minute = 0): number[] {
    const naive = daysFromCivil(year, month, day) * MS_PER_DAY + hour * MS_PER_HOUR + minute * MS_PER_MINUTE;
    const offsets = new Set<number>([
      this.offsetMinutes(naive - MS_PER_DAY),
      this.offsetMinutes(naive),
      this.offsetMinutes(naive + MS_PER_DAY),
    ]);
    const out: number[] = [];
    for (const off of offsets) {
      const ms = naive - off * MS_PER_MINUTE;
      const l = this.toLocal(ms);
      if (l.year === year && l.month === month && l.day === day && l.hour === hour && l.minute === minute) {
        if (!out.includes(ms)) out.push(ms);
      }
    }
    return out.sort((a, b) => a - b);
  }

  /** First instant of a local calendar day (handles a gap at midnight by taking the transition instant). */
  startOfLocalDay(dayNumber: number): number {
    const c = civilFromDays(dayNumber);
    const hits = this.localToUtc(c.year, c.month, c.day, 0, 0);
    if (hits.length > 0) return hits[0]!;
    // Midnight does not exist: the day starts at the transition instant.
    const approx = dayNumber * MS_PER_DAY;
    for (const year of [c.year - 1, c.year, c.year + 1]) {
      for (const tr of this.transitions(year)) {
        if (Math.abs(tr.atMs - approx) < 2 * MS_PER_DAY && this.toLocal(tr.atMs).dayNumber === dayNumber) {
          return tr.atMs;
        }
      }
    }
    throw new RangeError(`Cannot resolve the start of local day ${dayNumber} in ${this.id}`);
  }
}
