import { strFromU8, unzipSync } from "fflate";
import { buildHourContext, RetailPlan, retailPrices, TimeZone } from "@spark/engine";
import { createTranslator } from "@spark/i18n";
import { israelRegulation } from "@spark/regulation";
import { describe, expect, it } from "vitest";
import { overviewSheet } from "../src/export/meter-workbook";
import { buildXlsx, type Cell } from "../src/export/xlsx";

const he = createTranslator("he");
const reg = israelRegulation();
const tz = TimeZone.of(reg.timezone);

/** Two days around New Year (both in winter), one reading of 1 kWh an hour, with one hour missing. */
function overview() {
  // local midnight of 31 December 2024 is 22:00 UTC the day before
  const startHour = Date.UTC(2024, 11, 30, 22) / 3_600_000;
  const grid = { startHour, length: 48 };
  const ctx = buildHourContext(grid, tz, reg, { assumeNearest: true });
  const values = new Float64Array(48).fill(1);
  values[30] = Number.NaN;
  const prices = retailPrices(ctx, RetailPlan.parse({ kind: "tou", voltage: "LV" }), reg, {
    assumeNearest: true,
  }).ilsPerKwh;
  const labels = {
    hebrewOf: () => "תאריך עברי",
    weekday: (w: number) => `יום ${w}`,
    season: (s: number) => `עונה ${s}`,
    period: (p: number) => (p ? "פסגה" : "שפל"),
  };
  const sheet = overviewSheet(he, { name: "בדיקה", ctx, load: { ...grid, values }, prices }, labels);
  return { sheet, prices, ctx };
}

const value = (c: Cell | undefined) => (c !== null && typeof c === "object" && "v" in c ? c.v : c);

describe("overview table", () => {
  it("closes each day, season and year with a total row, in an outline that folds", () => {
    const { sheet } = overview();
    // 24 hours, then the day, season and year totals, twice
    expect(sheet.rows).toHaveLength(2 * (24 + 3));
    const levels = [...Array(24).fill(3), 2, 1, 0];
    expect(sheet.outline).toEqual([...levels, ...levels]);
    expect(value(sheet.rows[24]![2])).toBe("סה״כ 31/12/2024");
    expect(value(sheet.rows[25]![1])).toBe("סה״כ עונה 0 2024");
    expect(value(sheet.rows[26]![0])).toBe("סה״כ 2024");
    expect(value(sheet.rows[53]![0])).toBe("סה״כ 2025");
  });

  it("merges each label down its rows and each total label across to the period column", () => {
    const { sheet } = overview();
    const merges = sheet.merges!;
    // the year down its hours, day total and season total; the season down its hours and day total
    expect(merges).toContainEqual({ row: 0, col: 0, rows: 26 });
    expect(merges).toContainEqual({ row: 0, col: 1, rows: 25 });
    for (const col of [2, 3, 4]) expect(merges).toContainEqual({ row: 0, col, rows: 24 });
    expect(merges).toContainEqual({ row: 24, col: 2, cols: 5 });
    expect(merges).toContainEqual({ row: 26, col: 0, cols: 7 });
    expect(merges).toContainEqual({ row: 27, col: 0, rows: 26 });
  });

  it("splits each hour into peak or off-peak, and the totals add up without the missing hour", () => {
    const { sheet, prices, ctx } = overview();
    let peak = 0;
    let off = 0;
    let cost = 0;
    for (let i = 24; i < 48; i++) {
      if (i === 30) continue;
      if (ctx.peak[i]) peak += 1;
      else off += 1;
      cost += prices[i]!;
    }
    const hourRow = sheet.rows[27 + 6]!; // 06:00 on 1 January: the missing reading
    expect(value(hourRow[7])).toBeNull();
    expect(value(hourRow[8])).toBeNull();
    expect(value(hourRow[10])).toBeNull();
    const dayTotal = sheet.rows[27 + 24]!;
    expect(value(dayTotal[7])).toBeCloseTo(peak, 9);
    expect(value(dayTotal[8])).toBeCloseTo(off, 9);
    expect(value(dayTotal[10])).toBeCloseTo(cost, 9);
    expect(value(sheet.rows[53]![8] as Cell)).toBeCloseTo(off, 9);
    // every hour shows its value in exactly one of the two columns
    for (let i = 0; i < 24; i++) {
      const r = sheet.rows[i]!;
      expect([value(r[7]), value(r[8])].filter((v) => v !== null)).toHaveLength(1);
    }
  });

  it("writes the merges and the outline into the sheet", () => {
    const { sheet } = overview();
    const xml = strFromU8(unzipSync(buildXlsx([sheet]))["xl/worksheets/sheet1.xml"]!);
    // the data starts under a title, a note, a gap and the header: row 5
    expect(xml).toContain('<mergeCell ref="A5:A30"/>');
    expect(xml).toContain('<mergeCell ref="C5:C28"/>');
    expect(xml).toContain('<mergeCell ref="C29:G29"/>');
    expect(xml).toContain('<row r="5" outlineLevel="3">');
    expect(xml).toContain('<row r="29" outlineLevel="2">');
    expect(xml).toContain('<sheetFormatPr defaultRowHeight="15" outlineLevelRow="3"/>');
    expect(xml.indexOf("<sheetPr>")).toBeLessThan(xml.indexOf("<dimension "));
    expect(xml).not.toContain("<autoFilter ");
  });
});
