import { hebrewFromDays, isHebrewLeapYear } from "../calendar/hebrew";
import { isYomTov } from "../calendar/holidays";
import type { HourContext } from "../context/hour-context";
import { Season } from "../context/hour-context";
import type { EngineWarning } from "../errors";
import { EngineError } from "../errors";
import { sunTimesForDay } from "../sun/noaa";
import { MS_PER_HOUR } from "../time/civil";
import type { HourlySeries } from "../time/grid";
import type { PropertyTypeDistribution } from "./property-types";

/**
 * Hourly profiles from partial information (CALC-04, CALC-05, DAT-07). Results are estimates.
 */

export interface IpfOptions {
  /** Known monthly totals (kWh) by local "YYYY-MM"; replace the season margin when given. */
  monthlyKwh?: Record<string, number>;
  /** Match the daylight share (sunHours) as an extra margin. Off by default (the prototype did not use it). */
  useSunHoursMargin?: boolean;
  location?: { lat: number; lon: number };
  maxIterations?: number;
  tolerance?: number;
}

export interface SynthesisResult {
  series: HourlySeries;
  iterations: number;
  converged: boolean;
  maxRelativeError: number;
  warnings: EngineWarning[];
}

interface Margin {
  name: string;
  /** group index per hour (−1 = not constrained by this margin) */
  group: Int32Array;
  /** target share of each group within its parent (parent = everything unless `parentOf` is set) */
  targets: number[];
  /** optional parent group per group (shares are relative to the parent's total) */
  parentGroup?: Int32Array;
}

function isWeekend(ctx: HourContext, i: number): boolean {
  const wd = ctx.weekday[i]!;
  return wd === 5 || wd === 6 || isYomTov(ctx.day[i]!);
}

/**
 * Iterative proportional fitting of hourly weights to the property type's margins (CALC-04):
 * season (or months), peak share within winter and summer, weekday/weekend, optional daylight share.
 * Stops when the largest relative margin error is below the tolerance (0.1%) or after 50 rounds (warning).
 */
