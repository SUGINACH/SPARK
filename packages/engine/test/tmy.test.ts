import { describe, expect, it } from "vitest";
import { parseEpw, pvPerKwpTmy, solarPosition, type PvSystem } from "../src/pv/tmy";
import { localYearGrid } from "../src/time/grid";
import { TimeZone } from "../src/time/tz";

const TEL_AVIV = { lat: 32.08, lon: 34.78 };
const H = 3_600_000;

/** The sun's lowest zenith over a UTC day (minute steps). */
function minZenith(dayIso: string, lat: number, lon: number) {
  const start = Date.parse(`${dayIso}T00:00:00Z`);
  let best = 180;
  for (let m = 0; m < 1440; m++) best = Math.min(best, solarPosition(start + m * 60_000, lat, lon).zenith);
  return best;
}

/**
 * A synthetic typical year in EPW form: a clear-sky-like sun from the same solar position the model uses, with
 * GHI = DNI·cos(zenith) + DHI, so the horizontal plane must give back GHI exactly.
 */
function syntheticEpw(lat: number, lon: number, tz: number, broken?: { k: number }): string {
  const head = [
    `LOCATION,Synthetic,,ISR,Test,000000,${lat},${lon},${tz},30`,
    "DESIGN CONDITIONS,0",
    "TYPICAL/EXTREME PERIODS,0",
    "GROUND TEMPERATURES,0",
    "HOLIDAYS/DAYLIGHT SAVINGS,No,0,0,0",
    "COMMENTS 1,synthetic",
    "COMMENTS 2,synthetic",
    "DATA PERIODS,1,1,Data,Sunday, 1/ 1,12/31",
  ];
  const rows: string[] = [];
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let k = 0;
  for (let m = 0; m < 12; m++)
    for (let d = 1; d <= days[m]!; d++)
      for (let h = 0; h < 24; h++, k++) {
        const utcMid = Date.UTC(2023, m, d, h) - tz * H + H / 2;
        const z = solarPosition(utcMid, lat, lon).zenith;
        const cz = Math.cos((z * Math.PI) / 180);
        const dni = cz > 0 ? 850 * cz ** 0.3 : 0;
        const dhi = cz > 0 ? 90 * cz : 0;
        const ghi = dni * Math.max(0, cz) + dhi;
        const fields = [
          2023,
          m + 1,
          d,
          h + 1,
          60,
          "?9?9",
          20 + 8 * cz,
          10,
          50,
          101000,
          0,
          0,
          300,
          ghi,
          dni,
          dhi,
        ];
        while (fields.length < 35) fields.push(0);
        if (broken && broken.k === k) fields[13] = 9999;
        rows.push(fields.join(","));
      }
  return [...head, ...rows].join("\n");
}

const flat: PvSystem = {
  tiltDeg: 0,
  azimuthDeg: 180,
  albedo: 0,
  noctC: 20,
  tempCoeffPerC: 0,
  systemLosses: 0,
};

describe("typical-year PV (E-09)", () => {
  it("places the sun as expected: noon height by season, east in the morning, south at noon", () => {
    expect(minZenith("2026-06-21", TEL_AVIV.lat, TEL_AVIV.lon)).toBeCloseTo(32.08 - 23.44, 0);
    expect(minZenith("2026-03-20", TEL_AVIV.lat, TEL_AVIV.lon)).toBeCloseTo(32.08, 0);
    expect(minZenith("2026-12-21", TEL_AVIV.lat, TEL_AVIV.lon)).toBeCloseTo(32.08 + 23.44, 0);
    const morning = solarPosition(Date.parse("2026-06-21T04:00:00Z"), TEL_AVIV.lat, TEL_AVIV.lon);
    expect(morning.azimuth).toBeGreaterThan(60);
    expect(morning.azimuth).toBeLessThan(110);
    // local solar noon in Tel Aviv is about 09:40 UTC
    const noon = solarPosition(Date.parse("2026-06-21T09:40:00Z"), TEL_AVIV.lat, TEL_AVIV.lon);
    expect(Math.abs(noon.azimuth - 180)).toBeLessThan(6);
  });

  it("reads an EPW year and gives back GHI on a flat, lossless plane", () => {
    const w = parseEpw(syntheticEpw(TEL_AVIV.lat, TEL_AVIV.lon, 2));
    expect(w).toMatchObject({ lat: 32.08, lon: 34.78, tzHours: 2, place: "Synthetic, ISR, Test" });
    const tz = TimeZone.of("Asia/Jerusalem");
    const grid = localYearGrid(tz, 2026);
    const pv = pvPerKwpTmy(grid, w, flat);
    // 12:00 local standard time on 15 June is 10:00 UTC; its record is hour 13 of that day
    const i = Date.UTC(2026, 5, 15, 10) / H - grid.startHour;
    const k = (151 + 14) * 24 + 12;
    // the sun is placed in the analysis year, the file's from its own: a hair apart
    expect(pv[i]).toBeCloseTo(w.ghi[k]! / 1000, 3);
    let year = 0;
    for (const v of pv) year += v;
    let ghi = 0;
    for (const v of w.ghi) ghi += v / 1000;
    expect(year).toBeCloseTo(ghi, -1);
  });

  it("gives more on a south-facing tilt than flat or north-facing, and less with heat and losses", () => {
    const w = parseEpw(syntheticEpw(TEL_AVIV.lat, TEL_AVIV.lon, 2));
    const grid = localYearGrid(TimeZone.of("Asia/Jerusalem"), 2026);
    const total = (p: PvSystem) => pvPerKwpTmy(grid, w, p).reduce((a, v) => a + v, 0);
    const south = total({ ...flat, tiltDeg: 30 });
    const north = total({ ...flat, tiltDeg: 30, azimuthDeg: 0 });
    expect(south).toBeGreaterThan(total(flat));
    expect(north).toBeLessThan(total(flat));
    const real = total({
      ...flat,
      tiltDeg: 30,
      albedo: 0.2,
      noctC: 45,
      tempCoeffPerC: -0.0035,
      systemLosses: 0.14,
    });
    expect(real).toBeLessThan(south * 0.86);
    expect(real).toBeGreaterThan(south * 0.7);
  });

  it("refuses a file that is not EPW, or has a missing value", () => {
    expect(() => parseEpw("time,P\n1,2")).toThrow(/first line must be LOCATION/);
    expect(() => parseEpw(syntheticEpw(TEL_AVIV.lat, TEL_AVIV.lon, 2, { k: 4000 }))).toThrow(/missing value/);
  });
});
