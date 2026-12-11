import { EngineError } from "../errors";
import { MS_PER_HOUR } from "../time/civil";
import type { HourGrid } from "../time/grid";

/**
 * PV production from a typical meteorological year (E-09, CALC-10): an EPW weather file (EnergyPlus format,
 * as PVGIS exports it) gives hourly irradiance and air temperature; for each hour the sun's position, the
 * irradiance on the modules (isotropic sky), the cell temperature (NOCT model) and the system losses give
 * kWh per kWp. Field positions and conventions follow the EnergyPlus EPW data dictionary: hour 1 covers
 * 00:01–01:00 local standard time; radiation in Wh/m² over the hour.
 */

export interface WeatherYear {
  /** Station or grid point: + north, + east. */
  lat: number;
  lon: number;
  /** Hours from UTC of the file's local standard time. */
  tzHours: number;
  /** City and source from the LOCATION line, for the assumptions list. */
  place: string;
  /** 8760 hours from 1 January 01:00, local standard time. */
  ghi: Float32Array;
  dni: Float32Array;
  dhi: Float32Array;
  tempC: Float32Array;
}

const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

/** Reads an EPW file. Missing values (9999, 99.9) are refused: a typical year must be complete. */
export function parseEpw(text: string): WeatherYear {
  const lines = text.split(/\r?\n/);
  const loc = lines[0]?.split(",") ?? [];
  if (loc[0]?.trim().toUpperCase() !== "LOCATION" || loc.length < 10) {
    throw new EngineError("INVALID_INPUT", "Not an EPW file: the first line must be LOCATION.");
  }
  const lat = Number(loc[6]);
  const lon = Number(loc[7]);
  const tzHours = Number(loc[8]);
  if (![lat, lon, tzHours].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new EngineError(
      "INVALID_INPUT",
      "The EPW LOCATION line has no valid latitude, longitude and time zone.",
    );
  }
  const ghi = new Float32Array(8760);
  const dni = new Float32Array(8760);
  const dhi = new Float32Array(8760);
  const tempC = new Float32Array(8760);
  const seen = new Uint8Array(8760);
  for (let i = 8; i < lines.length; i++) {
    const f = lines[i]!.split(",");
    if (f.length < 22) continue;
    const month = Number(f[1]);
    const day = Number(f[2]);
    const hour = Number(f[3]);
    if (!(month >= 1 && month <= 12 && day >= 1 && day <= 31 && hour >= 1 && hour <= 24)) continue;
    if (month === 2 && day === 29) continue; // a leap day in a typical year is dropped
    const k = (MONTH_START[month - 1]! + day - 1) * 24 + hour - 1;
    if (k >= 8760) continue;
    const t = Number(f[6]);
    const g = Number(f[13]);
    const b = Number(f[14]);
    const d = Number(f[15]);
    if (t >= 99.9 || g >= 9999 || b >= 9999 || d >= 9999 || ![t, g, b, d].every(Number.isFinite)) {
      throw new EngineError(
        "INVALID_INPUT",
        `The EPW file has a missing value on ${day}/${month} hour ${hour}.`,
      );
    }
    tempC[k] = t;
    ghi[k] = Math.max(0, g);
    dni[k] = Math.max(0, b);
    dhi[k] = Math.max(0, d);
    seen[k] = 1;
  }
  const missing = seen.length - seen.reduce((a, v) => a + v, 0);
  if (missing > 0)
    throw new EngineError("INVALID_INPUT", `The EPW file lacks ${missing} of the year's 8760 hours.`);
  const place = [loc[1], loc[3], loc[4]]
    .map((s) => s?.trim())
    .filter(Boolean)
    .join(", ");
  return { lat, lon, tzHours, place, ghi, dni, dhi, tempC };
}

const rad = Math.PI / 180;

/**
 * The sun's zenith and azimuth (degrees; azimuth from north, clockwise) at an instant: NOAA's general solar
 * position equations (accurate to well under a degree, enough for hourly energy).
 */