export function profileFromTotal(
  ctx: HourContext,
  annualKwh: number,
  dist: PropertyTypeDistribution,
  options: IpfOptions = {},
): SynthesisResult {
  const n = ctx.grid.length;
  const maxIterations = options.maxIterations ?? 50;
  const tolerance = options.tolerance ?? 0.001;
  const warnings: EngineWarning[] = [];

  const seasonShare = [dist.winter, dist.transition, dist.summer];
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = ctx.season[i]!;
    const peak = ctx.peak[i] === 1;
    let peakShare: number;
    if (s === Season.Winter) peakShare = peak ? dist.peakWinter : dist.offpeakWinter;
    else if (s === Season.Summer) peakShare = peak ? dist.peakSummer : dist.offpeakSummer;
    else
      peakShare = peak
        ? (dist.peakWinter + dist.peakSummer) / 2
        : (dist.offpeakWinter + dist.offpeakSummer) / 2;
    w[i] = seasonShare[s]! * peakShare * (isWeekend(ctx, i) ? dist.weekend : dist.weekday);
  }

  const margins: Margin[] = [];
  if (options.monthlyKwh && Object.keys(options.monthlyKwh).length > 0) {
    const keys = Object.keys(options.monthlyKwh).sort();
    const total = keys.reduce((s, k) => s + options.monthlyKwh![k]!, 0);
    const group = new Int32Array(n).fill(-1);
    const covered = new Set<string>();
    for (let i = 0; i < n; i++) {
      const key = `${ctx.year[i]}-${String(ctx.month[i]).padStart(2, "0")}`;
      const g = keys.indexOf(key);
      if (g >= 0) {
        group[i] = g;
        covered.add(key);
      }
    }
    if (covered.size !== keys.length) {
      throw new EngineError("INVALID_INPUT", "Monthly totals refer to months outside the profile period.");
    }
    // months not given keep their seeded weights relative to each other; given months get their totals
    margins.push({ name: "month", group, targets: keys.map((k) => options.monthlyKwh![k]! / total) });
  } else {
    const group = new Int32Array(n);
    for (let i = 0; i < n; i++) group[i] = ctx.season[i]!;
    margins.push({ name: "season", group, targets: seasonShare });
  }
  {
    // peak share within winter (groups 0,1) and summer (groups 2,3)
    const group = new Int32Array(n).fill(-1);
    const parent = new Int32Array(4);
    for (let i = 0; i < n; i++) {
      const s = ctx.season[i]!;
      if (s === Season.Winter) group[i] = ctx.peak[i] ? 0 : 1;
      else if (s === Season.Summer) group[i] = ctx.peak[i] ? 2 : 3;
    }
    parent[0] = 0;
    parent[1] = 0;
    parent[2] = 1;
    parent[3] = 1;
    margins.push({
      name: "peakWithinSeason",
      group,
      targets: [dist.peakWinter, dist.offpeakWinter, dist.peakSummer, dist.offpeakSummer],
      parentGroup: parent,
    });
  }
  {
    const group = new Int32Array(n);
    for (let i = 0; i < n; i++) group[i] = isWeekend(ctx, i) ? 1 : 0;
    margins.push({ name: "dayType", group, targets: [dist.weekday, dist.weekend] });
  }
  if (options.useSunHoursMargin) {
    if (!options.location)
      throw new EngineError("INVALID_INPUT", "The daylight margin needs the site location.");
    const group = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const t = (ctx.grid.startHour + i) * MS_PER_HOUR + MS_PER_HOUR / 2;
      const sun = sunTimesForDay(ctx.day[i]!, options.location.lat, options.location.lon);
      group[i] =
        sun.sunriseMs !== null && sun.sunsetMs !== null && t >= sun.sunriseMs && t < sun.sunsetMs ? 1 : 0;
    }
    margins.push({ name: "daylight", group, targets: [1 - dist.sunHours, dist.sunHours] });
  }

  const evaluate = (m: Margin) => {
    const sums = new Float64Array(m.targets.length);
    for (let i = 0; i < n; i++) {
      const g = m.group[i]!;
      if (g >= 0) sums[g]! += w[i]!;
    }
    let parentTotals: Float64Array;
    if (m.parentGroup) {
      parentTotals = new Float64Array(Math.max(...m.parentGroup) + 1);
      for (let g = 0; g < sums.length; g++) parentTotals[m.parentGroup[g]!]! += sums[g]!;
    } else {
      let t = 0;
      for (const s of sums) t += s;
      parentTotals = new Float64Array([t]);
    }
    const factors = m.targets.map((target, g) => {
      const parentTotal = parentTotals[m.parentGroup ? m.parentGroup[g]! : 0]!;
      const share = parentTotal > 0 ? sums[g]! / parentTotal : 0;
      return share > 0 ? target / share : 1;
    });
    return factors;
  };

  let iterations = 0;
  let maxRelativeError = Number.POSITIVE_INFINITY;
  for (; iterations < maxIterations; iterations++) {
    for (const m of margins) {
      const f = evaluate(m);
      for (let i = 0; i < n; i++) {
        const g = m.group[i]!;
        if (g >= 0) w[i]! *= f[g]!;
      }
    }
    maxRelativeError = 0;
    for (const m of margins)
      for (const f of evaluate(m)) maxRelativeError = Math.max(maxRelativeError, Math.abs(f - 1));
    if (maxRelativeError < tolerance) {
      iterations++;
      break;
    }
  }
  const converged = maxRelativeError < tolerance;
  if (!converged) {
    warnings.push({
      code: "IPF_NOT_CONVERGED",
      message: `The profile matches its targets only to ${(maxRelativeError * 100).toFixed(2)}% after ${iterations} rounds; the targets may contradict each other.`,
      severity: "warning",
    });
  }

  let total = 0;
  for (const x of w) total += x;
  const values = new Float64Array(n);
  if (options.monthlyKwh && Object.keys(options.monthlyKwh).length > 0) {
    const given = Object.values(options.monthlyKwh).reduce((s, v) => s + v, 0);
    const m = margins[0]!;
    let inGiven = 0;
    for (let i = 0; i < n; i++) if (m.group[i]! >= 0) inGiven += w[i]!;
    const scale = given / inGiven;
    for (let i = 0; i < n; i++) values[i] = w[i]! * scale;
  } else {
    for (let i = 0; i < n; i++) values[i] = (annualKwh * w[i]!) / total;
  }
  return {
    series: { startHour: ctx.grid.startHour, length: n, values },
    iterations,
    converged,
    maxRelativeError,
    warnings,
  };
}

