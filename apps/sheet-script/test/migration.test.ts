import { describe, expect, it } from "vitest";
import { legacyPasswordHash, loadSheetScript, type Cell, type SheetScript } from "../harness";

/**
 * The first version's layout, with made-up rows in the shapes that version wrote: a phone that lost its
 * leading zero, totals as formatted text, JSON cells, an empty header column in the price list.
 */
const CUSTOMER_HEADERS = [
  "ID (מזהה)",
  "שם הלקוח",
  "כתובת",
  "איש קשר",
  "טלפון",
  "כותרת הפרויקט",
  "תאריך הצעה",
  "שטח גג",
  "טופס 4",
  'מכסה מחח"י',
  "מקורות חשמל (JSON)",
  "צרכנים (JSON)",
  "הספק פאנלים",
  "קיבולת אגירה",
  "מצברים",
  "ממירים",
  "פאנלים",
  "התקנה",
  "תוספות",
  "עלות מערכת",
  "חיסכון שנתי",
  "תשואה",
  "רווח מצטבר",
  "הערות ניתוח",
  "תמונות לקוח (JSON)",
  "רכיבי מערכת (JSON)",
  "כרטיסייה פעילה (אינדקס)",
  "עוצמת ממיר נדרשת",
  "נתוני חישוב גולמיים (JSON)",
  "נתוני צריכה מועשרים (JSON)",
  "המלצת גודל מערכת (JSON)",
  "נתוני ייצור מועשרים (JSON)",
];
const row = (values: Record<string, Cell>) => CUSTOMER_HEADERS.map((h) => values[h] ?? "");
const CATALOG_HEADERS = [
  "קטגוריה",
  "חברה",
  "דגם",
  "מחיר יחידה (₪)",
  "",
  "אחריות תפוקה",
  "תיאור טכני",
  "תמונות",
  "מידות",
  "הספק",
  "קיבולת",
  "מגבלת הכפלה",
  "מגבלת שרשור",
  "BMS כלול",
  "עוצמה",
  "היברידי",
  "התאמה למערכת",
  "קבוצת התאמה",
];
const item = (values: Record<string, Cell>) => CATALOG_HEADERS.map((h) => (h ? (values[h] ?? "") : ""));

