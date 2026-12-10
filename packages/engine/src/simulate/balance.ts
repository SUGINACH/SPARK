import type { HourContext } from "../context/hour-context";
import { EngineError } from "../errors";

/**
 * Hourly energy balance with storage (CALC-12) and rule-based dispatch (CALC-13).
 * Typed arrays, one pass per year; deterministic.
 */

export type MeteringModel = "fullSale" | "selfConsumptionSurplus" | "zeroExport";

export interface BatterySpec {
  nominalKwh: number;
  /** Usable share of capacity (0..1]. */
  depthOfDischarge: number;
  chargeEfficiency: number;
  dischargeEfficiency: number;
  /** Max power as a multiple of nominal capacity per hour (e.g. 0.5 = 0.5C). */
  cRate: number;
  /** AC power limit of the battery inverter (kW). */
  inverterKw: number;
  /** Remaining capacity as a share of nominal (fade); default 1. */
  capacityFactor?: number;
}

export interface DispatchPolicy {
  /** Store PV surplus, discharge to cover deficits. */
  selfConsumption: boolean;
  /** Discharge (outside windows) only in TOU peak hours, as the prototype's self-consumption model did. */
  dischargeOnlyAtPeak?: boolean;
  /** Charge from the grid off-peak and discharge at peak, only on days where it pays after losses (V-26). */
  touArbitrage: boolean;
  /** Minimum gain (ILS per kWh delivered) for an arbitrage day. */
  arbitrageMarginIls: number;
  /** Keep a reserve before Shabbat/holiday windows and run in island mode inside them (CALC-13). */
  holyReserve: boolean;
  /** Whether PV produced inside a window may serve the load (company policy, HAL-04). */
  pvCountsInWindow: boolean;
  /** Hours before a window in which the reserve is built and protected. */
  preChargeHours: number;
  exportLimitKwh?: number;
}

export const DEFAULT_POLICY: DispatchPolicy = {
  selfConsumption: true,
  touArbitrage: false,
  arbitrageMarginIls: 0,
  holyReserve: false,
  pvCountsInWindow: true,
  preChargeHours: 24,
};

export interface SimulationInput {
  ctx: HourContext;
  /** kWh per hour, finite, ≥ 0. */
  load: Float64Array;
  /** Total PV production on site, kWh per hour. */
  pv: Float64Array;
  /** Retail price of grid energy, ILS/kWh excl. VAT (dispatch decisions and the bill). */
  prices: Float64Array;
  metering: MeteringModel;
  battery: BatterySpec | null;
  policy: DispatchPolicy;
  /** Holy-window index per hour (−1 = outside) and coverage (0..1). Required when holyReserve is on. */
  windowIndex?: Int32Array;
  windowCoverage?: Float64Array;
  /** Run the year twice and start from the first run's final state (default true). */
  warmStart?: boolean;
}

export interface HourlyFlows {
  direct: Float64Array;
  pvToBattery: Float64Array;
  pvExport: Float64Array;
  curtailed: Float64Array;
  gridToBattery: Float64Array;
  batteryToLoad: Float64Array;
  gridToLoad: Float64Array;
  unserved: Float64Array;
  /** State of charge at the end of the hour (kWh). */
  soc: Float64Array;
}

export interface EnergyTotals {
  pv: number;
  load: number;
  direct: number;
  pvToBattery: number;
  pvExport: number;
  curtailed: number;
  gridToBattery: number;
  batteryToLoad: number;
  gridToLoad: number;
  unserved: number;
  gridImport: number;
  gridExport: number;
  /** Energy served by the battery inside holy windows. */
  batteryInWindows: number;
  /** Load inside windows (coverage-weighted). */
  loadInWindows: number;
  equivalentFullCycles: number;
  billIls: number;
  baselineBillIls: number;
  arbitrageDays: number;
  socStart: number;
  socEnd: number;
}

export interface SimulationResult {
  flows: HourlyFlows;
  totals: EnergyTotals;
}

