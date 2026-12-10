import type { EngineWarning } from "../errors";
import { holyWindows, type GeoPoint, type HolySettings, type HolyWindow } from "../holy/windows";
import { isoFromDays, MS_PER_HOUR } from "../time/civil";
import type { HourlySeries } from "../time/grid";

/**
 * Shabbat / holiday backup sizing from the actual window length and the load inside it (CALC-14, V-24).
 * Replaces the prototype's fixed 1.2 / 2.2 multipliers.
 */

export interface BackupInput {
  /** Measured (or estimated) hourly load; only windows fully covered by finite data are used. */
  load: HourlySeries;
  /** Critical loads only, if defined (same grid). */
  criticalLoad?: HourlySeries;
  location: GeoPoint;
  settings: HolySettings;
  depthOfDischarge: number;
  dischargeEfficiency: number;
  /** Safety margin on top of the window energy (company setting, default 10%). */
  margin?: number;
  /** First day (days since epoch) and number of years for the list of future chains (default 10). */
  futureFromDay: number;
  futureYears?: number;
  /** Generator cost per kWh (ILS), for the comparison. */
  generatorCostPerKwh?: number;
}

export interface WindowEnergy {
  startMs: number;
  endMs: number;
  hours: number;
  chainLength: number;
  /** The chain's first and last holy day (days since 1970-01-01), to name it. */
  firstDay: number;
  lastDay: number;
  energyKwh: number;
}

export interface ChainRequirement {
  chainLength: number;
  /** "measured" when windows of this length exist in the data; otherwise scaled from the worst hourly rate. */
  basis: "measured" | "scaled";
  energyKwh: number;
  usableRequiredKwh: number;
  nominalRequiredKwh: number;
  generatorCostIls: number | null;
  futureOccurrences: number;
  /** First holy day (YYYY-MM-DD) of each of the next five chains of this length. */
  nextOccurrences: string[];
}

export interface BackupResult {
  windows: WindowEnergy[];
  requirements: ChainRequirement[];
  warnings: EngineWarning[];
}

function windowEnergy(series: HourlySeries, w: HolyWindow): number | null {
  const startH = w.startMs / MS_PER_HOUR;
  const endH = w.endMs / MS_PER_HOUR;
  let e = 0;
  for (let h = Math.floor(startH); h < Math.ceil(endH); h++) {
    const idx = h - series.startHour;
    if (idx < 0 || idx >= series.length) return null;
    const v = series.values[idx]!;
    if (!Number.isFinite(v)) return null;
    const overlap = Math.min(h + 1, endH) - Math.max(h, startH);
    if (overlap > 0) e += v * overlap;
  }
  return e;
}

export function backupRequirements(input: BackupInput): BackupResult {
  const warnings: EngineWarning[] = [];
  const series = input.criticalLoad ?? input.load;
  const margin = input.margin ?? 0.1;
  const fromDay = Math.floor(series.startHour / 24) - 1;
  const toDay = Math.ceil((series.startHour + series.length) / 24) + 1;
  const measured: WindowEnergy[] = [];
  for (const w of holyWindows(fromDay, toDay, input.location, input.settings)) {
    const e = windowEnergy(series, w);
    if (e === null) continue;
    measured.push({
      startMs: w.startMs,
      endMs: w.endMs,
      hours: w.hours,
      chainLength: w.chain.length,
      firstDay: w.chain.firstDay,
      lastDay: w.chain.lastDay,
      energyKwh: e,
    });
  }
  if (measured.length === 0) {
    warnings.push({
      code: "NO_COMPLETE_WINDOW",
      message: "No Shabbat or holiday window is fully covered by the data; requirements are not computed.",
      severity: "warning",
    });
  }
  const worstRate = measured.reduce((m, w) => Math.max(m, w.energyKwh / w.hours), 0);

  const futureTo = input.futureFromDay + Math.round(365.25 * (input.futureYears ?? 10));
  const future = holyWindows(input.futureFromDay, futureTo, input.location, input.settings);
  // Without one measured window there is no rate to scale from, so nothing is claimed.
  const lengths =
    measured.length === 0
      ? []
      : [...new Set([...measured.map((w) => w.chainLength), ...future.map((w) => w.chain.length)])].sort(
          (a, b) => a - b,
        );

  const requirements: ChainRequirement[] = lengths.map((len) => {
    const observed = measured.filter((w) => w.chainLength === len);
    const fut = future.filter((w) => w.chain.length === len);
    let energy: number;
    let basis: "measured" | "scaled";
    if (observed.length > 0) {
      energy = Math.max(...observed.map((w) => w.energyKwh));
      basis = "measured";
    } else {
      const maxHours = Math.max(...fut.map((w) => w.hours));
      energy = worstRate * maxHours;
      basis = "scaled";
    }
    const usable = (energy / input.dischargeEfficiency) * (1 + margin);
    return {
      chainLength: len,
      basis,
      energyKwh: energy,
      usableRequiredKwh: usable,
      nominalRequiredKwh: usable / input.depthOfDischarge,
      generatorCostIls: input.generatorCostPerKwh !== undefined ? energy * input.generatorCostPerKwh : null,
      futureOccurrences: fut.length,
      nextOccurrences: fut.slice(0, 5).map((w) => isoFromDays(w.chain.firstDay)),
    };
  });
  if (requirements.some((r) => r.basis === "scaled")) {
    warnings.push({
      code: "CHAIN_SCALED",
      message:
        "Some chain lengths do not appear in the data; their energy is scaled from the worst measured hourly rate.",
      severity: "info",
    });
  }
  return { windows: measured, requirements, warnings };
}
