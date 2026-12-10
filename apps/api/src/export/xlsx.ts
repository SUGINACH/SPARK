import { strToU8, zipSync } from "fflate";

/**
 * A small Office Open XML (XLSX) writer for the exports (F-07): right-to-left sheets, a frozen header row,
 * filters, column widths, number formats, merged cells, grouped rows (an outline that folds) and colour
 * scales. Strings are written inline; dates are Excel serial numbers so they sort and filter as dates. No
 * reading, no formulas.
 */

export type StyleName =
  | "text"
  | "int"
  | "dec1"
  | "dec2"
  | "ils"
  | "ils2"
  | "pct"
  | "date"
  | "datetime"
  | "header"
  | "title"
  | "label"
  | "note"
  /** A label merged down a group of rows (year, season, day): at the top of its cells. */
  | "group"
  | "groupDate"
  /** A subtotal row: bold on a light fill. */
  | "total"
  | "totalDec2"
  | "totalIls2"
  | "dec4";

/** A local wall-clock time: epoch milliseconds whose UTC fields are the local date and time. */
export interface WallTime {
  wall: number;
}

export type Scalar = string | number | null | undefined | WallTime;
export type Cell = Scalar | { v: Scalar; s: StyleName };

export interface Column {
  header: string;
  /** Width in characters. */
  width?: number;
  /** Style of the column's data cells (default: by value type). */
  style?: StyleName;
}

export interface SheetSpec {
  /** At most 31 characters, without []:*?/\ (checked). */
  name: string;
  title?: string;
  /** Lines under the title (sources, assumptions, what an estimate means). */
  notes?: string[];
  columns: Column[];
  rows: Cell[][];
  /** Data columns (0-based) shaded from their minimum to their maximum, one hue light to dark. */
  colorScale?: number[];
  /** Filters on the header row (default: when there are data rows). */
  filter?: boolean;
  /** Cells merged in the data area: `row` counts data rows from 0, `col` columns from 0. */
  merges?: { row: number; col: number; rows?: number; cols?: number }[];
  /** Outline level of each data row (0 or missing: not grouped), with the summary row below its group. */
  outline?: number[];
}

const STYLE_INDEX: Record<StyleName, number> = {
  text: 0,
  header: 1,
  int: 2,
  dec1: 3,
  dec2: 4,
  ils: 5,
  ils2: 6,
  pct: 7,
  date: 8,
  datetime: 9,
  title: 10,
  label: 11,
  note: 12,
  group: 13,
  groupDate: 14,
  total: 15,
  totalDec2: 16,
  totalIls2: 17,
  dec4: 18,
};

