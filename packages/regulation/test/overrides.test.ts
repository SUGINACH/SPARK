import { describe, expect, it } from "vitest";
import {
  israelPack,
  israelRegulation,
  israelRegulationWith,
  overridableFamilies,
  RegulationPackError,
} from "../src";

describe("company overrides (B-08, F-11)", () => {
  it("lists the dated families a company may override", () => {
    const families = overridableFamilies(israelPack());
    expect(families).toEqual(
      expect.arrayContaining(["vat", "retail.flatTariff.residential", "tax.individual"]),
    );
    expect(families).not.toContain("sources");
  });

  it("puts a company's value in force for its days, and cuts the pack's entries around it", () => {
    const base = israelRegulation();
    const rate = base.vat("2026-06-01", { nearest: true }).value.rate;
    const view = israelRegulationWith([
      {
        family: "vat",
        validFrom: "2026-07-01",
        validTo: "2026-09-30",
        value: { rate: rate + 0.01 },
        note: "בדיקה: שינוי זמני",
        source: "https://example.test/notice",
      },
    ]);
    expect(view.vat("2026-08-15").value.rate).toBeCloseTo(rate + 0.01, 10);
    expect(view.vat("2026-08-15").provenance.confidence).toBe("tenant");
    expect(view.vat("2026-06-30").value.rate).toBeCloseTo(rate, 10);
    expect(view.vat("2026-10-01", { nearest: true }).value.rate).toBeCloseTo(rate, 10);
    expect(view.pack.version).toMatch(
      new RegExp(`^${base.pack.version.replace(/\./g, "\\.")}\\+t[0-9a-f]{8}$`),
    );
    // the same overrides give the same view; none give the pack itself
    expect(israelRegulationWith([]).pack.version).toBe(base.pack.version);
  });

  it("refuses a family that is not in the pack, and a value of the wrong shape", () => {
    const bad = (family: string, value: unknown) => () =>
      israelRegulationWith([{ family, validFrom: "2027-01-01", validTo: null, value, note: "x" }]);
    expect(bad("vat.rate", { rate: 0.2 })).toThrow(RegulationPackError);
    expect(bad("vat", { rate: 7 })).toThrow(RegulationPackError);
  });
});
