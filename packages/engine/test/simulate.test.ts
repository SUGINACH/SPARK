import { israelRegulation } from "@spark/regulation";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildHourContext, Season } from "../src/context/hour-context";
import { holyWindows, windowCoverage, windowIndexByHour } from "../src/holy/windows";
import { pvPerKwpSine, PROTOTYPE_MONTHLY_FACTORS } from "../src/pv/sine";
import {
  simulate,
  DEFAULT_POLICY,
  type BatterySpec,
  type MeteringModel,
  type SimulationInput,
} from "../src/simulate/balance";
import { retailPrices } from "../src/tariffs/retail";
import { daysFromIso } from "../src/time/civil";
import { localYearGrid } from "../src/time/grid";
import { TimeZone } from "../src/time/tz";

const IL = TimeZone.of("Asia/Jerusalem");
const reg = israelRegulation();
const grid = localYearGrid(IL, 2026);
const ctx = buildHourContext(grid, IL, reg);
const n = grid.length;
const TEL_AVIV = { lat: 32.0853, lon: 34.7818 };
const unitPv = pvPerKwpSine(grid, IL, {
  annualKwhPerKwp: 1,
  monthlyFactors: PROTOTYPE_MONTHLY_FACTORS,
  shapeExponent: 1,
  location: TEL_AVIV,
});
const touPrices = retailPrices(ctx, { kind: "tou", voltage: "LV" }, reg).ilsPerKwh;

/** The synthetic load of the prototype check (doc 04, V-27): 3 kW + 2 kW (8-17) + 4 kW (17-23). */
const syntheticLoad = new Float64Array(n);
for (let i = 0; i < n; i++) {
  const h = ctx.hour[i]!;
  syntheticLoad[i] = 3 + (h >= 17 && h < 23 ? 4 : 0) + (h >= 8 && h < 17 ? 2 : 0);
}

const legacyBattery = (usableKwh: number): BatterySpec => ({
  nominalKwh: usableKwh / 0.95,
  depthOfDischarge: 0.95,
  chargeEfficiency: 0.93,
  dischargeEfficiency: 0.94,
  cRate: 0.2,
  inverterKw: Number.POSITIVE_INFINITY,
});

function base(overrides: Partial<SimulationInput> = {}): SimulationInput {
  return {
    ctx,
    load: syntheticLoad,
    pv: unitPv.map((v) => v * 40 * 1520),
    prices: touPrices,
    metering: "selfConsumptionSurplus",
    battery: null,
    policy: DEFAULT_POLICY,
    ...overrides,
  };
}

function checkInvariants(input: SimulationInput) {
  const r = simulate(input);
  const f = r.flows;
  const b = input.battery;
  const cap = b ? b.nominalKwh * (b.capacityFactor ?? 1) : 0;
  const socMin = b ? cap * (1 - b.depthOfDischarge) : 0;
  let prevSoc = r.totals.socStart;
  for (let i = 0; i < n; i++) {
    const pvBal = input.pv[i]! - (f.direct[i]! + f.pvToBattery[i]! + f.pvExport[i]! + f.curtailed[i]!);
    const loadBal = input.load[i]! - (f.direct[i]! + f.batteryToLoad[i]! + f.gridToLoad[i]! + f.unserved[i]!);
    expect(Math.abs(pvBal)).toBeLessThan(1e-9);
    expect(Math.abs(loadBal)).toBeLessThan(1e-9);
    for (const k of [
      "direct",
      "pvToBattery",
      "pvExport",
      "curtailed",
      "gridToBattery",
      "batteryToLoad",
      "gridToLoad",
      "unserved",
    ] as const) {
      expect(f[k][i]!).toBeGreaterThanOrEqual(-1e-12);
    }
    if (b) {
      const expectedSoc =
        prevSoc +
        (f.pvToBattery[i]! + f.gridToBattery[i]!) * b.chargeEfficiency -
        f.batteryToLoad[i]! / b.dischargeEfficiency;
      expect(Math.abs(f.soc[i]! - expectedSoc)).toBeLessThan(1e-9);
      expect(f.soc[i]!).toBeGreaterThanOrEqual(socMin - 1e-9);
      expect(f.soc[i]!).toBeLessThanOrEqual(cap + 1e-9);
      const pMax = Math.min(b.cRate * b.nominalKwh, b.inverterKw);
      expect(f.batteryToLoad[i]!).toBeLessThanOrEqual(pMax + 1e-9);
      expect(f.pvToBattery[i]! + f.gridToBattery[i]!).toBeLessThanOrEqual(pMax + 1e-9);
      prevSoc = f.soc[i]!;
    }
    if (input.metering === "zeroExport") expect(f.pvExport[i]).toBe(0);
  }
  return r;
}