function validate(input: SimulationInput): void {
  const n = input.ctx.grid.length;
  for (const [name, arr] of [
    ["load", input.load],
    ["pv", input.pv],
    ["prices", input.prices],
  ] as const) {
    if (arr.length !== n)
      throw new EngineError("INVALID_INPUT", `${name} has ${arr.length} hours, expected ${n}.`);
    for (let i = 0; i < n; i++) {
      const v = arr[i]!;
      if (!Number.isFinite(v) || v < 0) {
        throw new EngineError(
          "INVALID_INPUT",
          `${name} must be finite and ≥ 0 (hour ${i}: ${v}). Fill gaps first.`,
        );
      }
    }
  }
  if (input.policy.holyReserve && (!input.windowIndex || !input.windowCoverage)) {
    throw new EngineError("INVALID_INPUT", "holyReserve needs windowIndex and windowCoverage.");
  }
  const b = input.battery;
  if (b) {
    const bad =
      !(b.nominalKwh >= 0) ||
      !(b.depthOfDischarge > 0 && b.depthOfDischarge <= 1) ||
      !(b.chargeEfficiency > 0 && b.chargeEfficiency <= 1) ||
      !(b.dischargeEfficiency > 0 && b.dischargeEfficiency <= 1) ||
      !(b.cRate > 0) ||
      !(b.inverterKw > 0);
    if (bad) throw new EngineError("INVALID_INPUT", "Invalid battery specification.");
  }
}

interface DayPlan {
  arbitrage: boolean;
  firstPeak: number; // hour index of the day's first peak hour (−1 if none)
  gridTarget: number; // SOC target from grid charging before the first peak
}

