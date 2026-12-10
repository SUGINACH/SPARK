import { describe, expect, it } from "vitest";
import {
  RegulationLookupError,
  RegulationPackError,
  checkPackIntegrity,
  israelPack,
  israelRegulation,
  needsVerification,
  parsePack,
} from "../src/index";

describe("Israel pack", () => {
  it("passes schema and integrity checks", () => {
    const pack = israelPack();
    expect(pack.id).toBe("IL");
    expect(checkPackIntegrity(pack)).toEqual([]);
  });

  it("resolves VAT with provenance", () => {
    const r = israelRegulation().vat("2026-12-10");
    expect(r.value.rate).toBe(0.18);
    expect(r.provenance.family).toBe("vat");
    expect(r.provenance.packId).toBe("IL");
  });

  it("selects the FIT staircase by connection-request date (V-09)", () => {
    const reg = israelRegulation();
    const tier2 = (d: string) => reg.fitStaircase(d).value.tiers[1]!.rate;
    expect(tier2("2025-01-20")).toBe(41);
    expect(tier2("2025-02-01")).toBe(39.36);
    expect(tier2("2025-12-31")).toBe(39.36);
    expect(tier2("2026-01-01")).toBe(37.31);
    expect(tier2("2026-12-31")).toBe(37.31);
  });

  it("refuses to guess for request dates without a loaded regulation (D-05)", () => {
    const reg = israelRegulation();
    expect(() => reg.fitStaircase("2027-01-01")).toThrowError(RegulationLookupError);
    try {
      reg.fitStaircase("2027-03-01");
    } catch (e) {
      expect((e as RegulationLookupError).code).toBe("NO_ENTRY_FOR_DATE");
    }
  });

  it("uses July 2026 TOU prices from 2026-07-01 and the prototype values before", () => {
    const reg = israelRegulation();
    expect(reg.touPrices("LV", "2026-06-30").value.summer.peak).toBe(145.97);
    expect(reg.touPrices("LV", "2026-07-01").value.summer.peak).toBe(145.96);
    expect(reg.touPrices("LV", "2026-07-01").value.transition).toEqual({ peak: 42.02, offPeak: 38.8 });
    expect(needsVerification(reg.touPrices("LV", "2026-03-01").provenance.confidence)).toBe(true);
  });

  it("keeps consultation proposals out unless explicitly allowed", () => {
    const reg = israelRegulation();
    expect(reg.urbanPremium("2026-06-01").value.paymentEndDate).toBe("2042-12-31");
    expect(() => reg.urbanPremium("2027-06-01")).toThrowError(/proposal/);
    const proposed = reg.urbanPremium("2027-06-01", { allowProposed: true });
    expect(proposed.value.paymentEndDate).toBe("2037-12-31");
    expect(proposed.provenance.status).toBe("proposed");
  });

  it("flags unverified tax parameters (D-01)", () => {
    const reg = israelRegulation();
    const ind = reg.individualTax(2026);
    expect(ind.value.flatTrack.cap).toBe(122833);
    expect(needsVerification(ind.provenance.confidence)).toBe(true);
    expect(() => reg.individualTax(2027)).toThrowError(RegulationLookupError);
  });

  it("covers all months and days in the TOU calendar", () => {
    const cal = israelRegulation().touCalendar("2026-12-10").value;
    expect(cal.seasons.find((s) => s.id === "summer")!.peakWindows.weekday).toEqual([[17, 23]]);
    expect(cal.seasons.find((s) => s.id === "winter")!.peakWindows.restDay).toEqual([[17, 22]]);
  });
});

describe("pack validation", () => {
  it("reports overlapping entries and unknown sources", () => {
    const raw = structuredClone(israelPack()) as unknown as {
      vat: { validFrom: string; validTo: string | null; sources: string[] }[];
    };
    raw.vat.push({ ...raw.vat[0]!, validFrom: "2026-01-01", sources: ["NOPE"] });
    expect(() => parsePack(raw)).toThrowError(RegulationPackError);
    try {
      parsePack(raw);
    } catch (e) {
      const problems = (e as RegulationPackError).problems.join("\n");
      expect(problems).toMatch(/overlap/);
      expect(problems).toMatch(/unknown source 'NOPE'/);
    }
  });

  it("reports non-contiguous FIT tiers", () => {
    const raw = structuredClone(israelPack());
    raw.generation.fitStaircase[2]!.value.tiers[1]!.fromKw = 16;
    expect(checkPackIntegrity(raw)).toContain(
      "generation.fitStaircase@2026-01-01: tiers are not contiguous at 16",
    );
  });
});

describe("nearest-entry assumption", () => {
  it("is explicit and marked", () => {
    const reg = israelRegulation();
    expect(() => reg.touCalendar("2024-06-01")).toThrowError(RegulationLookupError);
    const r = reg.touCalendar("2024-06-01", { nearest: true });
    expect(r.provenance.assumedForDate).toBe("2024-06-01");
    expect(r.provenance.validFrom).toBe("2025-01-01");
    expect(reg.touPrices("LV", "2025-03-01", { nearest: true }).value.summer.peak).toBe(145.97);
  });
});
