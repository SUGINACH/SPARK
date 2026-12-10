import { israelRegulation } from "@spark/regulation";
import { describe, expect, it } from "vitest";
import {
  aggregate,
  compareYears,
  exceptionDays,
  fillHolyWindows,
  peakDayStatistics,
} from "../src/analysis/analyze";
import { median, modifiedZScores, summarize, tailMean, trimmedMean } from "../src/analysis/stats";
import { backupRequirements } from "../src/backup/holy-backup";
import { buildHourContext } from "../src/context/hour-context";
import { DEFAULT_HOLY_SETTINGS, holyWindows } from "../src/holy/windows";
import { retailPrices } from "../src/tariffs/retail";
import { daysFromCivil, daysFromIso } from "../src/time/civil";
import { localRangeGrid, localYearGrid } from "../src/time/grid";
import { TimeZone } from "../src/time/tz";

const IL = TimeZone.of("Asia/Jerusalem");
const reg = israelRegulation();
const TEL_AVIV = { lat: 32.0853, lon: 34.7818 };

describe("statistics", () => {
  it("computes robust summaries", () => {
    const v = [1, 2, 3, 4, 100];
    expect(median(v)).toBe(3);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(trimmedMean(v, 0.2)).toBe(3);
    expect(tailMean(v, 0.2, "top")).toBe(100);
    expect(tailMean(v, 0.2, "bottom")).toBe(1);
    expect(summarize([]).median).toBeNull();
  });

  it("scores outliers with the modified z-score, also when MAD = 0", () => {
    const s = modifiedZScores([10, 10, 10, 10, 11, 10, 40]);
    expect(s[6]!.score).toBeGreaterThan(3.5);
    expect(Math.abs(s[0]!.score)).toBeLessThan(0.01);
    const flat = modifiedZScores([5, 5, 5, 5, 9]);
    expect(flat[4]!.score).toBeGreaterThan(3.5); // MAD = 0 → mean absolute deviation
  });
});

describe("analysis of a year of hourly data", () => {
  const grid = localYearGrid(IL, 2026);
  const ctx = buildHourContext(grid, IL, reg);
  const prices = retailPrices(ctx, { kind: "tou", voltage: "LV" }, reg).ilsPerKwh;
  const values = new Float64Array(grid.length);
  const spike = daysFromIso("2026-06-10"); // a Wednesday
  for (let i = 0; i < grid.length; i++)
    values[i] = (ctx.day[i] === spike ? 10 : 2) + (ctx.hour[i]! >= 18 && ctx.hour[i]! < 20 ? 3 : 0);
  const load = { ...grid, values };

  it("aggregates and prices by the plan (ANL-02)", () => {
    const a = aggregate(ctx, load, prices);
    const total = values.reduce((s, x) => s + x, 0);
    expect(a.totalKwh).toBeCloseTo(total, 6);
    expect(a.byMonth).toHaveLength(12);
    expect(a.bySeason.winter.kwh + a.bySeason.summer.kwh + a.bySeason.transition.kwh).toBeCloseTo(total, 6);
    expect(a.hourOfDayAverage[18]! - a.hourOfDayAverage[3]!).toBeCloseTo(3, 1);
    let cost = 0;
    for (let i = 0; i < grid.length; i++) cost += values[i]! * prices[i]!;
    expect(a.totalCostIls).toBeCloseTo(cost, 6);
  });

  it("summarises peak days (ANL-08)", () => {
    const s = peakDayStatistics(ctx, load, prices);
    expect(s.map((x) => x.season)).toEqual(["winter", "summer", "combined"]);
    expect(s[0]!.consumption.count).toBe(90);
    expect(s[0]!.consumption.median).toBeCloseTo(2 * 5 + 3 * 2, 6); // 17-22: five hours, two of them +3
  });

  it("flags calendar days and statistical outliers (CALC-09)", () => {
    const ex = exceptionDays(ctx, load);
    const stat = ex.filter((e) => e.kind === "statistical");
    expect(stat.map((e) => e.date)).toEqual(["2026-06-10"]);
    expect(stat[0]!.direction).toBe("high");
    expect(ex.some((e) => e.kind === "calendar" && e.date === "2026-09-21")).toBe(true); // Yom Kippur
  });

  it("backup needs follow the real window length and load (CALC-14)", () => {
    const r = backupRequirements({
      load,
      location: TEL_AVIV,
      settings: DEFAULT_HOLY_SETTINGS,
      depthOfDischarge: 0.95,
      dischargeEfficiency: 0.94,
      margin: 0.1,
      futureFromDay: daysFromIso("2027-01-01"),
      generatorCostPerKwh: 2.5,
    });
    const one = r.requirements.find((x) => x.chainLength === 1)!;
    expect(one.basis).toBe("measured");
    expect(one.energyKwh).toBeGreaterThan(2 * 24.9);
    expect(one.nominalRequiredKwh).toBeCloseTo(((one.energyKwh / 0.94) * 1.1) / 0.95, 6);
    const three = r.requirements.find((x) => x.chainLength === 3);
    expect(three?.futureOccurrences).toBeGreaterThan(0); // 3-day chains occur in 2027-2036
    expect(r.requirements.map((x) => x.chainLength)).toEqual(
      [...r.requirements.map((x) => x.chainLength)].sort((a, b) => a - b),
    );
    // The next one-day chain after 2027-01-01 is Shabbat 2 January 2027 (the holy day, not its eve).
    expect(one.nextOccurrences[0]).toBe("2027-01-02");
    const w = r.windows.find((x) => x.firstDay === daysFromIso("2026-09-21"))!; // Yom Kippur, a Monday
    expect(w.chainLength).toBe(1);
    expect(w.lastDay).toBe(w.firstDay);
  });

  it("claims no requirement when no window is fully covered (CALC-14)", () => {
    const short = { startHour: load.startHour, length: 48, values: load.values.slice(0, 48) };
    const r = backupRequirements({
      load: short,
      location: TEL_AVIV,
      settings: DEFAULT_HOLY_SETTINGS,
      depthOfDischarge: 0.95,
      dischargeEfficiency: 0.94,
      futureFromDay: daysFromIso("2027-01-01"),
    });
    expect(r.windows).toEqual([]);
    expect(r.requirements).toEqual([]);
    expect(r.warnings.map((x) => x.code)).toEqual(["NO_COMPLETE_WINDOW"]);
  });
});