describe("energy balance invariants (CALC-12)", () => {
  it("holds for random systems, policies and metering models", () => {
    // bounded sizes and runs: a full year is simulated for each run, and the invariants are checked on every
    // hour, so this stays a few seconds on CI's 2-core runners
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 60, noNaN: true }),
        fc.double({ min: 0, max: 100, noNaN: true }),
        fc.constantFrom<MeteringModel>("fullSale", "selfConsumptionSurplus", "zeroExport"),
        fc.boolean(),
        fc.boolean(),
        (kwp, kwh, metering, arbitrage, peakOnly) => {
          checkInvariants(
            base({
              pv: unitPv.map((v) => v * kwp * 1600),
              battery: kwh > 0 ? { ...legacyBattery(kwh), inverterKw: 25 } : null,
              metering,
              policy: { ...DEFAULT_POLICY, touArbitrage: arbitrage, dischargeOnlyAtPeak: peakOnly },
            }),
          );
        },
      ),
      { numRuns: 6 },
    );
  });

  it("without storage: direct = min(PV, load), export = surplus", () => {
    const r = checkInvariants(base());
    for (let i = 0; i < n; i += 97) {
      expect(r.flows.direct[i]).toBeCloseTo(Math.min(base().pv[i]!, syntheticLoad[i]!), 12);
    }
    expect(r.totals.gridExport + r.totals.direct).toBeCloseTo(r.totals.pv, 6);
  });

  it("full sale: all PV is sold, the load is bought", () => {
    const r = checkInvariants(base({ metering: "fullSale" }));
    expect(r.totals.direct).toBe(0);
    expect(r.totals.pvExport).toBeCloseTo(r.totals.pv, 6);
    expect(r.totals.gridToLoad).toBeCloseTo(r.totals.load, 6);
  });

  it("more PV never increases grid import (monotonicity)", () => {
    let prev = Number.POSITIVE_INFINITY;
    for (const kwp of [0, 5, 10, 20, 40, 80]) {
      const r = simulate(base({ pv: unitPv.map((v) => v * kwp * 1600), battery: legacyBattery(20) }));
      expect(r.totals.gridImport).toBeLessThanOrEqual(prev + 1e-6);
      prev = r.totals.gridImport;
    }
  });
});

describe("cross-check with the prototype's self-consumption model (V-27)", () => {
  // Prototype: zero export, discharge only at peak, yield 1600 × 0.95; battery size given as usable kWh.
  const rows: [number, number, number, number, number][] = [
    // kWp, usable kWh, produced, self-consumed (direct + discharge), discharged
    [10, 0, 15_194, 14_679, 0],
    [40, 0, 60_775, 20_330, 0],
    [40, 40, 60_775, 29_152, 8_822],
    [80, 80, 121_550, 29_700, 8_482],
  ];
  it.each(rows)(
    // 3%: holiday eves are Fridays in the tariff book (no peak outside winter); the prototype priced them as weekdays
    "%i kWp + %i kWh within 3%% of the prototype",
    (kwp, usable, produced, selfCons, discharged) => {
      const r = simulate(
        base({
          pv: unitPv.map((v) => v * kwp * 1520),
          metering: "zeroExport",
          battery: usable > 0 ? legacyBattery(usable) : null,
          policy: { ...DEFAULT_POLICY, dischargeOnlyAtPeak: true },
          warmStart: false,
        }),
      );
      const t = r.totals;
      expect(Math.abs(t.pv / produced - 1)).toBeLessThan(0.02);
      expect(Math.abs((t.direct + t.batteryToLoad) / selfCons - 1)).toBeLessThan(0.03);
      if (discharged > 0) expect(Math.abs(t.batteryToLoad / discharged - 1)).toBeLessThan(0.03);
    },
  );
});

describe("dispatch policies (CALC-13)", () => {
  it("arbitrages only on days where the spread beats the losses (V-26)", () => {
    const r = simulate(
      base({
        pv: new Float64Array(n),
        battery: legacyBattery(50),
        policy: { ...DEFAULT_POLICY, selfConsumption: false, touArbitrage: true },
      }),
    );
    // Transition: 42.02×0.93×0.94 − 38.80 < 0 → no cycles; winter and summer pay.
    let transitionCharge = 0;
    let winterCharge = 0;
    for (let i = 0; i < n; i++) {
      if (ctx.season[i] === Season.Transition) transitionCharge += r.flows.gridToBattery[i]!;
      if (ctx.season[i] === Season.Winter) winterCharge += r.flows.gridToBattery[i]!;
    }
    expect(transitionCharge).toBe(0);
    expect(winterCharge).toBeGreaterThan(0);
    expect(r.totals.billIls).toBeLessThan(r.totals.baselineBillIls);
  });

  it("serves Shabbat from the battery in island mode and reports the shortfall", () => {
    const windows = holyWindows(daysFromIso("2025-12-31"), daysFromIso("2027-01-02"), TEL_AVIV);
    const windowIndex = windowIndexByHour(grid, windows);
    const coverage = windowCoverage(grid, windows);
    const run = (usable: number) =>
      simulate(
        base({
          pv: new Float64Array(n),
          battery: { ...legacyBattery(usable), cRate: 0.5 },
          policy: { ...DEFAULT_POLICY, selfConsumption: false, holyReserve: true },
          windowIndex,
          windowCoverage: coverage,
        }),
      );
    const big = run(400); // one Shabbat ≈ 25 h × ~5 kWh ≈ 125 kWh; a 3-day chain needs more
    const small = run(40);
    expect(small.totals.unserved).toBeGreaterThan(big.totals.unserved);
    for (let i = 0; i < n; i++) {
      if (windowIndex[i]! >= 0 && coverage[i]! >= 0.5) {
        expect(big.flows.gridToLoad[i]).toBe(0);
        expect(big.flows.gridToBattery[i]).toBe(0);
      }
    }
    expect(big.totals.batteryInWindows).toBeGreaterThan(0.9 * big.totals.loadInWindows);
  });
});
