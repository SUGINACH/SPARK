import { dayInfo, dayNamesHe, isSpecialDay, isYomTov, type SpecialDayKey } from "../calendar/holidays";
import type { HourContext } from "../context/hour-context";
import { SEASON_IDS } from "../context/hour-context";
import type { EngineWarning } from "../errors";
import type { HolyWindow } from "../holy/windows";
import { windowCoverage } from "../holy/windows";
import { daysInGregorianMonth, isoFromDays, MS_PER_HOUR } from "../time/civil";
import type { HourlySeries } from "../time/grid";
import { modifiedZScores, summarize, type Summary } from "./stats";

/**
 * Consumption analysis (ANL-01..08, CALC-07..09). The input series is never modified; fills return copies.
 */

export interface MonthAggregate {
  month: string;
  kwh: number;
  peakKwh: number;
  offPeakKwh: number;
  costIls: number;
  hours: number;
  missingHours: number;
}

export interface Aggregates {
  totalKwh: number;
  totalCostIls: number;
  bySeason: Record<(typeof SEASON_IDS)[number], { kwh: number; peakKwh: number; costIls: number }>;
  byMonth: MonthAggregate[];
  /** Average kWh at each local hour of the day (0..23), finite hours only. */
  hourOfDayAverage: number[];
  /** Average daily kWh per weekday (0 = Sunday). */
  weekdayAverage: number[];
}

/** Totals by season, month, hour of day and weekday, priced by the customer's plan (ANL-02). */
export function aggregate(ctx: HourContext, load: HourlySeries, prices: Float64Array): Aggregates {
  const v = load.values;
  const bySeason = {
    winter: { kwh: 0, peakKwh: 0, costIls: 0 },
    transition: { kwh: 0, peakKwh: 0, costIls: 0 },
    summer: { kwh: 0, peakKwh: 0, costIls: 0 },
  };
  const months = new Map<string, MonthAggregate>();
  const hourSum = new Array<number>(24).fill(0);
  const hourCnt = new Array<number>(24).fill(0);
  const dayTotals = new Map<number, { kwh: number; weekday: number }>();
  let totalKwh = 0;
  let totalCost = 0;
  for (let i = 0; i < ctx.grid.length; i++) {
    const key = `${ctx.year[i]}-${String(ctx.month[i]).padStart(2, "0")}`;
    let m = months.get(key);
    if (!m) {
      m = { month: key, kwh: 0, peakKwh: 0, offPeakKwh: 0, costIls: 0, hours: 0, missingHours: 0 };
      months.set(key, m);
    }
    m.hours++;
    const x = v[i]!;
    if (!Number.isFinite(x)) {
      m.missingHours++;
      continue;
    }
    const cost = x * prices[i]!;
    const s = bySeason[SEASON_IDS[ctx.season[i]!]!];
    s.kwh += x;
    s.costIls += cost;
    if (ctx.peak[i]) {
      s.peakKwh += x;
      m.peakKwh += x;
    } else m.offPeakKwh += x;
    m.kwh += x;
    m.costIls += cost;
    totalKwh += x;
    totalCost += cost;
    hourSum[ctx.hour[i]!]! += x;
    hourCnt[ctx.hour[i]!]! += 1;
    const d = dayTotals.get(ctx.day[i]!) ?? { kwh: 0, weekday: ctx.weekday[i]! };
    d.kwh += x;
    dayTotals.set(ctx.day[i]!, d);
  }
  const wdSum = new Array<number>(7).fill(0);
  const wdCnt = new Array<number>(7).fill(0);
  for (const d of dayTotals.values()) {
    wdSum[d.weekday]! += d.kwh;
    wdCnt[d.weekday]! += 1;
  }
  return {
    totalKwh,
    totalCostIls: totalCost,
    bySeason,
    byMonth: [...months.values()],
    hourOfDayAverage: hourSum.map((s, h) => (hourCnt[h]! ? s / hourCnt[h]! : 0)),
    weekdayAverage: wdSum.map((s, d) => (wdCnt[d]! ? s / wdCnt[d]! : 0)),
  };
}

export interface PeakDayStats {
  season: "winter" | "summer" | "combined";
  consumption: Summary;
  cost: Summary;
}

