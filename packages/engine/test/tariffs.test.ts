import { israelRegulation } from "@spark/regulation";
import { describe, expect, it } from "vitest";
import { buildHourContext, DayType, peakDayCounts, Season } from "../src/context/hour-context";
import { holyWindows, hebrewDateAt, windowCoverage, DEFAULT_HOLY_SETTINGS } from "../src/holy/windows";
import { staircaseRate } from "../src/tariffs/fit";
import { retailPrices } from "../src/tariffs/retail";
import { daysFromIso, MS_PER_HOUR } from "../src/time/civil";
import { localYearGrid } from "../src/time/grid";
import { TimeZone } from "../src/time/tz";
import { EngineError } from "../src/errors";

const reg = israelRegulation();
const IL = TimeZone.of("Asia/Jerusalem");
const TEL_AVIV = { lat: 32.0853, lon: 34.7818 };

describe("FIT staircase (doc-04 §9 vectors)", () => {
  const s2026 = reg.fitStaircase("2026-06-01").value;
  it.each([
    [0, 50, 40.517],
    [0, 100, 38.9135],
    [10, 40, 39.0917],
    [0, 250, 36.1874],
    [50, 150, 35.84],
    [0, 630, 31.985],
  ])("P0=%d P1=%d → %f agorot", (p0, p1, expected) => {
    expect(staircaseRate(p0, p1, s2026)).toBeCloseTo(expected, 4);
  });

  it("has no tariff above 630 kW: explained error, not zero", () => {
    expect(() => staircaseRate(0, 631, s2026)).toThrowError(EngineError);
    try {
      staircaseRate(0, 700, s2026);
    } catch (e) {
      expect((e as EngineError).code).toBe("TARIFF_OUT_OF_RANGE");
    }
  });

  it("is not reduced for storage (V-11: the 0.95 factor has no source)", () => {
    expect(staircaseRate(0, 100, s2026)).toBeCloseTo(38.9135, 4);
  });
});

describe("TOU classification (V-14) and day counts (V-25)", () => {
  const grid = localYearGrid(IL, 2026);
  const ctx = buildHourContext(grid, IL, reg);

  // holiday eves are Fridays (tariff book table 5.1-1): erev Pesach, erev the seventh day and erev Shavuot
  // (transition) and erev Yom Kippur (summer) fall on weekdays in 2026 and have no peak
  it("counts peak days in 2026: winter 90, summer 85, transition 104", () => {
    expect(peakDayCounts(ctx)).toEqual({ winter: 90, summer: 85, transition: 104 });
  });

  const at = (iso: string, hour: number) => {
    const d = daysFromIso(iso);
    const i = ctx.day.findIndex((x, k) => x === d && ctx.hour[k] === hour);
    return { season: ctx.season[i], dayType: ctx.dayType[i], peak: ctx.peak[i] };
  };

  it("classifies representative hours", () => {
    expect(at("2026-07-15", 22)).toEqual({ season: Season.Summer, dayType: DayType.Weekday, peak: 1 }); // Wed 22:00
    expect(at("2026-07-17", 18)).toEqual({ season: Season.Summer, dayType: DayType.Friday, peak: 0 });
    expect(at("2026-01-10", 18)).toEqual({ season: Season.Winter, dayType: DayType.RestDay, peak: 1 }); // Shabbat in winter
    expect(at("2026-01-11", 22)).toMatchObject({ peak: 0 }); // 22:00 is off-peak in winter
    expect(at("2026-04-08", 18)).toEqual({ season: Season.Transition, dayType: DayType.RestDay, peak: 0 }); // 7th of Pesach
    expect(at("2026-09-21", 18)).toEqual({ season: Season.Summer, dayType: DayType.RestDay, peak: 0 }); // Yom Kippur
  });

  it("prices hours by the customer's plan", () => {
    const tou = retailPrices(ctx, { kind: "tou", voltage: "LV" }, reg).ilsPerKwh;
    const i = ctx.day.findIndex((x, k) => x === daysFromIso("2026-07-15") && ctx.hour[k] === 20);
    expect(tou[i]).toBeCloseTo(1.4596, 6);
    const flat = retailPrices(ctx, { kind: "flat", segment: "residential", priceAgorot: 54 }, reg).ilsPerKwh;
    expect(flat[i]).toBeCloseTo(0.54, 6);
    const supplier = retailPrices(
      ctx,
      { kind: "supplier", base: "tou", segment: "residential", voltage: "LV", discount: 0.07, windows: [] },
      reg,
    ).ilsPerKwh;
    expect(supplier[i]).toBeCloseTo(1.4596 * 0.93, 6);
  });

  it("fails with an explained error when no flat tariff is loaded for the period", () => {
    expect(() => retailPrices(ctx, { kind: "flat", segment: "residential" }, reg)).toThrowError(
      /No flat tariff/,
    );
  });
});

describe("holy windows (V-24)", () => {
  const from = daysFromIso("2026-01-01");
  const to = daysFromIso("2027-01-01");
  const windows = holyWindows(from, to, TEL_AVIV, DEFAULT_HOLY_SETTINGS);

  it("Shabbat windows last 24.97-25.02 hours in 2026 (−20/+40)", () => {
    const single = windows.filter((w) => w.chain.length === 1 && w.chain.yomTovDays.length === 0);
    const hours = single.map((w) => w.hours);
    expect(Math.min(...hours)).toBeGreaterThanOrEqual(24.96);
    expect(Math.max(...hours)).toBeLessThanOrEqual(25.03);
  });

  it("uses the IANA offset for the window on 16-17.10.2026 (affected by V-20 in the prototype)", () => {
    const w = windows.find((x) => x.chain.firstDay === daysFromIso("2026-10-17"))!;
    const start = IL.toLocal(w.startMs);
    expect([start.day, start.hour]).toEqual([16, 17]); // Friday ~17:46 IDT, not 16:46
  });

  it("changes the Hebrew day at sunset + offsets", () => {
    const fridayNoon = Date.UTC(2026, 9, 16, 9, 0);
    const fridayNight = Date.UTC(2026, 9, 16, 16, 0); // 19:00 IDT
    expect(hebrewDateAt(fridayNoon, IL, TEL_AVIV).day).not.toBe(hebrewDateAt(fridayNight, IL, TEL_AVIV).day);
  });

  it("measures window coverage per hour", () => {
    const grid = localYearGrid(IL, 2026);
    const cov = windowCoverage(grid, windows);
    let total = 0;
    for (const c of cov) total += c;
    const expected = windows.reduce((s, w) => {
      const gs = grid.startHour * MS_PER_HOUR;
      const ge = gs + grid.length * MS_PER_HOUR;
      return s + Math.max(0, Math.min(w.endMs, ge) - Math.max(w.startMs, gs)) / MS_PER_HOUR;
    }, 0);
    expect(total).toBeCloseTo(expected, 6);
  });
});
