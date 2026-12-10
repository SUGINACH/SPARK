import { strFromU8, unzipSync } from "fflate";
import { HttpError } from "../http/errors";

/** A cell as the workbook stores it: text, a number, a yes/no value, or nothing. */
export type CellValue = string | number | boolean | null;

export interface SheetData {
  name: string;
  /** Rows from the first (index 0 = row 1), cells from column A; missing cells are null. */
  rows: CellValue[][];
}

export interface ReadLimits {
  /** Largest uncompressed part of the workbook (a guard against zip bombs). */
  maxPartBytes: number;
  /** Most cells over all sheets. */
  maxCells: number;
}

export interface ReadOptions extends Partial<ReadLimits> {
  /**
   * Cells formatted as dates or times: their serial numbers ("serial", the default), or text in the form the
   * meter parser reads ("text": "31/12/2025", "14:15", "31/12/2025 14:15").
   */
  dates?: "serial" | "text";
}

const DEFAULT_LIMITS: ReadLimits = { maxPartBytes: 40 * 1024 * 1024, maxCells: 300_000 };

type TimeKind = "date" | "datetime" | "time";

/** Built-in number formats that show a date or a time (ECMA-376 §18.8.30, and the East Asian ones). */
const BUILT_IN_KIND: Record<number, TimeKind> = {
  14: "date",
  15: "date",
  16: "date",
  17: "date",
  18: "time",
  19: "time",
  20: "time",
  21: "time",
  22: "datetime",
  27: "date",
  28: "date",
  29: "date",
  30: "date",
  31: "date",
  32: "time",
  33: "time",
  34: "date",
  35: "date",
  36: "date",
  45: "time",
  46: "time",
  47: "time",
  50: "date",
  51: "date",
  52: "date",
  53: "date",
  54: "date",
  55: "date",
  56: "date",
  57: "date",
  58: "date",
};

/**
 * What a custom format code shows: a date, a time, both, or neither (a number). Quoted text, escaped
 * characters and bracketed parts (colours, locales, conditions) are ignored; only the first section counts.
 */
export function formatKind(code: string): TimeKind | null {
  const s = code
    .replace(/"[^"]*"/g, "")
    .replace(/\\./g, "")
    .replace(/_./g, "")
    .replace(/\[(?![hms]+\])[^\]]*\]/gi, "")
    .split(";")[0]!
    .toLowerCase();
  const time = /[hs]/.test(s) || /am\/pm|a\/p/.test(s);
  // "m" alone is a month; next to hours or seconds it is minutes
  const date = /[dy]/.test(s) || (/m/.test(s) && !time);
  if (date && time) return "datetime";
  if (date) return "date";
  if (time) return "time";
  return null;
}

const DAY_MS = 86_400_000;
const EPOCH_1900 = Date.UTC(1899, 11, 30);
const EPOCH_1904 = Date.UTC(1904, 0, 1);
const pad2 = (n: number) => String(n).padStart(2, "0");

/** An Excel serial date or time as text: "dd/mm/yyyy", "hh:mm" or both (a date with a time shows both). */
export function serialText(serial: number, kind: TimeKind, date1904 = false): string {
  let days = Math.floor(serial);
  let minutes = Math.round((serial - days) * 1440);
  if (minutes >= 1440) {
    days += 1;
    minutes -= 1440;
  }
  const time = `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
  if (kind === "time") return time;
  const d = new Date((date1904 ? EPOCH_1904 : EPOCH_1900) + days * DAY_MS);
  const date = `${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  return kind === "datetime" || minutes > 0 ? `${date} ${time}` : date;
}

/** Style index → date/time kind, from xl/styles.xml (cellXfs in order, with the workbook's own formats). */
function styleKinds(stylesXml: string): (TimeKind | null)[] {
  const custom = new Map<number, string>();
  for (const m of stylesXml.matchAll(/<numFmt\b([^>]*?)\/?>/g)) {
    const id = attr(m[1]!, "numFmtId");
    const code = attr(m[1]!, "formatCode");
    if (id !== null && code !== null) custom.set(Number(id), code);
  }
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] ?? "";
  const kinds: (TimeKind | null)[] = [];
  for (const m of xfs.matchAll(/<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g)) {
    const id = Number(attr(m[1]!, "numFmtId") ?? "0");
    const code = custom.get(id);
    kinds.push(code !== undefined ? formatKind(code) : (BUILT_IN_KIND[id] ?? null));
  }
  return kinds;
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** XML text with its five named entities and numeric references decoded. */
export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (_, e: string) => {
    if (e.startsWith("#x")) return String.fromCodePoint(parseInt(e.slice(2), 16));
    if (e.startsWith("#")) return String.fromCodePoint(parseInt(e.slice(1), 10));
    return ENTITY[e]!;
  });
}

const attr = (attrs: string, name: string): string | null => {
  const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs);
  return m ? decodeXml(m[1]!) : null;
};

