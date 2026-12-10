import { describe, expect, it } from "vitest";
import { quickEstimate, type QuickEstimateInput } from "../src/index";

const base: QuickEstimateInput = {
  annualKwh: 12_000,
  roofAreaM2: 80,
  m2PerKwp: 6,
  yieldKwhPerKwp: 1550,
  maxKwp: 630,
  metering: "fullSale",
  feedInAgorot: 48,
  costPerKwpExclVat: 3000,
  vatRate: 0.18,
  customerReclaimsVat: false,
};

describe("quick estimate (SIZ-09)", () => {
  it("is roof-limited under full sale and labelled as an estimate", () => {
    const r = quickEstimate(base);
    expect(r.kind).toBe("estimate");
    expect(r.kwpByRoof).toBe(13.3);
    expect(r.suggestedKwp).toBe(13.3);
    expect(r.limitedBy).toBe("roof");
    expect(r.annualValueIls).toBeCloseTo((13.3 * 1550 * 48) / 100, 6);
    expect(r.investmentIls).toBeCloseTo(13.3 * 3000 * 1.18, 6);
  });

  it("is consumption-limited under the surplus model", () => {
    const r = quickEstimate({
      ...base,
      metering: "selfConsumptionSurplus",
      annualKwh: 6000,
      retailPriceIlsExclVat: 0.54,
      selfConsumptionShare: 0.4,
    });
    expect(r.limitedBy).toBe("consumption");
    expect(r.suggestedKwp).toBe(3.8);
  });

  it("derives consumption from a bill and respects the regulation maximum", () => {
    const r = quickEstimate({
      ...base,
      annualKwh: undefined,
      bill: { monthlyIlsInclVat: 1180, vatRate: 0.18, avgPriceIlsExclVat: 0.5 },
      roofAreaM2: 10_000,
      maxKwp: 630,
    });
    expect(r.annualKwh).toBeCloseTo(24_000, 6);
    expect(r.suggestedKwp).toBe(630);
    expect(r.limitedBy).toBe("regulation");
  });

  it("computes the weighted staircase rate for the suggested size", () => {
    const { feedInAgorot: _f, ...rest } = base;
    const r = quickEstimate({
      ...rest,
      roofAreaM2: 600,
      staircase: {
        tiers: [
          { fromKw: 0, toKw: 15, rate: 48 },
          { fromKw: 15, toKw: 100, rate: 37.31 },
        ],
        maxKw: 100,
      },
    });
    expect(r.suggestedKwp).toBe(100);
    expect(r.feedInAgorot).toBeCloseTo(38.9135, 4);
  });

  it("requires consumption or a bill", () => {
    expect(() => quickEstimate({ ...base, annualKwh: undefined })).toThrow();
  });
});
