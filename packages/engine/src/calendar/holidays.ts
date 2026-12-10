import { weekdayFromDays } from "../time/civil";
import { HebrewMonth, daysFromHebrew, hebrewFromDays, isHebrewLeapYear, type HebrewDate } from "./hebrew";

/**
 * Jewish and Israeli special days, in three distinctions (HAL-01):
 *  1. any special day: for flagging unusual consumption (configurable list of minor days);
 *  2. Yom Tov only (work prohibited; Israel custom, one day): for data filling and Shabbat/holiday backup;
 *  3. "holiday" for the TOU tariff: defined by the regulation pack (see context/hour-context).
 * Ported from the prototype's holidays.js (matched pyluach on 128 Yom Tov days 2020-2035, V-22).
 */

export const YOM_TOV_KEYS = [
  "rosh_hashana_1",
  "rosh_hashana_2",
  "yom_kippur",
  "sukkot_1",
  "shemini_atzeret",
  "pesach_1",
  "pesach_7",
  "shavuot",
] as const;
export type YomTovKey = (typeof YOM_TOV_KEYS)[number];

export const SPECIAL_DAY_KEYS = [
  "erev_rosh_hashana",
  "tzom_gedalia",
  "erev_yom_kippur",
  "erev_sukkot",
  "chol_hamoed_sukkot",
  "hoshana_rabba",
  "hanukkah",
  "tevet_10",
  "tu_bishvat",
  "taanit_esther",
  "purim",
  "shushan_purim",
  "erev_pesach",
  "chol_hamoed_pesach",
  "erev_shavuot",
  "yom_hashoah",
  "yom_hazikaron",
  "yom_haatzmaut",
  "lag_baomer",
  "yom_yerushalayim",
  "tzom_tammuz",
  "tisha_bav",
  "tu_bav",
] as const;
export type SpecialDayKey = (typeof SPECIAL_DAY_KEYS)[number];

export const HOLIDAY_NAMES_HE: Record<YomTovKey | SpecialDayKey, string> = {
  rosh_hashana_1: "ראש השנה א'",
  rosh_hashana_2: "ראש השנה ב'",
  yom_kippur: "יום כיפור",
  sukkot_1: "סוכות",
  shemini_atzeret: "שמיני עצרת / שמחת תורה",
  pesach_1: "פסח",
  pesach_7: "שביעי של פסח",
  shavuot: "שבועות",
  erev_rosh_hashana: "ערב ראש השנה",
  tzom_gedalia: "צום גדליה",
  erev_yom_kippur: "ערב יום כיפור",
  erev_sukkot: "ערב סוכות",
  chol_hamoed_sukkot: "חול המועד סוכות",
  hoshana_rabba: "הושענא רבה",
  hanukkah: "חנוכה",
  tevet_10: "עשרה בטבת",
  tu_bishvat: 'ט"ו בשבט',
  taanit_esther: "תענית אסתר",
  purim: "פורים",
  shushan_purim: "שושן פורים",
  erev_pesach: "ערב פסח",
  chol_hamoed_pesach: "חול המועד פסח",
  erev_shavuot: "ערב שבועות",
  yom_hashoah: "יום השואה",
  yom_hazikaron: "יום הזיכרון",
  yom_haatzmaut: "יום העצמאות",
  lag_baomer: 'ל"ג בעומר',
  yom_yerushalayim: "יום ירושלים",
  tzom_tammuz: 'י"ז בתמוז',
  tisha_bav: "תשעה באב",
  tu_bav: 'ט"ו באב',
};

export interface DayInfo {
  dayNumber: number;
  hebrew: HebrewDate;
  /** 0 = Sunday ... 6 = Saturday */
  weekday: number;
  yomTov: YomTovKey | null;
  special: SpecialDayKey[];
}

const ADAR_FOR_PURIM = (year: number) => (isHebrewLeapYear(year) ? HebrewMonth.AdarII : HebrewMonth.Adar);

function weekdayOfHebrew(year: number, month: number, day: number): number {
  return weekdayFromDays(daysFromHebrew(year, month, day));
}

/** Day of Iyar for Yom HaAtzmaut: 5 Iyar; Friday → 4, Saturday → 3, Monday → 6. */
export function yomHaatzmautDay(year: number): number {
  const w = weekdayOfHebrew(year, HebrewMonth.Iyar, 5);
  if (w === 5) return 4;
  if (w === 6) return 3;
  if (w === 1) return 6;
  return 5;
}

function yomTovOf(h: HebrewDate): YomTovKey | null {
  if (h.month === HebrewMonth.Tishrei) {
    if (h.day === 1) return "rosh_hashana_1";
    if (h.day === 2) return "rosh_hashana_2";
    if (h.day === 10) return "yom_kippur";
    if (h.day === 15) return "sukkot_1";
    if (h.day === 22) return "shemini_atzeret";
  }
  if (h.month === HebrewMonth.Nisan) {
    if (h.day === 15) return "pesach_1";
    if (h.day === 21) return "pesach_7";
  }
  if (h.month === HebrewMonth.Sivan && h.day === 6) return "shavuot";
  return null;
}

