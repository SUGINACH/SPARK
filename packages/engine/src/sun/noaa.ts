import { MS_PER_DAY, MS_PER_MINUTE, civilFromDays, daysFromCivil, jdnFromCivil } from "../time/civil";

/**
 * Sunrise / sunset with the NOAA solar-position equations (as in the prototype's hc_noaa / hc_sunEvent,
 * verified against astral: V-23). Returns absolute UTC instants; local display goes through the time zone.
 */

/** Standard zenith for sunrise/sunset: 90° + 50′ (refraction + solar radius). */
export const SUNSET_ZENITH = 90.833;

const RAD = Math.PI / 180;

function solarDeclinationAndEot(jd: number): { decl: number; eot: number } {
  const t = (jd - 2_451_545.0) / 36_525.0;
  const l0 = (((280.46646 + 36_000.76983 * t + 0.0003032 * t * t) % 360) + 360) % 360;
  const m = (((357.52911 + 35_999.05029 * t - 0.0001537 * t * t) % 360) + 360) % 360;
  const mr = m * RAD;
  const c =
    (1.914602 - 0.004817 * t - 0.000014 * t * t) * Math.sin(mr) +
    (0.019993 - 0.000101 * t) * Math.sin(2 * mr) +
    0.000289 * Math.sin(3 * mr);
  const omega = 125.04 - 1934.136 * t;
  const appLon = l0 + c - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  let obliquity = 23.0 + (26.0 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60.0) / 60.0;
  obliquity += 0.00256 * Math.cos(omega * RAD);
  const decl = Math.asin(Math.sin(obliquity * RAD) * Math.sin(appLon * RAD)) / RAD;
  const y2 = Math.tan((obliquity * RAD) / 2) ** 2;
  const e = 0.016708634 - 0.000042037 * t;
  const l0r = l0 * RAD;
  const eot =
    (4.0 / RAD) *
    (y2 * Math.sin(2 * l0r) -
      2 * e * Math.sin(mr) +
      4 * e * y2 * Math.sin(mr) * Math.cos(2 * l0r) -
      0.5 * y2 * y2 * Math.sin(4 * l0r) -
      1.25 * e * e * Math.sin(2 * mr));
  return { decl, eot };
}

/**
 * UTC instant (ms) of sunrise or sunset on the civil date (year, month, day) at (lat, lon).
 * Returns null when the sun does not cross the zenith that day (polar day/night).
 */
export function sunEventUtc(
  year: number,
  month: number,
  day: number,
  lat: number,
  lon: number,
  kind: "sunrise" | "sunset",
  zenith = SUNSET_ZENITH,
): number | null {
  const jd0 = jdnFromCivil(year, month, day) - 0.5; // JD at 0h UT
  let utcMinutes = 720.0;
  for (let i = 0; i < 5; i++) {
    const { decl, eot } = solarDeclinationAndEot(jd0 + utcMinutes / 1440.0);
    const cosH =
      (Math.cos(zenith * RAD) - Math.sin(lat * RAD) * Math.sin(decl * RAD)) /
      (Math.cos(lat * RAD) * Math.cos(decl * RAD));
    if (cosH < -1 || cosH > 1) return null;
    const hourAngle = Math.acos(cosH) / RAD;
    const solarNoon = 720.0 - 4.0 * lon - eot;
    utcMinutes = solarNoon + (kind === "sunrise" ? -4.0 * hourAngle : 4.0 * hourAngle);
  }
  return daysFromCivil(year, month, day) * MS_PER_DAY + Math.round(utcMinutes * MS_PER_MINUTE);
}

export interface SunTimes {
  sunriseMs: number | null;
  sunsetMs: number | null;
}

const cache = new Map<string, SunTimes>();

/** Memoised sunrise/sunset for a civil day number at a location. */
export function sunTimesForDay(
  dayNumber: number,
  lat: number,
  lon: number,
  zenith = SUNSET_ZENITH,
): SunTimes {
  const key = `${dayNumber}|${lat}|${lon}|${zenith}`;
  let v = cache.get(key);
  if (!v) {
    const c = civilFromDays(dayNumber);
    v = {
      sunriseMs: sunEventUtc(c.year, c.month, c.day, lat, lon, "sunrise", zenith),
      sunsetMs: sunEventUtc(c.year, c.month, c.day, lat, lon, "sunset", zenith),
    };
    if (cache.size > 100_000) cache.clear();
    cache.set(key, v);
  }
  return v;
}
