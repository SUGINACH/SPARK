import { HttpError } from "../http/errors";
import { readXlsx, serialText, type CellValue, type SheetData } from "./xlsx-read";

/**
 * Meter files saved as Excel workbooks (F-05): the sheet with the readings, as rows of text in the form the
 * meter parser reads. Dates and times come from the cells' formats; numbers are written with a decimal
 * point, so a workbook never raises the comma-or-point question unless its numbers were typed as text.
 */

export interface MeterSheet {
  /** The sheet the readings were taken from. */
  sheet: string;
  rows: string[][];
  /** Some cells hold numbers typed as text with a decimal comma: the parser must decide (or ask) the format. */
  textNumbers: boolean;
}

/** A workbook of three years of 15-minute readings from two meters is well inside these. */
const LIMITS = { maxPartBytes: 120 * 1024 * 1024, maxCells: 1_500_000 };
const IEC_HEADER = "קוד ומספר מונה";
const COMMA_NUMBER = /^\s*-?\d{1,3}(?:\.\d{3})*,\d+\s*$|^\s*-?\d+,\d+\s*$/;

function numberText(n: number): string {
  // String() writes exponents only below 1e-6; such a reading is zero for every purpose here
  return Math.abs(n) < 1e-6 ? "0" : String(n);
}

function cellText(v: CellValue): string {
  if (v === null || typeof v === "boolean") return "";
  return typeof v === "number" ? numberText(v) : v;
}

function headerRow(rows: CellValue[][]): number {
  for (let i = 0; i < Math.min(rows.length, 200); i++) {
    const first = rows[i]?.[0];
    if (typeof first === "string" && first.includes(IEC_HEADER)) return i;
  }
  return -1;
}

const filled = (rows: CellValue[][]) =>
  rows.reduce((n, r) => n + (r.some((c) => c !== null && c !== "") ? 1 : 0), 0);

/** The sheet with the IEC header, or else the one with the most filled rows. */
function pickSheet(sheets: SheetData[]): SheetData | null {
  const iec = sheets.find((s) => headerRow(s.rows) >= 0);
  if (iec) return iec;
  let best: SheetData | null = null;
  let bestRows = 0;
  for (const s of sheets) {
    const n = filled(s.rows);
    if (n > bestRows) {
      best = s;
      bestRows = n;
    }
  }
  return best;
}

/**
 * Reads the meter sheet of a workbook. In the IEC layout, a date or time column whose cells lost their
 * format (serial numbers in "General") is still read as dates and times.
 */
export function meterRowsFromXlsx(bytes: Uint8Array): MeterSheet {
  const sheets = readXlsx(bytes, { ...LIMITS, dates: "text" });
  const sheet = pickSheet(sheets);
  if (!sheet) throw new HttpError(422, "NO_DATA", "The workbook has no readings.");

  const header = headerRow(sheet.rows);
  let dateCol = -1;
  let timeCol = -1;
  if (header >= 0) {
    const names = (sheet.rows[header] ?? []).map((c) => (typeof c === "string" ? c : ""));
    dateCol = names.findIndex((h) => /תאריך/.test(h));
    timeCol = names.findIndex((h) => /שעה|שעת/.test(h));
  }

  let textNumbers = false;
  const rows = sheet.rows.map((row, i) =>
    row.map((cell, j) => {
      if (i > header && header >= 0 && typeof cell === "number") {
        // serial dates without a date format (1954 to 2119), and times as fractions of a day
        if (j === dateCol && cell >= 20_000 && cell < 80_000) return serialText(cell, "date");
        if (j === timeCol && cell >= 0 && cell < 1) return serialText(cell, "time");
      }
      if (typeof cell === "string" && COMMA_NUMBER.test(cell)) textNumbers = true;
      return cellText(cell);
    }),
  );
  return { sheet: sheet.name, rows, textNumbers };
}