export function solarPosition(ms: number, lat: number, lon: number): { zenith: number; azimuth: number } {
  const jd = ms / 86_400_000 + 2_440_587.5;
  const T = (jd - 2_451_545) / 36_525;
  const L0 = (((280.46646 + T * (36000.76983 + T * 0.0003032)) % 360) + 360) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C =
    Math.sin(M * rad) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * M * rad) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * M * rad) * 0.000289;
  const omega = 125.04 - 1934.136 * T;
  const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(omega * rad);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * rad);
  const decl = Math.asin(Math.sin(eps * rad) * Math.sin(lambda * rad));
  const y = Math.tan((eps * rad) / 2) ** 2;
  const eot =
    (4 / rad) *
    (y * Math.sin(2 * L0 * rad) -
      2 * e * Math.sin(M * rad) +
      4 * e * y * Math.sin(M * rad) * Math.cos(2 * L0 * rad) -
      0.5 * y * y * Math.sin(4 * L0 * rad) -
      1.25 * e * e * Math.sin(2 * M * rad));
  const minutesUtc = (((ms / 60_000) % 1440) + 1440) % 1440;
  const tst = minutesUtc + eot + 4 * lon;
  const H = (tst / 4 - 180) * rad;
  const phi = lat * rad;
  const cosZ = Math.min(
    1,
    Math.max(-1, Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(H)),
  );
  const zenith = Math.acos(cosZ) / rad;
  const az =
    Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) / rad + 180;
  return { zenith, azimuth: ((az % 360) + 360) % 360 };
}

export interface PvSystem {
  /** Module tilt from horizontal, degrees. */
  tiltDeg: number;
  /** Module azimuth, degrees from north clockwise (180 = south). */
  azimuthDeg: number;
  /** Ground reflectance. */
  albedo: number;
  /** Nominal operating cell temperature, °C. */
  noctC: number;
  /** Power change per °C of cell temperature above 25 °C (negative). */
  tempCoeffPerC: number;
  /** Losses from DC at the modules to AC at the meter (wiring, inverter, soiling, mismatch). */
  systemLosses: number;
}

/** kWh per kWp in each hour of the grid, from a typical year (its calendar repeated for any year). */
export function pvPerKwpTmy(grid: HourGrid, w: WeatherYear, p: PvSystem): Float64Array {
  const out = new Float64Array(grid.length);
  const beta = p.tiltDeg * rad;
  const cosBeta = Math.cos(beta);
  const sinBeta = Math.sin(beta);
  const skyView = (1 + cosBeta) / 2;
  const groundView = (1 - cosBeta) / 2;
  for (let i = 0; i < grid.length; i++) {
    const startMs = (grid.startHour + i) * MS_PER_HOUR;
    // the file's record for this hour: local standard time, its calendar day without leap days
    const local = new Date(startMs + w.tzHours * MS_PER_HOUR);
    const month = local.getUTCMonth();
    let day = local.getUTCDate();
    if (month === 1 && day === 29) day = 28;
    const k = (MONTH_START[month]! + day - 1) * 24 + local.getUTCHours();
    const ghi = w.ghi[k]!;
    if (ghi <= 0) continue;
    // the sun at the middle of the hour, where it is in the file's grid point
    const sun = solarPosition(startMs + MS_PER_HOUR / 2, w.lat, w.lon);
    const cosZ = Math.cos(sun.zenith * rad);
    let beam = 0;
    if (cosZ > 0) {
      const cosAoi =
        cosZ * cosBeta + Math.sin(sun.zenith * rad) * sinBeta * Math.cos((sun.azimuth - p.azimuthDeg) * rad);
      beam = w.dni[k]! * Math.max(0, cosAoi);
    }
    const poa = beam + w.dhi[k]! * skyView + ghi * p.albedo * groundView;
    const cell = w.tempC[k]! + (poa / 800) * (p.noctC - 20);
    const dc = (poa / 1000) * (1 + p.tempCoeffPerC * (cell - 25));
    out[i] = Math.max(0, dc * (1 - p.systemLosses));
  }
  return out;
}