/** kWh from a bill amount (incl. VAT), given the profile shape and the hourly prices (ILS/kWh excl. VAT). */
export function kwhFromBill(
  amountIlsInclVat: number,
  vatRate: number,
  fixedChargesIlsExclVat: number,
  shape: Float64Array,
  pricesIls: Float64Array,
): number {
  let wsum = 0;
  let wp = 0;
  for (let i = 0; i < shape.length; i++) {
    wsum += shape[i]!;
    wp += shape[i]! * pricesIls[i]!;
  }
  if (wsum <= 0 || wp <= 0) throw new EngineError("INVALID_INPUT", "Empty profile or prices.");
  const energyCost = amountIlsInclVat / (1 + vatRate) - fixedChargesIlsExclVat;
  if (energyCost <= 0)
    throw new EngineError("INVALID_INPUT", "The bill amount does not cover the fixed charges.");
  return energyCost / (wp / wsum);
}

export interface MatrixCell {
  season: "winter" | "transition" | "summer" | "any";
  dayType: "weekday" | "friday" | "rest" | "any";
  fromHour: number;
  toHour: number;
  kwhPerHour: number;
}

/**
 * Manual matrix (DAT-07): kWh per hour for season × day type × hour band. The first matching cell wins;
 * other hours get `defaultKwhPerHour`.
 */
export function profileFromMatrix(
  ctx: HourContext,
  cells: readonly MatrixCell[],
  defaultKwhPerHour: number,
): HourlySeries {
  const seasons = ["winter", "transition", "summer"] as const;
  const dayTypes = ["weekday", "friday", "rest"] as const;
  const values = new Float64Array(ctx.grid.length);
  for (let i = 0; i < ctx.grid.length; i++) {
    const s = seasons[ctx.season[i]!]!;
    const dt = dayTypes[ctx.dayType[i]!]!;
    const h = ctx.hour[i]!;
    const cell = cells.find(
      (c) =>
        (c.season === "any" || c.season === s) &&
        (c.dayType === "any" || c.dayType === dt) &&
        h >= c.fromHour &&
        h < c.toHour,
    );
    values[i] = cell ? cell.kwhPerHour : defaultKwhPerHour;
  }
  return { startHour: ctx.grid.startHour, length: ctx.grid.length, values };
}

export interface Device {
  name: string;
  watts?: number;
  horsepower?: number;
  quantity: number;
  /** Share of the active time the device actually draws power (0..1). */
  dutyFactor: number;
  schedule: {
    /** Weekdays the device runs on: 0 = Sunday … 6 = Saturday. */
    days: number[];
    /** Local hours [fromHour, toHour). When fromHour > toHour the range runs past midnight (22 → 6). */
    fromHour: number;
    toHour: number;
    months?: number[];
    /**
     * Hebrew-date ranges, inclusive, when it runs (POR-03): a yeshiva term, a seasonal kitchen. Months as
     * HebrewMonth (Nisan = 1, Tishrei = 7, Adar = 12, Adar II = 13); a range may run past Tishrei.
     */
    hebrewRanges?: { from: { month: number; day: number }; to: { month: number; day: number } }[];
    /** Not active on Shabbat and Yom Tov. */
    offOnHolyDays?: boolean;
  };
}

/** Month order in a Hebrew year, from Tishrei: the position of a date within its year. */
const FROM_TISHREI = [7, 8, 9, 10, 11, 12, 13, 1, 2, 3, 4, 5, 6];
const hebrewOrdinal = (month: number, day: number) => FROM_TISHREI.indexOf(month) * 100 + day;

/** Whether a Hebrew date falls in a range; in a year without Adar II, a bound in Adar II means Adar. */
export function inHebrewRange(
  date: { month: number; day: number; leap: boolean },
  range: { from: { month: number; day: number }; to: { month: number; day: number } },
): boolean {
  const fix = (m: number) => (m === 13 && !date.leap ? 12 : m);
  const at = hebrewOrdinal(date.month, date.day);
  const from = hebrewOrdinal(fix(range.from.month), range.from.day);
  const to = hebrewOrdinal(fix(range.to.month), range.to.day);
  return from <= to ? at >= from && at <= to : at >= from || at <= to;
}

const HP_TO_W = 745.7;