function specialOf(h: HebrewDate, dayNumber: number): SpecialDayKey[] {
  const out: SpecialDayKey[] = [];
  const { year: y, month: m, day: d } = h;
  const add = (cond: boolean, key: SpecialDayKey) => {
    if (cond) out.push(key);
  };
  add(m === HebrewMonth.Elul && d === 29, "erev_rosh_hashana");
  if (m === HebrewMonth.Tishrei) {
    add(d === (weekdayOfHebrew(y, HebrewMonth.Tishrei, 3) === 6 ? 4 : 3), "tzom_gedalia");
    add(d === 9, "erev_yom_kippur");
    add(d === 14, "erev_sukkot");
    add(d >= 16 && d <= 21, "chol_hamoed_sukkot");
    add(d === 21, "hoshana_rabba");
  }
  const sinceHanukkah = dayNumber - daysFromHebrew(y, HebrewMonth.Kislev, 25);
  add(sinceHanukkah >= 0 && sinceHanukkah <= 7, "hanukkah");
  add(m === HebrewMonth.Tevet && d === 10, "tevet_10");
  add(m === HebrewMonth.Shevat && d === 15, "tu_bishvat");
  const adar = ADAR_FOR_PURIM(y);
  if (m === adar) {
    add(d === (weekdayOfHebrew(y, adar, 13) === 6 ? 11 : 13), "taanit_esther");
    add(d === 14, "purim");
    add(d === 15, "shushan_purim");
  }
  if (m === HebrewMonth.Nisan) {
    add(d === 14, "erev_pesach");
    add(d >= 16 && d <= 20, "chol_hamoed_pesach");
    const w27 = weekdayOfHebrew(y, HebrewMonth.Nisan, 27);
    add(d === (w27 === 5 ? 26 : w27 === 0 ? 28 : 27), "yom_hashoah");
  }
  if (m === HebrewMonth.Iyar) {
    const atzmaut = yomHaatzmautDay(y);
    add(d === atzmaut - 1, "yom_hazikaron");
    add(d === atzmaut, "yom_haatzmaut");
    add(d === 18, "lag_baomer");
    add(d === 28, "yom_yerushalayim");
  }
  add(m === HebrewMonth.Sivan && d === 5, "erev_shavuot");
  add(
    m === HebrewMonth.Tammuz && d === (weekdayOfHebrew(y, HebrewMonth.Tammuz, 17) === 6 ? 18 : 17),
    "tzom_tammuz",
  );
  add(m === HebrewMonth.Av && d === (weekdayOfHebrew(y, HebrewMonth.Av, 9) === 6 ? 10 : 9), "tisha_bav");
  add(m === HebrewMonth.Av && d === 15, "tu_bav");
  return out;
}

const dayInfoCache = new Map<number, DayInfo>();

/** Calendar facts for a local civil day (days since 1970-01-01). Memoised. */
export function dayInfo(dayNumber: number): DayInfo {
  let info = dayInfoCache.get(dayNumber);
  if (!info) {
    const hebrew = hebrewFromDays(dayNumber);
    info = {
      dayNumber,
      hebrew,
      weekday: weekdayFromDays(dayNumber),
      yomTov: yomTovOf(hebrew),
      special: specialOf(hebrew, dayNumber),
    };
    if (dayInfoCache.size > 50_000) dayInfoCache.clear();
    dayInfoCache.set(dayNumber, info);
  }
  return info;
}

/** Distinction 2: Yom Tov (work prohibited). */
export function isYomTov(dayNumber: number): boolean {
  return dayInfo(dayNumber).yomTov !== null;
}

/** Shabbat or Yom Tov. */
export function isHolyDay(dayNumber: number): boolean {
  const info = dayInfo(dayNumber);
  return info.weekday === 6 || info.yomTov !== null;
}

/**
 * Distinction 1: any special day. `enabled` limits the minor days considered (a tenant setting);
 * Yom Tov days always count. `extraDays` are tenant- or project-defined dates (day numbers).
 */
export function isSpecialDay(
  dayNumber: number,
  enabled: ReadonlySet<SpecialDayKey> = new Set(SPECIAL_DAY_KEYS),
  extraDays: ReadonlySet<number> = new Set(),
): boolean {
  const info = dayInfo(dayNumber);
  if (info.yomTov !== null || extraDays.has(dayNumber)) return true;
  return info.special.some((k) => enabled.has(k));
}

export function dayNamesHe(dayNumber: number): string[] {
  const info = dayInfo(dayNumber);
  const names: string[] = [];
  if (info.yomTov) names.push(HOLIDAY_NAMES_HE[info.yomTov]);
  for (const k of info.special) names.push(HOLIDAY_NAMES_HE[k]);
  return names;
}

export interface HolyChain {
  /** First and last holy day (days since 1970-01-01), inclusive. */
  firstDay: number;
  lastDay: number;
  length: number;
  /** Which of the days are Yom Tov (the rest are Shabbat). */
  yomTovDays: number[];
}

/** Maximal runs of consecutive holy days (Shabbat / Yom Tov) that overlap [fromDay, toDay). */
export function holyChains(fromDay: number, toDay: number): HolyChain[] {
  const chains: HolyChain[] = [];
  let d = fromDay;
  while (d > fromDay - 7 && isHolyDay(d - 1)) d--; // include a chain already running at fromDay
  for (; d < toDay; d++) {
    if (!isHolyDay(d)) continue;
    const first = d;
    const yomTovDays: number[] = [];
    while (isHolyDay(d)) {
      if (isYomTov(d)) yomTovDays.push(d);
      d++;
    }
    if (d - 1 >= fromDay) {
      chains.push({ firstDay: first, lastDay: d - 1, length: d - first, yomTovDays });
    }
  }
  return chains;
}
