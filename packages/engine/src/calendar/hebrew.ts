import { JDN_UNIX_EPOCH } from "../time/civil";

/**
 * Hebrew calendar (arithmetic rules, molad + postponements). Ported from the prototype, where it matched
 * pyluach on every day 2020-2035 (V-21). Owned code: the common Hebrew-calendar libraries are GPL
 * (docs/security/license-policy.md).
 *
 * Month numbering follows the fixed convention: Nisan = 1 ... Elul = 6, Tishrei = 7 ... Shevat = 11,
 * Adar = 12 (Adar I in a leap year), Adar II = 13 (leap years only).
 */

export const HebrewMonth = {
  Nisan: 1,
  Iyar: 2,
  Sivan: 3,
  Tammuz: 4,
  Av: 5,
  Elul: 6,
  Tishrei: 7,
  Cheshvan: 8,
  Kislev: 9,
  Tevet: 10,
  Shevat: 11,
  Adar: 12,
  AdarII: 13,
} as const;

export interface HebrewDate {
  year: number;
  month: number;
  day: number;
}

/** JDN of the day before 1 Tishrei AM 1 (elapsed-days epoch). */
const EPOCH = 347_998;

export function isHebrewLeapYear(year: number): boolean {
  return (7 * year + 1) % 19 < 7;
}

function elapsedDays(year: number): number {
  const months = Math.floor((235 * year - 234) / 19);
  const parts = 12_084 + 13_753 * months;
  let day = 29 * months + Math.floor(parts / 25_920);
  if ((3 * (day + 1)) % 7 < 3) day++;
  return day;
}

function yearLengthDelay(year: number): number {
  const before = elapsedDays(year - 1);
  const current = elapsedDays(year);
  const after = elapsedDays(year + 1);
  if (after - current === 356) return 2;
  if (current - before === 382) return 1;
  return 0;
}

const newYearCache = new Map<number, number>();

/** JDN of 1 Tishrei of `year`. */
export function hebrewNewYearJdn(year: number): number {
  let jdn = newYearCache.get(year);
  if (jdn === undefined) {
    jdn = EPOCH + elapsedDays(year) + yearLengthDelay(year);
    newYearCache.set(year, jdn);
  }
  return jdn;
}

export function hebrewYearLength(year: number): number {
  return hebrewNewYearJdn(year + 1) - hebrewNewYearJdn(year);
}

export function monthsInHebrewYear(year: number): number {
  return isHebrewLeapYear(year) ? 13 : 12;
}

export function hebrewMonthLength(year: number, month: number): number {
  switch (month) {
    case HebrewMonth.Nisan:
    case HebrewMonth.Sivan:
    case HebrewMonth.Av:
    case HebrewMonth.Tishrei:
    case HebrewMonth.Shevat:
      return 30;
    case HebrewMonth.Iyar:
    case HebrewMonth.Tammuz:
    case HebrewMonth.Elul:
    case HebrewMonth.Tevet:
    case HebrewMonth.AdarII:
      return 29;
    case HebrewMonth.Cheshvan:
      return hebrewYearLength(year) % 10 === 5 ? 30 : 29;
    case HebrewMonth.Kislev:
      return hebrewYearLength(year) % 10 === 3 ? 29 : 30;
    case HebrewMonth.Adar:
      return isHebrewLeapYear(year) ? 30 : 29;
    default:
      throw new RangeError(`Invalid Hebrew month ${month}`);
  }
}

/** Months of a Hebrew year in calendar order, starting from Tishrei. */
export function monthsFromTishrei(year: number): number[] {
  const tail = isHebrewLeapYear(year) ? [12, 13] : [12];
  return [7, 8, 9, 10, 11, ...tail, 1, 2, 3, 4, 5, 6];
}

export function jdnFromHebrew(year: number, month: number, day: number): number {
  if (month === HebrewMonth.AdarII && !isHebrewLeapYear(year)) {
    throw new RangeError(`Adar II does not exist in ${year}`);
  }
  let jdn = hebrewNewYearJdn(year);
  for (const m of monthsFromTishrei(year)) {
    if (m === month) return jdn + day - 1;
    jdn += hebrewMonthLength(year, m);
  }
  throw new RangeError(`Invalid Hebrew month ${month}`);
}

export function hebrewFromJdn(jdn: number): HebrewDate {
  let year = Math.floor(((jdn - EPOCH) * 98_496.0) / 35_975_351.0) + 1;
  while (hebrewNewYearJdn(year + 1) <= jdn) year++;
  while (hebrewNewYearJdn(year) > jdn) year--;
  let remaining = jdn - hebrewNewYearJdn(year);
  for (const m of monthsFromTishrei(year)) {
    const len = hebrewMonthLength(year, m);
    if (remaining < len) return { year, month: m, day: remaining + 1 };
    remaining -= len;
  }
  throw new RangeError(`JDN ${jdn} out of range`);
}

/** Hebrew date of a civil day number (days since 1970-01-01). The Hebrew day here is the civil day; sunset handling is in holy/. */
export function hebrewFromDays(days: number): HebrewDate {
  return hebrewFromJdn(days + JDN_UNIX_EPOCH);
}

export function daysFromHebrew(year: number, month: number, day: number): number {
  return jdnFromHebrew(year, month, day) - JDN_UNIX_EPOCH;
}

const MONTH_NAMES_HE: Record<number, string> = {
  1: "ניסן",
  2: "אייר",
  3: "סיון",
  4: "תמוז",
  5: "אב",
  6: "אלול",
  7: "תשרי",
  8: "חשוון",
  9: "כסלו",
  10: "טבת",
  11: "שבט",
  12: "אדר",
  13: "אדר ב'",
};

export function hebrewMonthName(year: number, month: number): string {
  if (month === HebrewMonth.Adar && isHebrewLeapYear(year)) return "אדר א'";
  return MONTH_NAMES_HE[month] ?? String(month);
}

const ONES = ["", "א", "ב", "ג", "ד", "ה", "ו", "ז", "ח", "ט"];
const TENS = ["", "י", "כ", "ל", "מ", "נ", "ס", "ע", "פ", "צ"];
const HUNDREDS = ["", "ק", "ר", "ש", "ת", "תק", "תר", "תש", "תת", "תתק"];

/** Hebrew numerals (gematria) with geresh/gershayim, e.g. 15 → ט"ו, 5786 → תשפ"ו (thousands omitted). */
export function gematria(n: number): string {
  let v = n % 1000;
  let s = HUNDREDS[Math.floor(v / 100)]!;
  v %= 100;
  if (v === 15) s += "טו";
  else if (v === 16) s += "טז";
  else s += TENS[Math.floor(v / 10)]! + ONES[v % 10]!;
  if (s.length === 1) return `${s}'`;
  return `${s.slice(0, -1)}"${s.slice(-1)}`;
}

/** e.g. "כ"ה כסלו תשפ"ז". */
export function formatHebrewDate(h: HebrewDate): string {
  return `${gematria(h.day)} ${hebrewMonthName(h.year, h.month)} ${gematria(h.year)}`;
}