function oldSheet(): SheetScript {
  const s = loadSheetScript();
  s.properties.set("BS_AUTH_PEPPER", "old-pepper");
  s.properties.set("BS_API_KEY", "11111111111111111111111111111111");
  s.book.tab("מחירון", [
    CATALOG_HEADERS,
    item({
      קטגוריה: "התקנה",
      חברה: "חברה בדויה",
      דגם: "התקנה בסיסית",
      "מחיר יחידה (₪)": 10000,
      "תיאור טכני": "התקנה כולל חיווט",
    }),
    item({
      קטגוריה: "ממירים",
      חברה: "יצרן בדוי ",
      דגם: "INV-20",
      "מחיר יחידה (₪)": 16949,
      עוצמה: 20,
      היברידי: "כן",
      "התאמה למערכת": "הכל",
      "קבוצת התאמה": "10, 99",
    }),
    item({
      קטגוריה: "מצברים",
      חברה: "יצרן בדוי",
      דגם: "BAT-16",
      "מחיר יחידה (₪)": 9000,
      קיבולת: 16,
      "מגבלת הכפלה": 4,
      "BMS כלול": "כן",
      "קבוצת התאמה": "10",
    }),
    item({
      קטגוריה: "פאנלים",
      חברה: "יצרן בדוי",
      דגם: "PV-550",
      "מחיר יחידה (₪)": 600,
      הספק: 550,
      מידות: "2278x1134x35",
      "אחריות תפוקה": 25,
      תמונות: "data:image/png;base64,AAAA",
    }),
    item({ קטגוריה: "כבלים", חברה: "יצרן בדוי", דגם: "כבל 6 ממ", "מחיר יחידה (₪)": 12 }),
    item({ קטגוריה: "תוספות" }),
  ]);
  s.book.tab("לקוחות ופרוייקטים", [
    CUSTOMER_HEADERS,
    row({
      "ID (מזהה)": "BS-2944",
      "שם הלקוח": "לקוח בדוי א",
      כתובת: "רחוב בדוי 1",
      טלפון: 505333115,
      "שטח גג": 100,
      "טופס 4": "Yes",
      "מקורות חשמל (JSON)": '[{"type":"חברת החשמל","days":["א"],"hours":[]}]',
      "הספק פאנלים": 17,
      "עלות מערכת": 3500,
      "חיסכון שנתי": "15,428₪",
      תשואה: "440.80%",
      "רווח מצטבר": "382,188₪",
      "הערות ניתוח": "גג רעפים",
      "רכיבי מערכת (JSON)": '[{"name":"רכיבי מערכת 1","panels":[{"model":"PV-550","qty":"30"}]}]',
      "כרטיסייה פעילה (אינדקס)": 0,
      "נתוני צריכה מועשרים (JSON)": '{"series":"AAAA"}',
    }),
    row({
      "ID (מזהה)": "BS-2048",
      "שם הלקוח": "לקוח בדוי ב",
      כתובת: "רחוב בדוי 2",
      טלפון: 25551234,
      "כותרת הפרויקט": "חווה בדויה",
      "טופס 4": "No",
      'מכסה מחח"י': 50,
    }),
    row({
      "ID (מזהה)": "BS-3001",
      "שם הלקוח": "לקוח בדוי א",
      כתובת: "רחוב בדוי 1",
      טלפון: "0505333115",
      "כותרת הפרויקט": "מחסן",
      "עלות מערכת": 254000,
      "חיסכון שנתי": "0₪",
      "רווח מצטבר": "-254,000₪",
    }),
    row({}),
  ]);
  s.book.tab("הגדרות", [
    ["מקורות חשמל", "צרכנים"],
    ["חברת החשמל", "תאורה"],
  ]);
  s.book.tab("פירוט הצעת מחיר", [
    ["מזהה לקוח (ID)", "מזהה הצעה (ID)", "פריט/דגם", "כמות", "מחיר יחידה (Auto)", 'סה"כ פריט'],
  ]);
  s.book.tab("המלצות ושיווק", [["שם הממליץ", "מוסד/תפקיד", "תוכן ההמלצה", "פעיל? (Yes/No)"]]);
  s.book.tab("משתמשים", [
    ["שם משתמש", "אימייל Google", "תפקיד", "salt", "hash", "פעיל", "נוצר"],
    [
      "ותיק",
      "",
      "editor",
      "salt-1",
      legacyPasswordHash("old-pepper", "salt-1", "סיסמה-ותיקה-1"),
      "כן",
      "2026-11-24T18:04:08.812Z",
    ],
  ]);
  return s;
}