const FONT = '<name val="Tahoma"/><family val="2"/><charset val="177"/>';

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="7">
<numFmt numFmtId="164" formatCode="#,##0 &quot;₪&quot;;-#,##0 &quot;₪&quot;"/>
<numFmt numFmtId="165" formatCode="#,##0.00 &quot;₪&quot;;-#,##0.00 &quot;₪&quot;"/>
<numFmt numFmtId="166" formatCode="0.0%"/>
<numFmt numFmtId="167" formatCode="dd/mm/yyyy"/>
<numFmt numFmtId="168" formatCode="dd/mm/yyyy hh:mm"/>
<numFmt numFmtId="169" formatCode="#,##0.0"/>
<numFmt numFmtId="170" formatCode="#,##0.0000"/>
</numFmts>
<fonts count="4">
<font><sz val="10"/>${FONT}</font>
<font><b/><sz val="10"/>${FONT}</font>
<font><b/><sz val="13"/>${FONT}</font>
<font><sz val="9"/><color rgb="FF5B6B7C"/>${FONT}</font>
</fonts>
<fills count="3">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE4EBF2"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left/><right/><top/><bottom style="thin"><color rgb="FFB8C3CF"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="19">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="169" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="167" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="168" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="167" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="4" fontId="1" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="165" fontId="1" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="170" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/** Excel's column letters: 0 → A, 25 → Z, 26 → AA. */
export function columnName(index: number): string {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Text that XML 1.0 can hold, escaped; Excel's cell limit is 32,767 characters. */
function xmlText(s: string): string {
  return (
    s
      .slice(0, 32_767)
      // the bidi isolates the interface puts around numbers: a cell is its own paragraph and needs none
      .replace(/[\u2066-\u2069]/g, "")
      // eslint-disable-next-line no-control-regex -- characters XML 1.0 cannot hold are removed
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
      .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
  );
}

/** Days since 1899-12-30 (Excel's serial date) for a wall-clock time. */
export function excelSerial(t: WallTime): number {
  return t.wall / 86_400_000 + 25_569;
}

const isWall = (v: unknown): v is WallTime => typeof v === "object" && v !== null && "wall" in v;

function cellXml(ref: string, cell: Cell, columnStyle: StyleName | undefined): string {
  const explicit = typeof cell === "object" && cell !== null && "s" in cell;
  const v = explicit ? (cell as { v: Scalar }).v : (cell as Scalar);
  const style = explicit ? (cell as { s: StyleName }).s : columnStyle;
  if (v === null || v === undefined || v === "") {
    return style && style !== "text" ? `<c r="${ref}" s="${STYLE_INDEX[style]}"/>` : "";
  }
  if (isWall(v)) {
    const s =
      STYLE_INDEX[style === "date" || style === "datetime" || style === "groupDate" ? style : "datetime"];
    return `<c r="${ref}" s="${s}"><v>${excelSerial(v)}</v></c>`;
  }
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return "";
    const s = style && style !== "text" ? STYLE_INDEX[style] : 0;
    return `<c r="${ref}"${s ? ` s="${s}"` : ""}><v>${v}</v></c>`;
  }
  const s =
    style === "header" ||
    style === "title" ||
    style === "label" ||
    style === "note" ||
    style === "group" ||
    style === "total"
      ? STYLE_INDEX[style]
      : 0;
  return `<c r="${ref}" t="inlineStr"${s ? ` s="${s}"` : ""}><is><t xml:space="preserve">${xmlText(v)}</t></is></c>`;
}

interface BuiltSheet {
  xml: string;
  /** The header-and-data range with filters, for the workbook's hidden name. */
  filterRange: string | null;
}