describe("filling generator Shabbatot (ANL-06)", () => {
  it("uses the 6 preceding working days + uplift: 100 → 115, 200 → 230", () => {
    const grid = localRangeGrid(IL, daysFromCivil(2026, 6, 20), daysFromCivil(2026, 7, 20));
    const ctx = buildHourContext(grid, IL, reg);
    const values = new Float64Array(grid.length);
    for (let i = 0; i < grid.length; i++) {
      const sat = ctx.weekday[i] === 6;
      values[i] = sat ? 0 : ctx.hour[i] === 18 ? 100 : ctx.hour[i] === 19 ? 200 : 50;
    }
    const windows = holyWindows(daysFromIso("2026-07-11"), daysFromIso("2026-07-12"), TEL_AVIV);
    const r = fillHolyWindows(ctx, { ...grid, values }, windows, { uplift: 0.15 });
    expect(r.windowsFilled).toBe(1);
    const at = (iso: string, h: number) =>
      ctx.day.findIndex((d, k) => d === daysFromIso(iso) && ctx.hour[k] === h);
    expect(r.series.values[at("2026-07-11", 18)]).toBeCloseTo(115, 9);
    expect(r.series.values[at("2026-07-11", 19)]).toBeCloseTo(230, 9);
    expect(values[at("2026-07-11", 18)]).toBe(0); // the source is untouched
    expect(r.filled[at("2026-07-11", 12)]).toBe(1);
  });
});

describe("year-over-year (ANL-07)", () => {
  it("compares the last 12 months with the 12 before", () => {
    const grid = localRangeGrid(IL, daysFromCivil(2024, 10, 1), daysFromCivil(2026, 10, 1));
    expect(() => buildHourContext(grid, IL, reg)).toThrowError(/touCalendar/); // 2024 is not loaded
    const ctx = buildHourContext(grid, IL, reg, { assumeNearest: true });
    expect(ctx.provenance.some((p) => p.assumedForDate === "2024-10-01")).toBe(true);
    const values = new Float64Array(grid.length);
    for (let i = 0; i < grid.length; i++) values[i] = ctx.year[i]! * 100 + ctx.month[i]! >= 2025_10 ? 1.1 : 1;
    const r = compareYears(ctx, { ...grid, values })!;
    expect(r.current.from).toBe("2025-10");
    expect(r.previous.to).toBe("2025-09");
    expect(r.changeRatio!).toBeCloseTo(0.1, 3);
    expect(r.valid).toBe(true);
  });
});
