import { describe, expect, it } from "vitest";
import { sunEventUtc } from "../src/sun/noaa";
import { parseIsoDate } from "../src/time/civil";
import { TimeZone } from "../src/time/tz";
import { fixture, type SunFixture } from "./fixtures";

const IL = TimeZone.of("Asia/Jerusalem");
const ref = fixture<SunFixture>("sun-2026.json");

function localSeconds(ms: number): number {
  const l = IL.toLocal(ms);
  const s = Math.floor((ms % 60_000) / 1000);
  return l.hour * 3600 + l.minute * 60 + s;
}
const hms = (s: string) => {
  const [h, m, sec] = s.split(":").map(Number);
  return h! * 3600 + m! * 60 + sec!;
};

describe("sunrise/sunset vs astral (V-23), with IANA DST", () => {
  for (const [name, loc] of Object.entries(ref.locations)) {
    it(`${name}: every day of 2026 within 60 s`, () => {
      let worst = 0;
      for (const [iso, rise, set] of loc.rows) {
        const { year, month, day } = parseIsoDate(iso);
        const r = sunEventUtc(year, month, day, loc.lat, loc.lon, "sunrise")!;
        const s = sunEventUtc(year, month, day, loc.lat, loc.lon, "sunset")!;
        worst = Math.max(worst, Math.abs(localSeconds(r) - hms(rise)), Math.abs(localSeconds(s) - hms(set)));
      }
      expect(worst).toBeLessThanOrEqual(60);
    });
  }

  it("matches the doc-04 vectors for Tel Aviv (incl. the V-20 date)", () => {
    const ta = ref.locations["tel-aviv"]!;
    const hhmm = (iso: string) => {
      const { year, month, day } = parseIsoDate(iso);
      const l = IL.toLocal(sunEventUtc(year, month, day, ta.lat, ta.lon, "sunset")!);
      return `${l.hour}:${String(l.minute).padStart(2, "0")}`;
    };
    expect(hhmm("2026-10-15")).toBe("18:08"); // the prototype said 17:08
    expect(hhmm("2026-12-21")).toBe("16:40");
    expect(hhmm("2026-06-21")).toBe("19:50");
  });

  it("returns null when the sun does not set", () => {
    expect(sunEventUtc(2026, 6, 21, 80, 0, "sunset")).toBeNull();
  });
});