function sheetXml(spec: SheetSpec): BuiltSheet {
  const ncols = Math.max(1, spec.columns.length);
  const last = columnName(ncols - 1);
  const rows: string[] = [];
  const merges: string[] = [];
  let r = 0;
  const row = (cells: string, height?: number, level = 0) => {
    r++;
    rows.push(
      `<row r="${r}"${height ? ` ht="${height}" customHeight="1"` : ""}${level ? ` outlineLevel="${level}"` : ""}>${cells}</row>`,
    );
  };
  if (spec.title) {
    row(cellXml(`A${r + 1}`, { v: spec.title, s: "title" }, undefined), 22);
    if (ncols > 1) merges.push(`A${r}:${last}${r}`);
  }
  for (const note of spec.notes ?? []) {
    row(cellXml(`A${r + 1}`, { v: note, s: "note" }, undefined), note.length > 120 ? 30 : undefined);
    if (ncols > 1) merges.push(`A${r}:${last}${r}`);
  }
  if (spec.title || spec.notes?.length) row("");
  const headerRow = r + 1;
  row(
    spec.columns
      .map((c, i) => cellXml(`${columnName(i)}${headerRow}`, { v: c.header, s: "header" }, undefined))
      .join(""),
    30,
  );
  spec.rows.forEach((data, k) => {
    const at = r + 1;
    row(
      data.map((cell, i) => cellXml(`${columnName(i)}${at}`, cell, spec.columns[i]?.style)).join(""),
      undefined,
      Math.min(7, Math.max(0, spec.outline?.[k] ?? 0)),
    );
  });
  for (const m of spec.merges ?? []) {
    const top = headerRow + 1 + m.row;
    const bottom = top + (m.rows ?? 1) - 1;
    const right = m.col + (m.cols ?? 1) - 1;
    if (bottom > top || right > m.col)
      merges.push(`${columnName(m.col)}${top}:${columnName(right)}${bottom}`);
  }
  const outlineLevel = Math.min(
    7,
    (spec.outline ?? []).reduce((a, b) => Math.max(a, b), 0),
  );
  const lastRow = r;
  const hasData = lastRow > headerRow;
  const filter = (spec.filter ?? true) && hasData;
  const filterRange = filter ? `A${headerRow}:${last}${lastRow}` : null;

  // a column's number format is also its default, so what is typed into it later reads the same way
  const cols = spec.columns
    .map((c, i) => {
      const style = c.style && c.style !== "text" ? ` style="${STYLE_INDEX[c.style]}"` : "";
      return `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? 14}"${style} customWidth="1"/>`;
    })
    .join("");
  const cf = hasData
    ? (spec.colorScale ?? [])
        .map(
          (ci, k) =>
            `<conditionalFormatting sqref="${columnName(ci)}${headerRow + 1}:${columnName(ci)}${lastRow}">` +
            `<cfRule type="colorScale" priority="${k + 1}"><colorScale><cfvo type="min"/><cfvo type="max"/>` +
            `<color rgb="FFF4F8FC"/><color rgb="FF7FA7D9"/></colorScale></cfRule></conditionalFormatting>`,
        )
        .join("")
    : "";
  const xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    (outlineLevel ? `<sheetPr><outlinePr summaryBelow="1" summaryRight="1"/></sheetPr>` : "") +
    `<dimension ref="A1:${last}${Math.max(1, lastRow)}"/>` +
    `<sheetViews><sheetView rightToLeft="1" workbookViewId="0">` +
    (hasData
      ? `<pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/>`
      : "") +
    `</sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"${outlineLevel ? ` outlineLevelRow="${outlineLevel}"` : ""}/>` +
    (cols ? `<cols>${cols}</cols>` : "") +
    `<sheetData>${rows.join("")}</sheetData>` +
    (filterRange ? `<autoFilter ref="${filterRange}"/>` : "") +
    (merges.length
      ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>`
      : "") +
    cf +
    `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>` +
    `</worksheet>`;
  return { xml, filterRange };
}

const INVALID_NAME = /[[\]:*?/\\]/;

export function buildXlsx(sheets: SheetSpec[]): Uint8Array {
  if (sheets.length === 0) throw new Error("A workbook needs at least one sheet.");
  const names = new Set<string>();
  for (const s of sheets) {
    if (!s.name || s.name.length > 31 || INVALID_NAME.test(s.name) || names.has(s.name)) {
      throw new Error(`Invalid or repeated sheet name: ${s.name}`);
    }
    names.add(s.name);
  }
  const built = sheets.map(sheetXml);
  const files: Record<string, Uint8Array> = {};
  const add = (path: string, xml: string) => (files[path] = strToU8(xml));
  add(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      sheets
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join("") +
      `</Types>`,
  );
  add(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`,
  );
  const definedNames = built
    .map((b, i) =>
      b.filterRange
        ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${sheets[i]!.name.replace(/'/g, "''")}'!${b.filterRange.replace(/([A-Z]+)(\d+)/g, "$$$1$$$2")}</definedName>`
        : "",
    )
    .join("");
  add(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<bookViews><workbookView/></bookViews><sheets>` +
      sheets
        .map((s, i) => `<sheet name="${xmlText(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join("") +
      `</sheets>` +
      (definedNames ? `<definedNames>${definedNames}</definedNames>` : "") +
      `</workbook>`,
  );
  add(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      sheets
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join("") +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `</Relationships>`,
  );
  add("xl/styles.xml", STYLES);
  built.forEach((b, i) => add(`xl/worksheets/sheet${i + 1}.xml`, b.xml));
  return zipSync(files, { level: 6 });
}

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Content-Disposition for a download whose name may be Hebrew (RFC 6266 / 5987). */
export function attachment(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
