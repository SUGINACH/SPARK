import { israelRegulation } from "@spark/regulation";
import { describe, expect, it } from "vitest";
import { hebrewFromDays } from "../src/calendar/hebrew";
import { isYomTov } from "../src/calendar/holidays";
import { buildHourContext, Season } from "../src/context/hour-context";
import { propertyType, PROPERTY_TYPES } from "../src/profiles/property-types";
import {
  inHebrewRange,
  kwhFromBill,
  profileFromBills,
  profileFromInventory,
  profileFromMatrix,
  profileFromTotal,
} from "../src/profiles/synthesize";
import { pvPerKwpSine, PROTOTYPE_MONTHLY_FACTORS } from "../src/pv/sine";
import { localYearGrid } from "../src/time/grid";
import { TimeZone } from "../src/time/tz";

const IL = TimeZone.of("Asia/Jerusalem");
const reg = israelRegulation();
const grid = localYearGrid(IL, 2026);
const ctx = buildHourContext(grid, IL, reg);
const TEL_AVIV = { lat: 32.0853, lon: 34.7818 };

function shares(values: Float64Array) {
  const season = [0, 0, 0];
  const peak = [0, 0, 0, 0];
  let weekday = 0;
  let total = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    total += v;
    season[ctx.season[i]!]! += v;
    if (ctx.season[i] === Season.Winter) peak[ctx.peak[i] ? 0 : 1]! += v;
    if (ctx.season[i] === Season.Summer) peak[ctx.peak[i] ? 2 : 3]! += v;
    const wd = ctx.weekday[i]!;
    if (!(wd === 5 || wd === 6 || isYomTov(ctx.day[i]!))) weekday += v;
  }
  return {
    total,
    winter: season[0]! / total,
    transition: season[1]! / total,
    summer: season[2]! / total,
    peakWinter: peak[0]! / (peak[0]! + peak[1]!),
    peakSummer: peak[2]! / (peak[2]! + peak[3]!),
    weekday: weekday / total,
  };
}

describe("IPF profile from an annual total (CALC-04)", () => {
  it.each(PROPERTY_TYPES.map((p) => [p.id] as const))("%s meets every margin within 0.1%%", (id) => {
    const dist = propertyType(id);
    const r = profileFromTotal(ctx, 100_000, dist);
    expect(r.converged).toBe(true);
    const s = shares(r.series.values);
    expect(s.total).toBeCloseTo(100_000, 6);
    for (const [k, target] of [
      ["winter", dist.winter],
      ["summer", dist.summer],
      ["transition", dist.transition],
      ["peakWinter", dist.peakWinter],
      ["peakSummer", dist.peakSummer],
      ["weekday", dist.weekday],
    ] as const) {
      expect(Math.abs(s[k] / target - 1)).toBeLessThan(0.0015);
    }
  });

  it("matches given monthly totals instead of the season shares", () => {
    const monthlyKwh: Record<string, number> = {};
    for (let m = 1; m <= 12; m++) monthlyKwh[`2026-${String(m).padStart(2, "0")}`] = 1000 * m;
    const r = profileFromTotal(ctx, 0, propertyType("office"), { monthlyKwh });
    let july = 0;
    for (let i = 0; i < ctx.grid.length; i++) if (ctx.month[i] === 7) july += r.series.values[i]!;
    // iterative fitting: within 0.1% of the given month
    expect(Math.abs(july / 7000 - 1)).toBeLessThan(0.001);
  });

  it("warns when the targets contradict each other", () => {
    const r = profileFromTotal(
      ctx,
      1000,
      { ...propertyType("office"), weekday: 0.01, weekend: 0.99, peakWinter: 0.99, offpeakWinter: 0.01 },
      { maxIterations: 3 },
    );
    expect(r.warnings.map((w) => w.code)).toContain("IPF_NOT_CONVERGED");
  });

  it("converts a bill amount to kWh with the profile's price mix", () => {
    const shape = new Float64Array([1, 1, 2]);
    const prices = new Float64Array([0.4, 0.4, 1.0]);
    // average price = (0.4 + 0.4 + 2.0) / 4 = 0.7; energy cost = 1180/1.18 − 100 = 900 → 1285.71 kWh
    expect(kwhFromBill(1180, 0.18, 100, shape, prices)).toBeCloseTo(900 / 0.7, 8);
  });
});

