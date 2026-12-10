import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { attachment, buildXlsx, columnName, excelSerial } from "../src/export/xlsx";

const read = (bytes: Uint8Array) => {
  const files = unzipSync(bytes);
  return (path: string) => strFromU8(files[path]!);
};

describe("xlsx writer", () => {
  it("names columns like Excel", () => {
    expect([0, 25, 26, 27, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "AB", "ZZ", "AAA"]);
  });

  it("dates are Excel serial numbers of the local wall time", () => {
    expect(excelSerial({ wall: Date.UTC(1970, 0, 1) })).toBe(25_569);
    expect(excelSerial({ wall: Date.UTC(2026, 11, 10, 18) })).toBeCloseTo(46_366.75, 9);
  });

  it("writes a right-to-left sheet with a title, frozen header, filters, formats and a colour scale", () => {
    const file = read(
      buildXlsx([
        {
          name: "שעתי",
          title: 'קובץ "ראשי" & <בדיקה>',
          notes: ["הערה"],
          columns: [
            { header: "מועד", style: "datetime" },
            { header: "צריכה", style: "dec2" },
            { header: "עלות", style: "ils2" },
          ],
          rows: [
            [{ wall: Date.UTC(2026, 0, 1, 17) }, 12.5, 6.25],
            [{ wall: Date.UTC(2026, 0, 1, 18) }, null, Number.NaN],
          ],
          colorScale: [1],
        },
        { name: "סיכום", columns: [{ header: "מדד" }], rows: [], filter: false },
      ]),
    );
    const types = file("[Content_Types].xml");
    expect(types).toContain("/xl/worksheets/sheet2.xml");
    const wb = file("xl/workbook.xml");
    expect(wb).toContain('<sheet name="שעתי" sheetId="1" r:id="rId1"/>');
    // the filter range is a hidden defined name too, as Excel writes it
    expect(wb).toContain(
      `<definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'שעתי'!$A$4:$C$6</definedName>`,
    );
    const sheet = file("xl/worksheets/sheet1.xml");
    expect(sheet).toContain(
      '<sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="4" topLeftCell="A5"',
    );
    expect(sheet).toContain("קובץ &quot;ראשי&quot; &amp; &lt;בדיקה&gt;");
    expect(sheet).toContain('<mergeCell ref="A1:C1"/>');
    expect(sheet).toContain('<autoFilter ref="A4:C6"/>');
    expect(sheet).toContain('<c r="B5" s="4"><v>12.5</v></c>');
    expect(sheet).toMatch(/<c r="A5" s="9"><v>46023\.708333/);
    // empty and non-finite numbers leave the cell empty but styled
    expect(sheet).toContain('<c r="B6" s="4"/>');
    expect(sheet).not.toContain("NaN");
    expect(sheet).toContain('<conditionalFormatting sqref="B5:B6"><cfRule type="colorScale"');
    const second = file("xl/worksheets/sheet2.xml");
    expect(second).not.toContain("autoFilter");
    expect(second).not.toContain("<pane");
    expect(file("xl/styles.xml")).toContain('formatCode="#,##0 &quot;₪&quot;;-#,##0 &quot;₪&quot;"');
  });

  it("drops characters XML cannot hold and refuses bad sheet names", () => {
    const sheet = read(
      buildXlsx([{ name: "א", columns: [{ header: "a\u0001b\uD800c\u2068\u2069" }], rows: [] }]),
    )("xl/worksheets/sheet1.xml");
    expect(sheet).toContain(">abc</t>");
    expect(() => buildXlsx([{ name: "a/b", columns: [], rows: [] }])).toThrow(/sheet name/);
    expect(() => buildXlsx([{ name: "x".repeat(32), columns: [], rows: [] }])).toThrow(/sheet name/);
    expect(() =>
      buildXlsx([
        { name: "a", columns: [], rows: [] },
        { name: "a", columns: [], rows: [] },
      ]),
    ).toThrow(/repeated/);
    expect(() => buildXlsx([])).toThrow(/at least one sheet/);
  });

  it("names a Hebrew download for every browser", () => {
    expect(attachment("תכנון א.xlsx")).toBe(
      `attachment; filename="_____ _.xlsx"; filename*=UTF-8''${encodeURIComponent("תכנון א.xlsx")}`,
    );
  });
});