/** Text of every <t> in a fragment, joined (a rich-text string is several runs). */
function textOf(fragment: string): string {
  let out = "";
  for (const m of fragment.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += decodeXml(m[1]!);
  return out;
}

/** "B12" → column 1 (zero-based) and row 12. */
function cellRef(ref: string): { col: number; row: number } | null {
  const m = /^([A-Z]{1,3})([0-9]{1,7})$/.exec(ref);
  if (!m) return null;
  let col = 0;
  for (const ch of m[1]!) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { col: col - 1, row: Number(m[2]) };
}

/**
 * Reads the cell values of an .xlsx workbook (Office Open XML): every sheet, in workbook order. Formulas
 * give their saved results; merges and visual styles are not read. Dates stay serial numbers unless
 * `dates: "text"` asks for them as text. Only the parts it needs are unpacked, each within a size limit.
 */
export function readXlsx(bytes: Uint8Array, options: ReadOptions = {}): SheetData[] {
  const { dates = "serial", ...limits } = options;
  const lim = { ...DEFAULT_LIMITS, ...limits };
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        const wanted =
          f.name === "xl/workbook.xml" ||
          f.name === "xl/_rels/workbook.xml.rels" ||
          f.name === "xl/sharedStrings.xml" ||
          (dates === "text" && f.name === "xl/styles.xml") ||
          /^xl\/worksheets\/[^/]+\.xml$/.test(f.name);
        if (wanted && f.originalSize > lim.maxPartBytes) {
          throw new HttpError(422, "FILE_TOO_LARGE", "The workbook is too large to read.");
        }
        return wanted;
      },
    });
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(422, "NOT_A_WORKBOOK", "The file is not an Excel workbook (.xlsx).");
  }
  const workbook = files["xl/workbook.xml"];
  if (!workbook) throw new HttpError(422, "NOT_A_WORKBOOK", "The file is not an Excel workbook (.xlsx).");

  // sheet names and where their parts are
  const rels = new Map<string, string>();
  const relsXml = files["xl/_rels/workbook.xml.rels"];
  if (relsXml) {
    for (const m of strFromU8(relsXml).matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
      const id = attr(m[1]!, "Id");
      const target = attr(m[1]!, "Target");
      if (id && target) rels.set(id, target.startsWith("/") ? target.slice(1) : `xl/${target}`);
    }
  }
  const workbookXml = strFromU8(workbook);
  const sheets: { name: string; path: string }[] = [];
  for (const m of workbookXml.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const name = attr(m[1]!, "name") ?? "";
    const rid = attr(m[1]!, "r:id");
    const path = (rid && rels.get(rid)) ?? `xl/worksheets/sheet${sheets.length + 1}.xml`;
    sheets.push({ name, path });
  }

  // dates and times as text: which styles show them, and the workbook's date system
  const date1904 = /<workbookPr\b[^>]*\bdate1904="(?:1|true)"/.test(workbookXml);
  const stylesXml = files["xl/styles.xml"];
  const kinds = dates === "text" && stylesXml ? styleKinds(strFromU8(stylesXml)) : [];

  const shared: string[] = [];
  const sst = files["xl/sharedStrings.xml"];
  if (sst) for (const m of strFromU8(sst).matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(textOf(m[1]!));

  let cells = 0;
  return sheets.map(({ name, path }) => {
    const part = files[path];
    const rows: CellValue[][] = [];
    if (!part) return { name, rows };
    const xml = strFromU8(part);
    let rowNumber = 0;
    for (const r of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const given = attr(r[1]!, "r");
      rowNumber = given ? Number(given) : rowNumber + 1;
      if (!r[2]) continue;
      let colIndex = -1;
      for (const c of r[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(c[1]!, "r");
        const at = ref ? cellRef(ref) : null;
        colIndex = at ? at.col : colIndex + 1;
        const row = at ? at.row : rowNumber;
        const type = attr(c[1]!, "t");
        const body = c[2] ?? "";
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let value: CellValue = null;
        if (type === "s") value = v !== undefined ? (shared[Number(v)] ?? null) : null;
        else if (type === "inlineStr") value = textOf(body);
        else if (type === "str") value = v !== undefined ? decodeXml(v) : null;
        else if (type === "b") value = v === "1";
        else if (type === "e") value = null;
        else if (v !== undefined) {
          const n = Number(v);
          value = Number.isFinite(n) ? n : decodeXml(v);
          const style = attr(c[1]!, "s");
          const kind = style !== null ? kinds[Number(style)] : undefined;
          if (kind && typeof value === "number" && value >= 0) value = serialText(value, kind, date1904);
        }
        if (value === null || value === "") continue;
        if (++cells > lim.maxCells) {
          throw new HttpError(422, "FILE_TOO_LARGE", "The workbook has too many cells to read.");
        }
        const line = (rows[row - 1] ??= []);
        line[colIndex] = value;
      }
    }
    // fill gaps so every row is an array, every missing cell null
    for (let i = 0; i < rows.length; i++) {
      const line = (rows[i] ??= []);
      for (let j = 0; j < line.length; j++) if (line[j] === undefined) line[j] = null;
    }
    return { name, rows };
  });
}