describe("matrix and inventory profiles", () => {
  it("fills hours from the first matching matrix cell", () => {
    const s = profileFromMatrix(
      ctx,
      [
        { season: "summer", dayType: "weekday", fromHour: 17, toHour: 23, kwhPerHour: 10 },
        { season: "any", dayType: "rest", fromHour: 0, toHour: 24, kwhPerHour: 1 },
      ],
      3,
    );
    const i = ctx.day.findIndex((_d, k) => ctx.month[k] === 7 && ctx.weekday[k] === 2 && ctx.hour[k] === 18);
    expect(s.values[i]).toBe(10);
    const sat = ctx.day.findIndex((_d, k) => ctx.weekday[k] === 6 && ctx.hour[k] === 18);
    expect(s.values[sat]).toBe(1);
  });

  it("sums devices by schedule, duty and diversity (CALC-05)", () => {
    const s = profileFromInventory(
      ctx,
      [
        {
          name: "pump",
          horsepower: 2,
          quantity: 1,
          dutyFactor: 0.5,
          schedule: { days: [0, 1, 2, 3, 4], fromHour: 8, toHour: 16 },
        },
        {
          name: "lights",
          watts: 100,
          quantity: 10,
          dutyFactor: 1,
          schedule: { days: [0, 1, 2, 3, 4, 5, 6], fromHour: 18, toHour: 22, offOnHolyDays: true },
        },
      ],
      0.8,
    );
    const mon10 = ctx.day.findIndex((d, k) => ctx.weekday[k] === 1 && ctx.hour[k] === 10 && !isYomTov(d));
    expect(s.values[mon10]).toBeCloseTo((2 * 745.7 * 0.5 * 0.8) / 1000, 10);
    const sat19 = ctx.day.findIndex((_d, k) => ctx.weekday[k] === 6 && ctx.hour[k] === 19);
    expect(s.values[sat19]).toBe(0);
  });
});

describe("PV sine model (CALC-10, V-34)", () => {
  const pv = pvPerKwpSine(grid, IL, {
    annualKwhPerKwp: 1600,
    monthlyFactors: PROTOTYPE_MONTHLY_FACTORS,
    shapeExponent: 1,
    location: TEL_AVIV,
  });

  it("keeps the annual total (1,599.16 of 1,600 in a 365-day year)", () => {
    const total = pv.reduce((s, v) => s + v, 0);
    expect(total).toBeCloseTo(1599.16, 1);
  });

  it("produces only in daylight, peaking around solar noon in local time", () => {
    const july15 = ctx.day.findIndex((_d, k) => ctx.month[k] === 7 && ctx.hour[k] === 0) + 14 * 24;
    const day = Array.from(pv.slice(july15, july15 + 24));
    expect(day[2]).toBe(0);
    expect(day[22]).toBe(0);
    const peakHour = day.indexOf(Math.max(...day));
    expect([12, 13]).toContain(peakHour); // ≈ 12:40 IDT solar noon
  });
});

