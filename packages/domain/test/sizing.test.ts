import { describe, expect, it } from "vitest";
import { MAX_SIZING_CANDIDATES, SizingInput, sizingCandidates } from "../src/index";

const base = {
  load: { kind: "annual", annualKwh: 100_000, propertyType: "office" },
  metering: "selfConsumptionSurplus",
  pv: { minKwp: 0, maxKwp: 100, stepKwp: 20 },
  costs: { pvPerKwp: 2600 },
} as const;

describe("sizing candidates (CALC-17)", () => {
  it("steps PV up to the maximum, which is always included", () => {
    expect(sizingCandidates({ pv: { minKwp: 0, maxKwp: 100, stepKwp: 20 } }).pv).toEqual([
      0, 20, 40, 60, 80, 100,
    ]);
    expect(sizingCandidates({ pv: { minKwp: 10, maxKwp: 95, stepKwp: 20 } }).pv).toEqual([
      10, 30, 50, 70, 90, 95,
    ]);
    expect(sizingCandidates({ pv: { maxKwp: 0.3, stepKwp: 0.1 } }).pv).toEqual([0, 0.1, 0.2, 0.3]);
  });

  it("starts storage at none, and adds the backup floor between steps", () => {
    expect(sizingCandidates({ pv: { maxKwp: 10, stepKwp: 10 } }).storage).toEqual([0]);
    expect(
      sizingCandidates({
        pv: { maxKwp: 10, stepKwp: 10 },
        storage: { maxKwh: 100, stepKwh: 40 },
        minStorageKwh: 55,
      }).storage,
    ).toEqual([0, 40, 55, 80, 100]);
  });

  it("refuses a scan that is too large or a range that runs backwards", () => {
    expect(SizingInput.safeParse(base).success).toBe(true);
    const big = SizingInput.safeParse({
      ...base,
      pv: { maxKwp: 1000, stepKwp: 1 },
      storage: { maxKwh: 100, stepKwh: 10 },
    });
    expect(big.success).toBe(false);
    expect(big.error!.issues[0]!.path).toEqual(["pv", "stepKwp"]);
    expect(big.error!.issues[0]!.message).toContain(String(MAX_SIZING_CANDIDATES));
    expect(SizingInput.safeParse({ ...base, pv: { minKwp: 50, maxKwp: 10, stepKwp: 5 } }).success).toBe(
      false,
    );
  });
});