/** Statistics of peak-hour consumption and cost per peak day (ANL-08): median, trimmed mean, top/bottom 15%. */
export function peakDayStatistics(
  ctx: HourContext,
  load: HourlySeries,
  prices: Float64Array,
  fraction = 0.15,
): PeakDayStats[] {
  const perDay = new Map<number, { season: number; kwh: number; cost: number; complete: boolean }>();
  for (let i = 0; i < ctx.grid.length; i++) {
    if (!ctx.peak[i]) continue;
    const d = perDay.get(ctx.day[i]!) ?? { season: ctx.season[i]!, kwh: 0, cost: 0, complete: true };
    const x = load.values[i]!;
    if (!Number.isFinite(x)) d.complete = false;
    else {
      d.kwh += x;
      d.cost += x * prices[i]!;
    }
    perDay.set(ctx.day[i]!, d);
  }
  const days = [...perDay.values()].filter((d) => d.complete);
  const pick = (f: (s: number) => boolean) => days.filter((d) => f(d.season));
  const out: PeakDayStats[] = [];
  for (const [season, filter] of [
    ["winter", (s: number) => s === 0],
    ["summer", (s: number) => s === 2],
    ["combined", (s: number) => s === 0 || s === 2],
  ] as const) {
    const sel = pick(filter);
    out.push({
      season,
      consumption: summarize(
        sel.map((d) => d.kwh),
        fraction,
      ),
      cost: summarize(
        sel.map((d) => d.cost),
        fraction,
      ),
    });
  }
  return out;
}

export interface ExceptionDay {
  date: string;
  kind: "calendar" | "statistical";
  kwh: number | null;
  score?: number;
  direction?: "high" | "low";
  reason: string;
}

/**
 * Exception days (CALC-09, ANL-05): every special calendar day (distinction 1), plus regular working days
 * whose total deviates from the typical working day (|M| > threshold). Nothing is deleted or changed.
 */