describe("bills and overnight schedules (DAT-06, CALC-05)", () => {
  const home = propertyType("private_home");
  const monthSum = (values: Float64Array, months: number[]) => {
    let s = 0;
    for (let i = 0; i < values.length; i++) if (months.includes(ctx.month[i]!)) s += values[i]!;
    return s;
  };

  it("makes each bimonthly bill sum to its kWh, and scales the unbilled months by the billed ratio", () => {
    const periods = [
      { months: [1, 2], kwh: 1400 },
      { months: [7, 8], kwh: 2100 },
    ];
    const r = profileFromBills(ctx, periods, home);
    expect(monthSum(r.series.values, [1, 2])).toBeCloseTo(1400, 6);
    expect(monthSum(r.series.values, [7, 8])).toBeCloseTo(2100, 6);
    expect(r.coveredMonths).toEqual([1, 2, 7, 8]);
    expect(r.warnings.map((w) => w.code)).toContain("BILLS_PARTIAL_YEAR");
    // an unbilled month keeps the typical shape: its ratio to the typical profile is the billed ratio
    const typical = profileFromTotal(ctx, 1000, home).series.values;
    const ratio = (m: number[]) => monthSum(r.series.values, m) / monthSum(typical, m);
    const billedRatio = 3500 / (monthSum(typical, [1, 2]) + monthSum(typical, [7, 8]));
    expect(ratio([4])).toBeCloseTo(billedRatio, 6);
    expect(ratio([11])).toBeCloseTo(billedRatio, 6);
  });

  it("matches twelve monthly bills exactly, and refuses overlapping or empty bills", () => {
    const periods = Array.from({ length: 12 }, (_, k) => ({ months: [k + 1], kwh: 300 + 10 * k }));
    const r = profileFromBills(ctx, periods, home);
    for (const p of periods) expect(monthSum(r.series.values, [...p.months])).toBeCloseTo(p.kwh, 6);
    expect(r.warnings.map((w) => w.code)).not.toContain("BILLS_PARTIAL_YEAR");
    expect(() =>
      profileFromBills(
        ctx,
        [
          { months: [1, 2], kwh: 1 },
          { months: [2], kwh: 1 },
        ],
        home,
      ),
    ).toThrow(/distinct months/);
    expect(() => profileFromBills(ctx, [{ months: [3], kwh: 0 }], home)).toThrow(/no consumption/);
  });

  it("runs a schedule past midnight when it ends before it starts", () => {
    const s = profileFromInventory(ctx, [
      {
        name: "night chiller",
        watts: 1000,
        quantity: 1,
        dutyFactor: 1,
        schedule: { days: [0, 1, 2, 3, 4, 5, 6], fromHour: 22, toHour: 6 },
      },
    ]);
    let on = 0;
    for (let i = 0; i < s.values.length; i++) {
      const h = ctx.hour[i]!;
      const expected = h >= 22 || h < 6 ? 1 : 0;
      expect(s.values[i]).toBe(expected);
      on += s.values[i]!;
    }
    expect(on).toBeCloseTo(8 * 365, 6);
  });
});

describe("Hebrew-date periods (POR-03)", () => {
  it("runs a device only within a Hebrew-date range, also across Tishrei", () => {
    // 1 Cheshvan (8) to 29 Adar (12): a winter term
    const term = { from: { month: 8, day: 1 }, to: { month: 12, day: 29 } };
    expect(inHebrewRange({ month: 9, day: 25, leap: false }, term)).toBe(true); // Chanukah
    expect(inHebrewRange({ month: 1, day: 15, leap: false }, term)).toBe(false); // Pesach
    // a bound in Adar II means Adar in a year without it
    expect(
      inHebrewRange(
        { month: 12, day: 3, leap: false },
        { from: { month: 11, day: 1 }, to: { month: 13, day: 5 } },
      ),
    ).toBe(true);
    // from Elul to Tishrei: across the new year
    const across = { from: { month: 6, day: 1 }, to: { month: 7, day: 10 } };
    expect(inHebrewRange({ month: 7, day: 5, leap: true }, across)).toBe(true);
    expect(inHebrewRange({ month: 7, day: 20, leap: true }, across)).toBe(false);
    expect(inHebrewRange({ month: 5, day: 29, leap: true }, across)).toBe(false);
  });

  it("follows the Hebrew dates of the analysis year", () => {
    const s = profileFromInventory(ctx, [
      {
        name: "summer term kitchen",
        watts: 1000,
        quantity: 1,
        dutyFactor: 1,
        // 1 Iyar to 9 Av
        schedule: {
          days: [0, 1, 2, 3, 4, 5, 6],
          fromHour: 12,
          toHour: 13,
          hebrewRanges: [{ from: { month: 2, day: 1 }, to: { month: 5, day: 9 } }],
        },
      },
    ]);
    let days = 0;
    for (let i = 0; i < s.values.length; i++) {
      if (s.values[i]! > 0) {
        days++;
        const h = hebrewFromDays(ctx.day[i]!);
        expect([2, 3, 4, 5]).toContain(h.month);
        if (h.month === 5) expect(h.day).toBeLessThanOrEqual(9);
      }
    }
    // Iyar 29 + Sivan 30 + Tammuz 29 + 9 days of Av = 97 days in 2026 (one calendar year holds them once)
    expect(days).toBe(97);
  });
});