/** Consumer inventory (CALC-05): load_h = Σ P × quantity × duty × active(h) × diversity / 1000. */
export function profileFromInventory(
  ctx: HourContext,
  devices: readonly Device[],
  diversity = 1,
): HourlySeries {
  const values = new Float64Array(ctx.grid.length);
  // the Hebrew date of each local day, worked out once per day
  const hebrew = new Map<number, { month: number; day: number; leap: boolean }>();
  const hebrewOf = (dayNumber: number) => {
    let h = hebrew.get(dayNumber);
    if (!h) {
      const d = hebrewFromDays(dayNumber);
      h = { month: d.month, day: d.day, leap: isHebrewLeapYear(d.year) };
      hebrew.set(dayNumber, h);
    }
    return h;
  };
  for (const d of devices) {
    const watts = d.watts ?? (d.horsepower !== undefined ? d.horsepower * HP_TO_W : Number.NaN);
    if (!Number.isFinite(watts))
      throw new EngineError("INVALID_INPUT", `Device '${d.name}' has no power rating.`);
    const kw = (watts * d.quantity * d.dutyFactor * diversity) / 1000;
    for (let i = 0; i < ctx.grid.length; i++) {
      const h = ctx.hour[i]!;
      const s = d.schedule;
      if (!s.days.includes(ctx.weekday[i]!)) continue;
      const on = s.fromHour < s.toHour ? h >= s.fromHour && h < s.toHour : h >= s.fromHour || h < s.toHour;
      if (!on) continue;
      if (s.months && !s.months.includes(ctx.month[i]!)) continue;
      if (s.hebrewRanges?.length) {
        const h = hebrewOf(ctx.day[i]!);
        if (!s.hebrewRanges.some((r) => inHebrewRange(h, r))) continue;
      }
      if (s.offOnHolyDays && (ctx.weekday[i] === 6 || isYomTov(ctx.day[i]!))) continue;
      values[i]! += kw;
    }
  }
  return { startHour: ctx.grid.startHour, length: ctx.grid.length, values };
}

/** Consumption of one billing period: the months it covers (1–12) and its kWh. */
export interface BillPeriod {
  months: readonly number[];
  kwh: number;
}

/**
 * Bills (DAT-06): the typical profile of the property type, scaled so that each billing period (a month, or
 * two months on a bimonthly bill) sums to its kWh. Months that no bill covers keep the typical shape, scaled by
 * the ratio of the billed kWh to the typical kWh of the billed months.
 */
export function profileFromBills(
  ctx: HourContext,
  periods: readonly BillPeriod[],
  dist: PropertyTypeDistribution,
  options: IpfOptions = {},
): SynthesisResult & { coveredMonths: number[] } {
  const seen = new Set<number>();
  for (const p of periods) {
    if (!(p.kwh >= 0) || !Number.isFinite(p.kwh) || p.months.length === 0)
      throw new EngineError("INVALID_INPUT", "A billing period needs months and a kWh amount.");
    for (const m of p.months) {
      if (!Number.isInteger(m) || m < 1 || m > 12 || seen.has(m))
        throw new EngineError("INVALID_INPUT", "Billing periods must cover distinct months 1–12.");
      seen.add(m);
    }
  }
  const billed = periods.reduce((a, p) => a + p.kwh, 0);
  if (billed <= 0) throw new EngineError("INVALID_INPUT", "The bills have no consumption.");
  // the typical shape at an annual total extrapolated from the billed months
  const shape = profileFromTotal(ctx, (billed * 12) / seen.size, dist, options);
  const byMonth = new Float64Array(13);
  for (let i = 0; i < ctx.grid.length; i++) byMonth[ctx.month[i]!]! += shape.series.values[i]!;
  const scale = new Float64Array(13);
  let typicalBilled = 0;
  for (const p of periods) {
    const typical = p.months.reduce((a, m) => a + byMonth[m]!, 0);
    if (typical <= 0) throw new EngineError("INVALID_INPUT", "A billing period has no hours in the year.");
    typicalBilled += typical;
    for (const m of p.months) scale[m] = p.kwh / typical;
  }
  const rest = billed / typicalBilled;
  for (let m = 1; m <= 12; m++) if (!seen.has(m)) scale[m] = rest;
  const values = new Float64Array(ctx.grid.length);
  for (let i = 0; i < values.length; i++) values[i] = shape.series.values[i]! * scale[ctx.month[i]!]!;
  const warnings = [...shape.warnings];
  if (seen.size < 12) {
    warnings.push({
      code: "BILLS_PARTIAL_YEAR",
      message: `The bills cover ${seen.size} of 12 months; the other months follow the property type's typical shape.`,
      severity: "info",
    });
  }
  return {
    ...shape,
    series: { startHour: ctx.grid.startHour, length: ctx.grid.length, values },
    warnings,
    coveredMonths: [...seen].sort((a, b) => a - b),
  };
}
