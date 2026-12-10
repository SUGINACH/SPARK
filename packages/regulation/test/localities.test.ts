import { describe, expect, it } from "vitest";
import { israelLocalities, normalizeHebrew } from "../src/index";

// Cases ported from the prototype's tools/tests/cities_test.js
const cases: [string, string][] = [
  ["רחוב הרצל 12, תל אביב", "תל אביב-יפו"],
  ["הרצל 12 תל-אביב-יפו", "תל אביב-יפו"],
  ["דרך חברון 5 ירושלים", "ירושלים"],
  ["בן גוריון 3, באר-שבע", "באר שבע"],
  ["שדרות ירושלים 10, חולון", "חולון"],
  ["רחוב ירושלים 10, חולון", "חולון"],
  ["חולון, רחוב ירושלים 10", "חולון"],
  ["הנשיא 4 קרית גת", "קריית גת"],
  ["הנשיא 4, קריית גת", "קריית גת"],
  ["יוסף 3, גבעת שמואל", "גבעת שמואל"],
  ["הגפן 5 נצרת עילית", "נוף הגליל"],
  ["הגפן 5, נצרת", "נצרת"],
  ["רח׳ הגפן 5 בירושלים", "ירושלים"],
  ["אלנבי 1, פתח תקוה", "פתח תקווה"],
  ['ויצמן 7 פ"ת', "פתח תקווה"],
  ["הבנים 2, מודיעין-מכבים-רעות", "מודיעין-מכבים-רעות"],
  ["מודיעין עילית 3", "מודיעין עילית"],
  ["הרצל 1 טירת כרמל", "טירת כרמל"],
  ["המייסדים 4, אור יהודה", "אור יהודה"],
  ["המייסדים 4, יהוד", "יהוד-מונוסון"],
  ["הים 3 אילת", "אילת"],
  ['ראשל"צ, הרצל 8', "ראשון לציון"],
  ["כפר סבא 4430000", "כפר סבא"],
  ["הסביונים 8, ראש העין", "ראש העין"],
  ["הדקל 1, באר יעקב", "באר יעקב"],
  ["הרימון 9, קריית אתא", "קריית אתא"],
  ["הרימון 9 קרית אתא", "קריית אתא"],
];

describe("locality matching", () => {
  const idx = israelLocalities();

  it.each(cases)("%s → %s", (address, expected) => {
    expect(idx.matchAddress(address)?.name).toBe(expected);
  });

  it.each(["רחוב ירושלים 7", "שדרות תל אביב 3", "Herzl 5, Tel Aviv", "", "רחוב הגפן 5"])(
    "does not invent a locality for %s",
    (address) => {
      expect(idx.matchAddress(address)).toBeNull();
    },
  );

  it("handles null and undefined", () => {
    expect(idx.matchAddress(null)).toBeNull();
    expect(idx.matchAddress(undefined)).toBeNull();
  });

  it("has 103 unique localities inside Israel's bounding box", () => {
    const names = new Set<string>();
    for (const l of idx.all) {
      expect(l.lat).toBeGreaterThan(29);
      expect(l.lat).toBeLessThan(34);
      expect(l.lon).toBeGreaterThan(34);
      expect(l.lon).toBeLessThan(36.5);
      expect(names.has(l.name)).toBe(false);
      names.add(l.name);
    }
    expect(names.size).toBe(103);
  });

  it("finds by name or alias", () => {
    expect(idx.byName("תא")?.name).toBe("תל אביב-יפו");
    expect(idx.byName("ירושלים")?.lat).toBe(31.7683);
  });

  it("normalises niqqud, quotes and spelling variants", () => {
    expect(normalizeHebrew("קִרְיַת-גַּת")).toBe("קריית גת");
    expect(normalizeHebrew('פ"ת')).toBe("פת");
  });
});