export function exceptionDays(
  ctx: HourContext,
  load: HourlySeries,
  options: {
    threshold?: number;
    enabledSpecialDays?: ReadonlySet<SpecialDayKey>;
    extraDays?: ReadonlySet<number>;
  } = {},
): ExceptionDay[] {
  const threshold = options.threshold ?? 3.5;
  const totals = new Map<number, { kwh: number; complete: boolean }>();
  for (let i = 0; i < ctx.grid.length; i++) {
    const d = totals.get(ctx.day[i]!) ?? { kwh: 0, complete: true };
    const x = load.values[i]!;
    if (Number.isFinite(x)) d.kwh += x;
    else d.complete = false;
    totals.set(ctx.day[i]!, d);
  }
  const out: ExceptionDay[] = [];
  const regular: { day: number; kwh: number }[] = [];
  for (const [day, t] of totals) {
    const special = isSpecialDay(day, options.enabledSpecialDays, options.extraDays);
    if (special) {
      out.push({
        date: isoFromDays(day),
        kind: "calendar",
        kwh: t.complete ? t.kwh : null,
        reason: dayNamesHe(day).join(", ") || "יום מיוחד",
      });
      continue;
    }
    const wd = dayInfo(day).weekday;
    if (wd <= 4 && t.complete) regular.push({ day, kwh: t.kwh });
  }
  const scores = modifiedZScores(regular.map((r) => r.kwh));
  scores.forEach((s, k) => {
    if (Math.abs(s.score) > threshold) {
      out.push({
        date: isoFromDays(regular[k]!.day),
        kind: "statistical",
        kwh: s.value,
        score: s.score,
        direction: s.score > 0 ? "high" : "low",
        reason: s.score > 0 ? "צריכה גבוהה מהרגיל ליום חול" : "צריכה נמוכה מהרגיל ליום חול",
      });
    }
  });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export interface FillResult {
  series: HourlySeries;
  /** Share of each hour that was replaced by an estimate (0..1). */
  filled: Float64Array;
  windowsFilled: number;
  warnings: EngineWarning[];
}

/**
 * Fill Shabbat/holiday windows when the customer ran a generator (ANL-06, CALC-08):
 *   est_h = mean over the 6 preceding regular working days (no special or exception days) of load at the
 *   same local hour × (1 + uplift). Example: 100 → 115 and 200 → 230 with a 15% uplift.
 * Edge hours are blended by their window coverage. Returns a marked copy; the source is unchanged.
 */
export function fillHolyWindows(
  ctx: HourContext,
  load: HourlySeries,
  windows: readonly HolyWindow[],
  options: { uplift: number; onlyWhereBelowShare?: number; exceptionDates?: ReadonlySet<string> },
): FillResult {
  const n = ctx.grid.length;
  const values = Float64Array.from(load.values);
  const filled = new Float64Array(n);
  const warnings: EngineWarning[] = [];
  const cov = windowCoverage(ctx.grid, windows);
  // hour index per (day, local hour) for lookups
  const index = new Map<number, number>();
  for (let i = 0; i < n; i++) index.set(ctx.day[i]! * 24 + ctx.hour[i]!, i);
  const isRegular = (day: number) =>
    dayInfo(day).weekday <= 4 &&
    !isSpecialDay(day) &&
    !isYomTov(day) &&
    !(options.exceptionDates?.has(isoFromDays(day)) ?? false);

  let windowsFilled = 0;
  for (const w of windows) {
    const hours: number[] = [];
    const first = Math.max(0, Math.floor(w.startMs / MS_PER_HOUR) - ctx.grid.startHour);
    const last = Math.min(n, Math.ceil(w.endMs / MS_PER_HOUR) - ctx.grid.startHour);
    for (let i = first; i < last; i++) if (cov[i]! > 0) hours.push(i);
    if (hours.length === 0) continue;
    const firstDay = ctx.day[hours[0]!]!;
    const baseDays: number[] = [];
    for (let d = firstDay - 1; d > firstDay - 30 && baseDays.length < 6; d--)
      if (isRegular(d)) baseDays.push(d);
    if (baseDays.length < 6) {
      warnings.push({
        code: "FILL_BASE_SHORT",
        message: `Only ${baseDays.length} regular working days before ${isoFromDays(firstDay)}; window not filled.`,
        severity: "warning",
      });
      continue;
    }
    const estimate = (hour: number): number | null => {
      let s = 0;
      let c = 0;
      for (const d of baseDays) {
        const i = index.get(d * 24 + hour);
        if (i === undefined) return null;
        const x = load.values[i]!;
        if (!Number.isFinite(x)) return null;
        s += x;
        c++;
      }
      return c ? (s / c) * (1 + options.uplift) : null;
    };
    let measured = 0;
    let expected = 0;
    const est = hours.map((i) => estimate(ctx.hour[i]!));
    if (est.some((e) => e === null)) continue;
    hours.forEach((i, k) => {
      const c = Math.min(1, cov[i]!);
      expected += est[k]! * c;
      measured += (Number.isFinite(load.values[i]!) ? load.values[i]! : 0) * c;
    });
    if (
      options.onlyWhereBelowShare !== undefined &&
      expected > 0 &&
      measured / expected >= options.onlyWhereBelowShare
    )
      continue;
    hours.forEach((i, k) => {
      const c = Math.min(1, cov[i]!);
      const m = Number.isFinite(load.values[i]!) ? load.values[i]! : 0;
      values[i] = m * (1 - c) + est[k]! * c;
      filled[i] = c;
    });
    windowsFilled++;
  }
  return { series: { ...load, values }, filled, windowsFilled, warnings };
}

export interface PeriodComparison {
  previous: { from: string; to: string; kwh: number; coverage: number };
  current: { from: string; to: string; kwh: number; coverage: number };
  changeRatio: number | null;
  byMonth: { month: number; previousKwh: number; currentKwh: number }[];
  valid: boolean;
}

/** Year-over-year (ANL-07): the last 12 complete months vs. the 12 before them, each with coverage ≥ threshold. */
export function compareYears(
  ctx: HourContext,
  load: HourlySeries,
  coverageThreshold = 0.95,
): PeriodComparison | null {
  // months present in the data, in order
  const monthKeys: { y: number; m: number }[] = [];
  const stats = new Map<string, { kwh: number; hours: number; ok: number }>();
  for (let i = 0; i < ctx.grid.length; i++) {
    const key = `${ctx.year[i]}-${ctx.month[i]}`;
    let s = stats.get(key);
    if (!s) {
      s = { kwh: 0, hours: 0, ok: 0 };
      stats.set(key, s);
      monthKeys.push({ y: ctx.year[i]!, m: ctx.month[i]! });
    }
    s.hours++;
    const x = load.values[i]!;
    if (Number.isFinite(x)) {
      s.kwh += x;
      s.ok++;
    }
  }
  // drop a partial last month (the period must end at a month boundary)
  const last = monthKeys[monthKeys.length - 1];
  if (last) {
    const s = stats.get(`${last.y}-${last.m}`)!;
    const daysInMonth = daysInGregorianMonth(last.y, last.m);
    if (s.hours < daysInMonth * 24 - 1) monthKeys.pop();
  }
  if (monthKeys.length < 24) return null;
  const cur = monthKeys.slice(-12);
  const prev = monthKeys.slice(-24, -12);
  const sum = (keys: { y: number; m: number }[]) =>
    keys.reduce(
      (a, k) => {
        const s = stats.get(`${k.y}-${k.m}`)!;
        return { kwh: a.kwh + s.kwh, hours: a.hours + s.hours, ok: a.ok + s.ok };
      },
      { kwh: 0, hours: 0, ok: 0 },
    );
  const p = sum(prev);
  const c = sum(cur);
  const fmt = (k: { y: number; m: number }) => `${k.y}-${String(k.m).padStart(2, "0")}`;
  const pc = p.ok / p.hours;
  const cc = c.ok / c.hours;
  return {
    previous: { from: fmt(prev[0]!), to: fmt(prev[11]!), kwh: p.kwh, coverage: pc },
    current: { from: fmt(cur[0]!), to: fmt(cur[11]!), kwh: c.kwh, coverage: cc },
    changeRatio: p.kwh > 0 ? c.kwh / p.kwh - 1 : null,
    byMonth: cur.map((k, i) => ({
      month: k.m,
      previousKwh: stats.get(`${prev[i]!.y}-${prev[i]!.m}`)!.kwh,
      currentKwh: stats.get(`${k.y}-${k.m}`)!.kwh,
    })),
    valid: pc >= coverageThreshold && cc >= coverageThreshold,
  };
}
