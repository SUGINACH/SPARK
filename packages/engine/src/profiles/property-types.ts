/**
 * Default consumption-distribution table for 10 property types (DAT-06, CALC-04).
 * Origin: the prototype's settings.js. These are ESTIMATES without calibration data (D-13):
 * every company can edit them, and results built on them are labelled "estimated".
 */
export interface PropertyTypeDistribution {
  id: string;
  labelHe: string;
  /** Shares of annual consumption by season (sum 1). */
  winter: number;
  summer: number;
  transition: number;
  /** Share of consumption during daylight hours (optional IPF margin; unused by the prototype). */
  sunHours: number;
  /** Peak / off-peak split inside winter and summer (each pair sums to 1). */
  peakWinter: number;
  offpeakWinter: number;
  peakSummer: number;
  offpeakSummer: number;
  /** Working days (Sun–Thu) vs. weekend (Fri–Sat and Yom Tov), sum 1. */
  weekday: number;
  weekend: number;
}

export const PROPERTY_TYPES: readonly PropertyTypeDistribution[] = [
  {
    id: "private_home",
    labelHe: "בית פרטי",
    winter: 0.35,
    summer: 0.45,
    transition: 0.2,
    sunHours: 0.3,
    peakWinter: 0.35,
    offpeakWinter: 0.65,
    peakSummer: 0.4,
    offpeakSummer: 0.6,
    weekday: 0.71,
    weekend: 0.29,
  },
  {
    id: "office",
    labelHe: "משרד ציבורי/מסחרי",
    winter: 0.3,
    summer: 0.45,
    transition: 0.25,
    sunHours: 0.75,
    peakWinter: 0.15,
    offpeakWinter: 0.85,
    peakSummer: 0.2,
    offpeakSummer: 0.8,
    weekday: 0.92,
    weekend: 0.08,
  },
  {
    id: "school",
    labelHe: "מוסד לימודי (יסודי/תיכון)",
    winter: 0.45,
    summer: 0.15,
    transition: 0.4,
    sunHours: 0.85,
    peakWinter: 0.05,
    offpeakWinter: 0.95,
    peakSummer: 0.05,
    offpeakSummer: 0.95,
    weekday: 0.95,
    weekend: 0.05,
  },
  {
    id: "academic",
    labelHe: "מוסד אקדמי (אוניברסיטה/מכללה)",
    winter: 0.35,
    summer: 0.35,
    transition: 0.3,
    sunHours: 0.65,
    peakWinter: 0.2,
    offpeakWinter: 0.8,
    peakSummer: 0.25,
    offpeakSummer: 0.75,
    weekday: 0.88,
    weekend: 0.12,
  },
  {
    id: "yeshiva_dormitory",
    labelHe: "ישיבה / פנימייה",
    winter: 0.35,
    summer: 0.4,
    transition: 0.25,
    sunHours: 0.45,
    peakWinter: 0.3,
    offpeakWinter: 0.7,
    peakSummer: 0.25,
    offpeakSummer: 0.75,
    weekday: 0.7,
    weekend: 0.3,
  },
  {
    id: "synagogue",
    labelHe: "בית כנסת",
    winter: 0.35,
    summer: 0.45,
    transition: 0.2,
    sunHours: 0.25,
    peakWinter: 0.2,
    offpeakWinter: 0.8,
    peakSummer: 0.3,
    offpeakSummer: 0.7,
    weekday: 0.4,
    weekend: 0.6,
  },
  {
    id: "hotel",
    labelHe: "מלון תיירות ונופש",
    winter: 0.3,
    summer: 0.45,
    transition: 0.25,
    sunHours: 0.45,
    peakWinter: 0.25,
    offpeakWinter: 0.75,
    peakSummer: 0.3,
    offpeakSummer: 0.7,
    weekday: 0.65,
    weekend: 0.35,
  },
  {
    id: "guest_units",
    labelHe: "מתחמי אירוח / צימרים",
    winter: 0.25,
    summer: 0.55,
    transition: 0.2,
    sunHours: 0.4,
    peakWinter: 0.3,
    offpeakWinter: 0.7,
    peakSummer: 0.35,
    offpeakSummer: 0.65,
    weekday: 0.35,
    weekend: 0.65,
  },
  {
    id: "retail",
    labelHe: "עסק קמעונאי (סופרמרקט/פארם)",
    winter: 0.3,
    summer: 0.45,
    transition: 0.25,
    sunHours: 0.5,
    peakWinter: 0.25,
    offpeakWinter: 0.75,
    peakSummer: 0.3,
    offpeakSummer: 0.7,
    weekday: 0.85,
    weekend: 0.15,
  },
  {
    id: "industrial_day",
    labelHe: "עסק תעשייתי (משמרת יום)",
    winter: 0.32,
    summer: 0.38,
    transition: 0.3,
    sunHours: 0.8,
    peakWinter: 0.1,
    offpeakWinter: 0.9,
    peakSummer: 0.15,
    offpeakSummer: 0.85,
    weekday: 0.95,
    weekend: 0.05,
  },
];

export function propertyType(id: string): PropertyTypeDistribution {
  const t = PROPERTY_TYPES.find((p) => p.id === id);
  if (!t) throw new RangeError(`Unknown property type '${id}'`);
  return t;
}
