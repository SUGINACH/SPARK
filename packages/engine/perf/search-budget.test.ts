import { israelRegulation } from "@spark/regulation";
import { describe, expect, it } from "vitest";
import { buildHourContext } from "../src/context/hour-context";
import { searchSizes } from "../src/design/search";
import { propertyType } from "../src/profiles/property-types";
import { profileFromTotal } from "../src/profiles/synthesize";
import { pvPerKwpSine, PROTOTYPE_MONTHLY_FACTORS } from "../src/pv/sine";
import { DEFAULT_POLICY } from "../src/simulate/balance";
import { localYearGrid } from "../src/time/grid";
import { TimeZone } from "../src/time/tz";

/** NFR-01 / P0-08: a joint search of ~1,500 hourly simulations must finish within 10 seconds. */
describe("performance budget", () => {
  it("1,500-candidate joint search", () => {
    const IL = TimeZone.of("Asia/Jerusalem");
    const reg = israelRegulation();
    const grid = localYearGrid(IL, 2026);
    const ctx = buildHourContext(grid, IL, reg);
    const location = { lat: 32.0853, lon: 34.7818 };
    const load = profileFromTotal(ctx, 400_000, propertyType("industrial_day")).series;
    const pvPerKwp = pvPerKwpSine(grid, IL, {
      annualKwhPerKwp: 1600,
      monthlyFactors: PROTOTYPE_MONTHLY_FACTORS,
      shapeExponent: 1,
      location,
    });
    const pvCandidates = Array.from({ length: 60 }, (_, i) => 10 + i * 10); // 10..600 kWp
    const storageCandidates = Array.from({ length: 25 }, (_, i) => i * 20); // 0..480 kWh
    const t0 = performance.now();
    const r = searchSizes({
      regulation: reg,
      site: { location, load, pvPerKwp, existingKwp: 0 },
      tariffPlan: { kind: "tou", voltage: "LV" },
      metering: "selfConsumptionSurplus",
      policy: { ...DEFAULT_POLICY, touArbitrage: true },
      connectionRequestDate: "2026-06-01",
      fit: { track: "staircase" },
      urbanPremium: { eligible: false },
      degradation: { pvAnnual: 0.004, batteryAnnual: 0.02 },
      finance: {
        horizonYears: 25,
        firstYear: 2027,
        customer: { kind: "business", vatReclaim: true, marginalTaxRate: 0.35 },
        opex: { pvPerKwp: 50, storagePerKwh: 10, fixed: 0, insurance: 2000 },
        escalation: { cpi: 0.02, retail: 0.01 },
        loan: { fraction: 0.7, rate: 0.065, years: 10 },
        discountRate: 0.06,
      },
      pvCandidatesKwp: pvCandidates,
      storageCandidatesKwh: storageCandidates,
      batteryTemplate: {
        depthOfDischarge: 0.9,
        chargeEfficiency: 0.95,
        dischargeEfficiency: 0.95,
        cRate: 0.5,
      },
      costs: { pvPerKwp: 2300, pvFixed: 10_000, storagePerKwh: 1300, storageFixed: 20_000, otherFixed: 0 },
      replacementRule: {
        inverter: { year: 13, fractionOfPvCapex: 0.1 },
        battery: { year: 12, fractionOfStorageCapex: 0.5 },
      },
      constraints: { maxKwp: 630 },
      objective: "npvAtHurdle",
      hurdleRate: 0.06,
    });
    const seconds = (performance.now() - t0) / 1000;
    expect(r.table).toHaveLength(1500);
    expect(seconds).toBeLessThan(10);
    console.warn(
      `joint search: ${r.table.length} candidates in ${seconds.toFixed(2)} s; best ${r.best.kwp} kWp + ${r.best.storageKwh} kWh`,
    );
  });
});
