import { describe, expect, it } from "vitest";
import {
  HebrewMonth,
  daysFromHebrew,
  formatHebrewDate,
  gematria,
  hebrewFromDays,
  hebrewMonthLength,
  isHebrewLeapYear,
} from "../src/calendar/hebrew";
import { dayInfo, holyChains, isSpecialDay, isYomTov, type SpecialDayKey } from "../src/calendar/holidays";
import { daysFromIso, isoFromDays } from "../src/time/civil";
import { fixture, type HebrewDatesFixture, type HolidaysFixture } from "./fixtures";

describe("Hebrew calendar vs pyluach (V-21)", () => {
  const ref = fixture<HebrewDatesFixture>("hebrew-dates.json");

  it(`matches every day 2020-2035 (${ref.rows.length} days)`, () => {
    let mismatches = 0;
    for (const [iso, y, m, d] of ref.rows) {
      const days = daysFromIso(iso);
      const h = hebrewFromDays(days);
      if (h.year !== y || h.month !== m || h.day !== d) mismatches++;
      if (daysFromHebrew(y, m, d) !== days) mismatches++;
    }
    expect(mismatches).toBe(0);
  });

  it("knows leap years and month lengths", () => {
    expect(isHebrewLeapYear(5784)).toBe(true);
    expect(isHebrewLeapYear(5786)).toBe(false);
    expect(isHebrewLeapYear(5787)).toBe(true);
    expect(hebrewMonthLength(5784, HebrewMonth.Adar)).toBe(30); // Adar I
    expect(hebrewMonthLength(5784, HebrewMonth.AdarII)).toBe(29);
    expect(() => daysFromHebrew(5786, HebrewMonth.AdarII, 1)).toThrow(RangeError);
  });

  it("formats Hebrew dates", () => {
    expect(gematria(15)).toBe('ט"ו');
    expect(gematria(16)).toBe('ט"ז');
    expect(gematria(5786)).toBe('תשפ"ו');
    expect(gematria(1)).toBe("א'");
    expect(formatHebrewDate(hebrewFromDays(daysFromIso("2026-12-10")))).toBe(`ל' כסלו תשפ"ז`);
  });
});

describe("holidays vs pyluach (V-22)", () => {
  const ref = fixture<HolidaysFixture>("holidays-israel.json");
  const from = daysFromIso("2020-01-01");
  const to = daysFromIso("2035-12-31");

  it("finds exactly the 128 Yom Tov days 2020-2035", () => {
    const ours: string[] = [];
    for (let d = from; d <= to; d++) if (isYomTov(d)) ours.push(isoFromDays(d));
    expect(ours).toEqual(ref.yomTov);
    expect(ours).toHaveLength(128);
  });

  const byName = new Map<string, Set<string>>();
  for (const [iso, festival, fast] of ref.rows) {
    // Festival names carry a day prefix ("3 Chanuka"); fast names are kept as given ("10 of Teves").
    for (const key of [festival?.replace(/^\d+ /, ""), fast]) {
      if (!key) continue;
      if (!byName.has(key)) byName.set(key, new Set());
      byName.get(key)!.add(iso);
    }
  }
  const ourDays = (key: SpecialDayKey) => {
    const s = new Set<string>();
    for (let d = from; d <= to; d++) if (dayInfo(d).special.includes(key)) s.add(isoFromDays(d));
    return s;
  };

  it.each<[SpecialDayKey, string]>([
    ["hanukkah", "Chanuka"],
    ["purim", "Purim"],
    ["shushan_purim", "Shushan Purim"],
    ["tu_bishvat", "Tu B'shvat"],
    ["lag_baomer", "Lag Ba'omer"],
    ["tu_bav", "Tu B'av"],
    ["tzom_gedalia", "Tzom Gedalia"],
    ["tevet_10", "10 of Teves"],
    ["taanit_esther", "Taanis Esther"],
    ["tzom_tammuz", "17 of Tamuz"],
    ["tisha_bav", "9 of Av"],
  ])("%s matches pyluach '%s'", (key, name) => {
    expect([...ourDays(key)].sort()).toEqual([...(byName.get(name) ?? [])].sort());
  });

  it("applies the Yom HaAtzmaut postponement rules", () => {
    // 5 Iyar on Monday → Tuesday; Friday → Thursday; Wednesday stays.
    expect(dayInfo(daysFromIso("2024-05-14")).special).toContain("yom_haatzmaut");
    expect(dayInfo(daysFromIso("2024-05-13")).special).toContain("yom_hazikaron");
    expect(dayInfo(daysFromIso("2025-05-01")).special).toContain("yom_haatzmaut");
    expect(dayInfo(daysFromIso("2023-04-26")).special).toContain("yom_haatzmaut");
    expect(dayInfo(daysFromIso("2026-04-22")).special).toContain("yom_haatzmaut");
  });

  it("separates distinction 1 (any special day) from distinction 2 (Yom Tov)", () => {
    const chanuka = daysFromIso("2026-12-10");
    expect(isYomTov(chanuka)).toBe(false);
    expect(isSpecialDay(chanuka)).toBe(true);
    expect(isSpecialDay(chanuka, new Set())).toBe(false);
    expect(isSpecialDay(daysFromIso("2026-09-21"), new Set())).toBe(true); // Yom Kippur always counts
  });

  it("finds three-day holy chains (V-24): Rosh Hashana Thu-Fri + Shabbat, 21-23.9.2028", () => {
    const chains = holyChains(daysFromIso("2028-01-01"), daysFromIso("2029-01-01"));
    const three = chains.filter((c) => c.length === 3).map((c) => isoFromDays(c.firstDay));
    expect(three).toContain("2028-09-21");
    expect(chains.every((c) => c.length >= 1 && c.length <= 3)).toBe(true);
  });
});
