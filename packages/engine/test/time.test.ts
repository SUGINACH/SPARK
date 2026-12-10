import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  civilFromDays,
  daysFromCivil,
  daysFromIso,
  isoFromDays,
  parseIsoDate,
  weekdayFromDays,
} from "../src/time/civil";
import { localYearGrid } from "../src/time/grid";
import { TimeZone } from "../src/time/tz";
import { fixture, type DstFixture } from "./fixtures";

const IL = TimeZone.of("Asia/Jerusalem");

describe("civil dates", () => {
  it("round-trips day numbers", () => {
    fc.assert(
      fc.property(fc.integer({ min: -200_000, max: 200_000 }), (days) => {
        const c = civilFromDays(days);
        expect(daysFromCivil(c.year, c.month, c.day)).toBe(days);
      }),
    );
  });

  it("knows the epoch and weekdays", () => {
    expect(daysFromCivil(1970, 1, 1)).toBe(0);
    expect(weekdayFromDays(0)).toBe(4); // Thursday
    expect(weekdayFromDays(daysFromIso("2026-12-10"))).toBe(4);
    expect(weekdayFromDays(daysFromIso("2026-10-15"))).toBe(4);
    expect(isoFromDays(daysFromIso("2028-02-29"))).toBe("2028-02-29");
  });

  it("rejects impossible dates", () => {
    expect(() => parseIsoDate("2026-02-29")).toThrow(RangeError);
    expect(() => parseIsoDate("2026-13-01")).toThrow(RangeError);
    expect(() => parseIsoDate("26-01-01")).toThrow(RangeError);
  });
});

describe("Asia/Jerusalem via IANA (V-20)", () => {
  const dst = fixture<DstFixture>("dst-asia-jerusalem.json");

  it.each(dst.rows)("DST %i matches zoneinfo", (year, startUtc, endUtc) => {
    const tr = IL.transitions(year);
    expect(tr).toHaveLength(2);
    expect(new Date(tr[0]!.atMs).toISOString().replace(".000", "")).toBe(startUtc);
    expect(new Date(tr[1]!.atMs).toISOString().replace(".000", "")).toBe(endUtc);
    expect(tr[0]!.offsetAfter).toBe(180);
    expect(tr[1]!.offsetAfter).toBe(120);
  });

  it("documents the doc-04 vectors: DST 2026 27.3-25.10, 2028 24.3-29.10", () => {
    const local = (ms: number) => IL.toLocal(ms);
    const [s26, e26] = IL.transitions(2026);
    expect([local(s26!.atMs).month, local(s26!.atMs).day]).toEqual([3, 27]);
    expect([local(e26!.atMs).month, local(e26!.atMs).day]).toEqual([10, 25]);
    const [s28, e28] = IL.transitions(2028);
    expect([local(s28!.atMs).month, local(s28!.atMs).day]).toEqual([3, 24]);
    expect([local(e28!.atMs).month, local(e28!.atMs).day]).toEqual([10, 29]);
  });

  it("returns 0, 1 or 2 instants for a local wall-clock time", () => {
    expect(IL.localToUtc(2026, 3, 27, 2, 30)).toEqual([]); // spring-forward gap
    expect(IL.localToUtc(2026, 10, 25, 1, 30)).toHaveLength(2); // fall-back overlap
    const [a, b] = IL.localToUtc(2026, 10, 25, 1, 30);
    expect(b! - a!).toBe(3_600_000);
    expect(IL.localToUtc(2026, 7, 1, 12, 0)).toEqual([Date.UTC(2026, 6, 1, 9, 0)]);
    expect(IL.localToUtc(2026, 1, 1, 12, 0)).toEqual([Date.UTC(2026, 0, 1, 10, 0)]);
  });

  it("builds local-year grids of 8760/8784 hours regardless of DST", () => {
    expect(localYearGrid(IL, 2026).length).toBe(8760);
    expect(localYearGrid(IL, 2028).length).toBe(8784);
    const g = localYearGrid(IL, 2026);
    expect(IL.toLocal(g.startHour * 3_600_000)).toMatchObject({ year: 2026, month: 1, day: 1, hour: 0 });
  });

  it("agrees with Intl on random instants", () => {
    const fmt = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Jerusalem",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    fc.assert(
      fc.property(fc.integer({ min: Date.UTC(2015, 0, 1), max: Date.UTC(2040, 0, 1) }), (ms) => {
        const l = IL.toLocal(ms);
        const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
        expect([l.year, l.month, l.day, l.hour, l.minute]).toEqual([
          Number(p.year),
          Number(p.month),
          Number(p.day),
          Number(p.hour),
          Number(p.minute),
        ]);
      }),
      { numRuns: 300 },
    );
  });
});
