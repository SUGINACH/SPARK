import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildXlsx } from "../src/export/xlsx";
import { HttpError } from "../src/http/errors";
import { decodeXml, readXlsx } from "../src/import/xlsx-read";

/** A workbook as Excel saves one: shared strings, sparse cells, a formula, a boolean, an error. */
function excelLike(): Uint8Array {
  const files = {
    "[Content_Types].xml": strToU8("<Types/>"),
    "xl/workbook.xml": strToU8(
      `<workbook xmlns:r="r"><sheets><sheet name="פאנלים" sheetId="1" r:id="rId1"/><sheet name="Notes &amp; more" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      `<Relationships><Relationship Id="rId1" Type="ws" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="ws" Target="/xl/worksheets/other.xml"/></Relationships>`,
    ),
    "xl/sharedStrings.xml": strToU8(
      `<sst><si><t>יצרן</t></si><si><r><rPr><b/></rPr><t>דג</t></r><r><t xml:space="preserve">ם</t></r></si><si><t>A &lt;B&gt; &#x5D0;</t></si></sst>`,
    ),
    "xl/worksheets/sheet1.xml": strToU8(
      `<worksheet><cols><col min="1" max="1"/></cols><sheetData>` +
        `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>` +
        `<row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3"><v>455</v></c><c r="C3"><f>B3*2</f><v>910</v></c>` +
        `<c r="D3" t="b"><v>1</v></c><c r="E3" t="e"><v>#DIV/0!</v></c><c r="F3" t="str"><f>A3</f><v>x</v></c>` +
        `<c r="G3" s="4"/></row><row r="4"/></sheetData></worksheet>`,
    ),
    "xl/worksheets/other.xml": strToU8(
      `<worksheet><sheetData><row><c t="inlineStr"><is><t>first</t></is></c><c><v>0.215</v></c></row></sheetData></worksheet>`,
    ),
  };
  return zipSync(files);
}

describe("readXlsx", () => {
  it("reads shared and inline strings, numbers, formulas' results, booleans and gaps", () => {
    const [a, b] = readXlsx(excelLike());
    expect(a!.name).toBe("פאנלים");
    expect(a!.rows).toEqual([["יצרן", null, "דגם"], [], ["A <B> א", 455, 910, true, null, "x"]]);
    expect(b).toEqual({ name: "Notes & more", rows: [["first", 0.215]] });
  });

  it("reads back what the exports write", () => {
    const bytes = buildXlsx([
      {
        name: "גיליון",
        title: "כותרת",
        notes: ["הערה"],
        columns: [{ header: "שם" }, { header: "סכום", style: "ils2" }],
        rows: [
          ["ראשון", 12.5],
          ["שני & <שלישי>", null],
        ],
      },
    ]);
    const [s] = readXlsx(bytes);
    expect(s!.rows.filter((r) => r.length > 0)).toEqual([
      ["כותרת"],
      ["הערה"],
      ["שם", "סכום"],
      ["ראשון", 12.5],
      ["שני & <שלישי>"],
    ]);
  });

  it("refuses files that are not workbooks, or too large to read", () => {
    const err = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return e instanceof HttpError ? e.code : String(e);
      }
      return "no error";
    };
    expect(err(() => readXlsx(strToU8("name,value\n")))).toBe("NOT_A_WORKBOOK");
    expect(err(() => readXlsx(zipSync({ "a.txt": strToU8("x") })))).toBe("NOT_A_WORKBOOK");
    expect(err(() => readXlsx(excelLike(), { maxPartBytes: 100 }))).toBe("FILE_TOO_LARGE");
    expect(err(() => readXlsx(excelLike(), { maxCells: 3 }))).toBe("FILE_TOO_LARGE");
    // 20 MB of zeros packs into a few kB; the declared size is what the guard checks
    const bomb = zipSync({
      "xl/workbook.xml": strToU8("<workbook/>"),
      "xl/sharedStrings.xml": new Uint8Array(20 * 1024 * 1024),
    });
    expect(bomb.length).toBeLessThan(100_000);
    expect(err(() => readXlsx(bomb, { maxPartBytes: 1024 * 1024 }))).toBe("FILE_TOO_LARGE");
  });

  it("decodes XML entities", () => {
    expect(decodeXml("&amp;&lt;&gt;&quot;&apos;&#65;&#x5D1;")).toBe(`&<>"'Aב`);
  });
});