function run(input: SimulationInput, socInit: number, flows: HourlyFlows): EnergyTotals {
  const { ctx, load, pv, prices, metering, battery, policy } = input;
  const n = ctx.grid.length;
  const cap = battery ? battery.nominalKwh * (battery.capacityFactor ?? 1) : 0;
  const socMax = cap;
  const socMin = battery ? cap * (1 - battery.depthOfDischarge) : 0;
  const etaC = battery?.chargeEfficiency ?? 1;
  const etaD = battery?.dischargeEfficiency ?? 1;
  const pMax = battery ? Math.min(battery.cRate * battery.nominalKwh, battery.inverterKw) : 0;
  const exportLimit = policy.exportLimitKwh ?? Number.POSITIVE_INFINITY;
  const holy = policy.holyReserve && !!input.windowIndex && !!input.windowCoverage;
  const winIdx = input.windowIndex;
  const winCov = input.windowCoverage;

  // Reserve target per window: energy to serve the load inside the window from the battery.
  const reserveTarget = new Map<number, number>();
  const windowStart = new Map<number, number>();
  if (holy && battery) {
    for (let i = 0; i < n; i++) {
      const w = winIdx![i]!;
      if (w < 0) continue;
      if (!windowStart.has(w)) windowStart.set(w, i);
      const net = policy.pvCountsInWindow ? Math.max(0, load[i]! - pv[i]!) : load[i]!;
      reserveTarget.set(w, (reserveTarget.get(w) ?? 0) + (net * winCov![i]!) / etaD);
    }
    for (const [w, e] of reserveTarget) reserveTarget.set(w, Math.min(socMax, socMin + e));
  }
  // Next window starting at or after each hour (for the pre-window period).
  const nextWindow = new Int32Array(n).fill(-1);
  if (holy) {
    let next = -1;
    for (let i = n - 1; i >= 0; i--) {
      const w = winIdx![i]!;
      if (w >= 0 && windowStart.get(w) === i) next = w;
      nextWindow[i] = next;
    }
  }

  // Day plans for arbitrage (day-ahead knowledge of load and PV; documented in the methodology).
  const plans = new Map<number, DayPlan>();
  if (battery && policy.touArbitrage) {
    let i = 0;
    while (i < n) {
      const day = ctx.day[i]!;
      let j = i;
      let firstPeak = -1;
      let maxPeak = 0;
      let minOff = Number.POSITIVE_INFINITY;
      let peakNeed = 0;
      let pvSurplusBefore = 0;
      while (j < n && ctx.day[j] === day) {
        const direct = metering === "fullSale" ? 0 : Math.min(pv[j]!, load[j]!);
        if (ctx.peak[j]) {
          if (firstPeak < 0) firstPeak = j;
          maxPeak = Math.max(maxPeak, prices[j]!);
          peakNeed += (load[j]! - direct) / etaD;
        } else if (firstPeak < 0) {
          minOff = Math.min(minOff, prices[j]!);
          if (metering !== "fullSale") pvSurplusBefore += Math.max(0, pv[j]! - load[j]!);
        }
        j++;
      }
      const arbitrage =
        firstPeak >= 0 &&
        Number.isFinite(minOff) &&
        maxPeak * etaC * etaD - minOff > policy.arbitrageMarginIls &&
        peakNeed > 0;
      const fromPv = policy.selfConsumption ? pvSurplusBefore * etaC : 0;
      plans.set(day, {
        arbitrage,
        firstPeak,
        gridTarget: arbitrage ? Math.min(socMax, socMin + Math.max(0, peakNeed - fromPv)) : 0,
      });
      i = j;
    }
  }

  let soc = Math.min(Math.max(socInit, socMin), socMax);
  const socStart = soc;
  const t: EnergyTotals = {
    pv: 0,
    load: 0,
    direct: 0,
    pvToBattery: 0,
    pvExport: 0,
    curtailed: 0,
    gridToBattery: 0,
    batteryToLoad: 0,
    gridToLoad: 0,
    unserved: 0,
    gridImport: 0,
    gridExport: 0,
    batteryInWindows: 0,
    loadInWindows: 0,
    equivalentFullCycles: 0,
    billIls: 0,
    baselineBillIls: 0,
    arbitrageDays: 0,
    socStart,
    socEnd: 0,
  };
  for (const p of plans.values()) if (p.arbitrage) t.arbitrageDays++;

  for (let i = 0; i < n; i++) {
    const pvH = pv[i]!;
    const loadH = load[i]!;
    const inWindow = holy && winIdx![i]! >= 0 && winCov![i]! >= 0.5;
    const peak = ctx.peak[i] === 1;
    const plan = plans.get(ctx.day[i]!);

    // 1. PV directly to the load
    let direct = 0;
    if (metering !== "fullSale" || (inWindow && policy.pvCountsInWindow)) {
      direct = inWindow && !policy.pvCountsInWindow ? 0 : Math.min(pvH, loadH);
    }
    let surplus = pvH - direct;
    let deficit = loadH - direct;

    // 2. PV surplus into the battery
    let pvToBattery = 0;
    const pvUsableHere = !inWindow || policy.pvCountsInWindow;
    const canChargeFromPv =
      !!battery &&
      pvUsableHere &&
      (metering !== "fullSale" || inWindow) &&
      (policy.selfConsumption || inWindow);
    if (canChargeFromPv && surplus > 0) {
      pvToBattery = Math.min(surplus, pMax, Math.max(0, (socMax - soc) / etaC));
      soc += pvToBattery * etaC;
      surplus -= pvToBattery;
    }

    // 3. Export or curtail the rest
    let pvExport = 0;
    let curtailed: number;
    if (metering === "zeroExport") curtailed = surplus;
    else {
      pvExport = Math.min(surplus, exportLimit);
      curtailed = surplus - pvExport;
    }

    // 4. Battery to the load
    let floor = socMin;
    let reserveWindow = -1;
    if (holy && !inWindow) {
      reserveWindow = nextWindow[i]!;
      if (reserveWindow >= 0 && windowStart.get(reserveWindow)! - i <= policy.preChargeHours) {
        floor = Math.max(floor, reserveTarget.get(reserveWindow) ?? socMin);
      } else reserveWindow = -1;
    }
    let dischargeAllowed = false;
    if (battery) {
      if (inWindow) dischargeAllowed = true;
      else if (plan?.arbitrage || policy.dischargeOnlyAtPeak) dischargeAllowed = peak;
      else dischargeAllowed = policy.selfConsumption;
    }
    let batteryToLoad = 0;
    if (dischargeAllowed && deficit > 0 && soc > floor) {
      batteryToLoad = Math.min(deficit, pMax, (soc - floor) * etaD);
      soc -= batteryToLoad / etaD;
      deficit -= batteryToLoad;
    }

    // 5. The rest from the grid (or unserved inside an island window)
    let gridToLoad = 0;
    let unserved = 0;
    if (inWindow) unserved = deficit;
    else gridToLoad = deficit;

    // 6. Grid charging
    let gridToBattery = 0;
    if (battery && !inWindow && batteryToLoad === 0) {
      let target = 0;
      if (plan?.arbitrage && !peak && plan.firstPeak > i) target = plan.gridTarget;
      if (reserveWindow >= 0) {
        const hoursLeft = windowStart.get(reserveWindow)! - i;
        const need = (reserveTarget.get(reserveWindow) ?? 0) - soc;
        const mustCharge = need > 0 && hoursLeft * pMax * etaC <= need + pMax * etaC;
        if (!peak || mustCharge) target = Math.max(target, reserveTarget.get(reserveWindow) ?? 0);
      }
      if (target > soc) {
        gridToBattery = Math.min(Math.max(0, pMax - pvToBattery), (target - soc) / etaC);
        soc += gridToBattery * etaC;
      }
    }

    const f = flows;
    f.direct[i] = direct;
    f.pvToBattery[i] = pvToBattery;
    f.pvExport[i] = pvExport;
    f.curtailed[i] = curtailed;
    f.gridToBattery[i] = gridToBattery;
    f.batteryToLoad[i] = batteryToLoad;
    f.gridToLoad[i] = gridToLoad;
    f.unserved[i] = unserved;
    f.soc[i] = soc;

    const price = prices[i]!;
    t.pv += pvH;
    t.load += loadH;
    t.direct += direct;
    t.pvToBattery += pvToBattery;
    t.pvExport += pvExport;
    t.curtailed += curtailed;
    t.gridToBattery += gridToBattery;
    t.batteryToLoad += batteryToLoad;
    t.gridToLoad += gridToLoad;
    t.unserved += unserved;
    t.billIls += price * (gridToLoad + gridToBattery);
    t.baselineBillIls += price * loadH;
    if (holy && winIdx![i]! >= 0) {
      t.loadInWindows += loadH * winCov![i]!;
      if (inWindow) t.batteryInWindows += batteryToLoad;
    }
  }
  t.gridImport = t.gridToLoad + t.gridToBattery;
  t.gridExport = t.pvExport;
  t.equivalentFullCycles = cap > 0 ? t.batteryToLoad / etaD / (cap * (battery?.depthOfDischarge ?? 1)) : 0;
  t.socEnd = soc;
  return t;
}

function allocFlows(n: number): HourlyFlows {
  return {
    direct: new Float64Array(n),
    pvToBattery: new Float64Array(n),
    pvExport: new Float64Array(n),
    curtailed: new Float64Array(n),
    gridToBattery: new Float64Array(n),
    batteryToLoad: new Float64Array(n),
    gridToLoad: new Float64Array(n),
    unserved: new Float64Array(n),
    soc: new Float64Array(n),
  };
}

export function simulate(input: SimulationInput): SimulationResult {
  validate(input);
  const n = input.ctx.grid.length;
  const flows = allocFlows(n);
  const cap = input.battery ? input.battery.nominalKwh * (input.battery.capacityFactor ?? 1) : 0;
  const socMin = input.battery ? cap * (1 - input.battery.depthOfDischarge) : 0;
  let totals = run(input, socMin, flows);
  if (input.battery && input.warmStart !== false) totals = run(input, totals.socEnd, flows);
  return { flows, totals };
}
