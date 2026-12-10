import { describe, expect, it } from "vitest";
import { meterBaseYear } from "../src/profiles/base-year";
import { daysFromCivil, isoFromDays } from "../src/time/civil";
import { localRangeGrid } from "../src/time/grid";
import { TimeZone } from "../src/time/tz";

const IL = TimeZone.of("Asia/Jerusalem");

function meter(fromIso: string, days: number, gapEvery = 0) {
  const [y, m, d] = fromIso.split("-").map(Number) as [number, number, number];
  const from = daysFromCivil(y, m, d);
  const grid = localRangeGrid(IL, from, from + days);
  const values = new Float64Array(grid.length).fill(1);
  if (gapEvery > 0) for (let i = 0; i < values.length; i += gapEvery) values[i] = Number.NaN;
  return { startHour: grid.startHour, length: grid.length, values };
}

describe("meter base year", () => {
  it("takes the latest 365 local days that end with the last reading", () => {
    const s = meter("2024-10-01", 730); // two years, through 2026-09-30
    const y = meterBaseYear(s, IL);
    expect(isoFromDays(y.fromDay)).toBe("2025-10-01");
    expect(isoFromDays(y.toDay)).toBe("2026-10-01");
    // 365 days with one DST start and one DST end inside: 365 × 24 hours
    expect(y.grid.length).toBe(365 * 24);
    expect(y.coverage).toBe(1);
  });

  it("ignores trailing hours without readings and reports the coverage of the window", () => {
    const s = meter("2025-01-01", 400, 10);
    for (let i = s.length - 48; i < s.length; i++) s.values[i] = Number.NaN; // the last two days are empty
    const y = meterBaseYear(s, IL);
    expect(isoFromDays(y.toDay - 1)).toBe(isoFromDays(daysFromCivil(2025, 1, 1) + 400 - 3));
    expect(y.coverage).toBeGreaterThan(0.89);
    expect(y.coverage).toBeLessThan(0.91);
  });

  it("covers less than a year when the file is short, leaving the rest missing", () => {
    const y = meterBaseYear(meter("2026-03-01", 100), IL);
    expect(y.coverage).toBeCloseTo(100 / 365, 2);
  });

  it("fails loudly on a file without readings", () => {
    const s = meter("2026-01-01", 10);
    s.values.fill(Number.NaN);
    expect(() => meterBaseYear(s, IL)).toThrowError(/no readings/);
  });
});