describe("moving a sheet from the first version", () => {
  it("keeps the old tabs as a backup, and leaves users and testimonials alone", () => {
    const s = oldSheet();
    s.run("migrateFromV2_oneTime");
    expect(s.book.getSheets().map((t) => t.getName())).toEqual([
      "ישן - מחירון",
      "ישן - לקוחות ופרוייקטים",
      "ישן - הגדרות",
      "ישן - פירוט הצעת מחיר",
      "המלצות ושיווק",
      "משתמשים",
      "לקוחות",
      "פרויקטים",
      "חלופות",
      "הצעות",
      "פעילות",
      "פריטים",
      "הגדרות",
      "מכשירים",
      "דוח מעבר",
    ]);
    expect(s.book.getSheetByName("ישן - לקוחות ופרוייקטים")!.records()).toHaveLength(3);
    expect(s.properties.has("BS_API_KEY")).toBe(false);
    expect(() => s.run("migrateFromV2_oneTime")).toThrow(/כבר בוצע/);
  });

  it("splits each old row into a customer and a project, joining a customer who appears twice", () => {
    const s = oldSheet();
    expect(s.run("migrateFromV2_oneTime")).toEqual({
      customers: 2,
      projects: 3,
      designs: 2,
      items: 5,
      merged: 1,
      fixedPhones: 2,
    });
    const customers = s.book.getSheetByName("לקוחות")!.records();
    expect(
      customers.map((c) => [c["שם"], c["טלפון"], c["מזהה במערכת הקודמת"], c["סוג"], c['מקזז מע"מ']]),
    ).toEqual([
      ["לקוח בדוי א", "0505333115", "BS-2944", "", ""],
      ["לקוח בדוי ב", "025551234", "BS-2048", "", ""],
    ]);
    const projects = s.book.getSheetByName("פרויקטים")!.records();
    expect(projects.map((p) => [p["כותרת"], p["שלב"], p["מזהה לקוח"] === customers[0]!["מזהה"]])).toEqual([
      ["פרויקט לקוח בדוי א", "הצעה", true],
      ["חווה בדויה", "ליד", false],
      ["מחסן", "הצעה", true],
    ]);
    expect(projects[0]).toMatchObject({ 'שטח גג (מ"ר)': 100, "כתובת האתר": "רחוב בדוי 1", גרסה: 1 });
    expect(projects[0]!["הערות"]).toBe("גג רעפים\nטופס 4: כן");
    expect(projects[1]!["הערות"]).toBe('טופס 4: לא\nמכסה מחח"י: 50');
  });

  it("keeps the old totals as a summary, without guessing which return the old one was", () => {
    const s = oldSheet();
    s.run("migrateFromV2_oneTime");
    const designs = s.book.getSheetByName("חלופות")!.records();
    expect(designs).toHaveLength(2);
    expect(designs[0]).toMatchObject({
      שם: "חלופה מהמערכת הקודמת",
      סוג: "הערכה",
      'הספק סולארי (קוו"ט)': 17,
      'עלות לפני מע"מ (₪)': 3500,
      "ערך בשנה הראשונה (₪)": 15428,
      "רווח מצטבר (₪)": 382188,
      "תשואה פנימית (%)": "",
    });
    const details = JSON.parse(String(designs[0]!["פרטים (JSON)"]));
    expect(details).toEqual({
      source: "מערכת קודמת",
      legacyReturn: "440.80%",
      equipment: { name: "רכיבי מערכת 1", panels: [{ model: "PV-550", qty: "30" }] },
    });
    expect(designs[1]).toMatchObject({ "רווח מצטבר (₪)": -254000, "ערך בשנה הראשונה (₪)": 0 });
  });

  it("brings the price list over with prices before VAT and the specs it can read", () => {
    const s = oldSheet();
    s.run("migrateFromV2_oneTime");
    const items = s.book.getSheetByName("פריטים")!.records();
    expect(
      items.map((i) => [i["קטגוריה"], i["יצרן"], i["דגם"], i['מחיר לפני מע"מ (₪)'], i["יחידה"]]),
    ).toEqual([
      ["התקנה", "חברה בדויה", "התקנה בסיסית", 10000, "סכום כולל"],
      ["ממירים", "יצרן בדוי", "INV-20", 16949, "יחידה"],
      ["סוללות", "יצרן בדוי", "BAT-16", 9000, "יחידה"],
      ["פאנלים", "יצרן בדוי", "PV-550", 600, "יחידה"],
      ["תוספות", "יצרן בדוי", "כבל 6 ממ", 12, "יחידה"],
    ]);
    const spec = (i: number) => JSON.parse(String(items[i]!["מפרט (JSON)"]));
    expect(spec(1)).toEqual({
      acKw: 20,
      type: "hybrid",
      batteryGroups: ["10", "99"],
      legacy: { עוצמה: "20", היברידי: "כן", "התאמה למערכת": "הכל", "קבוצת התאמה": "10, 99" },
    });
    expect(spec(2)).toMatchObject({ nominalKwh: 16, maxParallel: 4, bmsIncluded: true, compatGroup: "10" });
    expect(spec(3)).toMatchObject({ powerW: 550, lengthMm: 2278, widthMm: 1134 });
    const report = s.book.getSheetByName("דוח מעבר")!.rows.map((r) => String(r[0]));
    expect(report.join("\n")).toContain("1 בקטגוריה לא מוכרת");
    expect(report.join("\n")).toContain("1 תמונות לא הועברו");
  });

  it("lets the first version's users sign in afterwards, and serves the moved rows", () => {
    const s = oldSheet();
    s.run("migrateFromV2_oneTime");
    const login = s.post({ action: "login", args: ["ותיק", "סיסמה-ותיקה-1"] });
    expect(login.ok).toBe(true);
    const token = (login.result as { token: string }).token;
    const pulled = s.post({ action: "pull", token, args: [{ tables: ["customers", "items"] }] }).result as {
      tables: {
        customers: { phone: string; legacyId: string }[];
        items: { category: string; specs: unknown }[];
      };
    };
    expect(pulled.tables.customers.map((c) => c.legacyId)).toEqual(["BS-2944", "BS-2048"]);
    expect(pulled.tables.items[3]).toMatchObject({ category: "panel", specs: { powerW: 550 } });
  });

  it("refuses a sheet without the first version's tabs", () => {
    const s = loadSheetScript();
    expect(() => s.run("migrateFromV2_oneTime")).toThrow(/setupV3_oneTime/);
  });
});
