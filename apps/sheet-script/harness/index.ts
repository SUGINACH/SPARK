import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

/**
 * Runs the sheet's Apps Script (Code.gs) in Node, against an in-memory spreadsheet that behaves like
 * Google Sheets where it matters to the script: a leading apostrophe keeps a value as text and is not
 * read back, while a bare string that looks like a number, a date or a formula is converted the way Sheets
 * converts it (so a test sees a lost leading zero or an injected formula). Also caches with expiry, script
 * properties, a script lock, HMAC and base64 as Apps Script returns them (signed bytes), and a clock.
 */

// (a browser-like test environment gives no file: URL for the module, but still its folder)
const here = import.meta.dirname ?? dirname(fileURLToPath(import.meta.url));
export const CODE_PATH = join(here, "..", "Code.gs");

/** A formula that a bare "=..." string turned into (the script must never produce one). */
export interface Formula {
  formula: string;
}
export type Cell = string | number | boolean | Date | Formula;

const RealDate = Date;

/** What Sheets stores for a value written by setValues or appendRow. */
function stored(value: unknown): Cell {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" || typeof value === "boolean" || value instanceof RealDate) return value;
  if (typeof value !== "string") return String(value);
  if (value.startsWith("'")) return value.slice(1);
  if (value.startsWith("=")) return { formula: value };
  const t = value.trim();
  if (/^[+-]?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return new RealDate(`${t}T00:00:00`);
  if (/^(true|false)$/i.test(t)) return t.toLowerCase() === "true";
  return value;
}

const empty = (c: Cell | undefined) => c === undefined || c === "";

export class FakeSheet {
  rows: Cell[][] = [];
  frozenRows = 0;
  constructor(
    private book: FakeSpreadsheet,
    public name: string,
  ) {}
  getName() {
    return this.name;
  }
  setName(name: string) {
    if (this.book.sheets.some((s) => s !== this && s.name === name))
      throw new Error(`A sheet named ${name} exists`);
    this.name = name;
    return this;
  }
  getParent() {
    return this.book;
  }
  getLastRow() {
    for (let r = this.rows.length - 1; r >= 0; r--) if (this.rows[r]!.some((c) => !empty(c))) return r + 1;
    return 0;
  }
  getLastColumn() {
    let last = 0;
    for (const row of this.rows)
      for (let c = row.length - 1; c >= last; c--) if (!empty(row[c])) last = c + 1;
    return last;
  }
  getMaxRows() {
    return Math.max(1000, this.rows.length);
  }
  getMaxColumns() {
    return Math.max(26, this.getLastColumn());
  }
  getRange(row: number, column: number, numRows = 1, numColumns = 1) {
    if (row < 1 || column < 1 || numRows < 1 || numColumns < 1) throw new Error("Range out of bounds");
    return new FakeRange(this, row, column, numRows, numColumns);
  }
  getDataRange() {
    return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn()));
  }
  appendRow(values: unknown[]) {
    this.getRange(this.getLastRow() + 1, 1, 1, values.length).setValues([values]);
    return this;
  }
  deleteRows(start: number, count: number) {
    this.rows.splice(start - 1, count);
  }
  insertColumnBefore(column: number) {
    for (const row of this.rows) if (row.length >= column) row.splice(column - 1, 0, "");
    return this;
  }
  setFrozenRows(n: number) {
    this.frozenRows = n;
  }
  /** The stored value of a cell (1-based), for tests. */
  cell(row: number, column: number): Cell {
    return this.rows[row - 1]?.[column - 1] ?? "";
  }
  set(row: number, column: number, value: Cell) {
    while (this.rows.length < row) this.rows.push([]);
    const r = this.rows[row - 1]!;
    while (r.length < column) r.push("");
    r[column - 1] = value;
  }
  /** Rows as header → value objects, for tests. */
  records(): Record<string, Cell>[] {
    const [head, ...rest] = this.rows;
    if (!head) return [];
    return rest
      .filter((r) => r.some((c) => !empty(c)))
      .map((r) => Object.fromEntries(head.map((h, i) => [String(h), r[i] ?? ""])));
  }
}

export class FakeRange {
  constructor(
    private sheet: FakeSheet,
    private row: number,
    private column: number,
    private numRows: number,
    private numColumns: number,
  ) {}
  getSheet() {
    return this.sheet;
  }
  getRow() {
    return this.row;
  }
  getColumn() {
    return this.column;
  }
  getNumRows() {
    return this.numRows;
  }
  getNumColumns() {
    return this.numColumns;
  }
  getValues(): Cell[][] {
    const out: Cell[][] = [];
    for (let r = 0; r < this.numRows; r++) {
      const row: Cell[] = [];
      for (let c = 0; c < this.numColumns; c++) {
        const v = this.sheet.cell(this.row + r, this.column + c);
        // a formula reads as what it computes; the fake computes nothing
        row.push(typeof v === "object" && !(v instanceof RealDate) ? "#FORMULA" : v);
      }
      out.push(row);
    }
    return out;
  }
  getDisplayValues(): string[][] {
    return this.getValues().map((r) => r.map((v) => (v instanceof RealDate ? v.toISOString() : String(v))));
  }
  getValue(): Cell {
    return this.getValues()[0]![0]!;
  }
  setValues(values: unknown[][]) {
    if (values.length !== this.numRows) {
      throw new Error(
        `The number of rows in the data does not match the range: ${values.length} vs ${this.numRows}`,
      );
    }
    values.forEach((row, r) => {
      if (row.length !== this.numColumns) {
        throw new Error(
          `The number of columns does not match the range: ${row.length} vs ${this.numColumns}`,
        );
      }
      row.forEach((v, c) => this.sheet.set(this.row + r, this.column + c, stored(v)));
    });
    return this;
  }
  setValue(value: unknown) {
    return this.setValues([[value]]);
  }
  setNumberFormat() {
    return this;
  }
  setFontWeight() {
    return this;
  }
  setNote() {
    return this;
  }
}

export class FakeSpreadsheet {
  sheets: FakeSheet[] = [];
  getSheetByName(name: string) {
    return this.sheets.find((s) => s.name === name) ?? null;
  }
  insertSheet(name: string) {
    if (this.getSheetByName(name)) throw new Error(`A sheet with the name "${name}" already exists`);
    const s = new FakeSheet(this, name);
    this.sheets.push(s);
    return s;
  }
  getSheets() {
    return [...this.sheets];
  }
  getId() {
    return "fake-spreadsheet";
  }
  /** A tab from rows of values, written as a person would type them (no apostrophes). */
  tab(name: string, rows: Cell[][]) {
    const s = this.getSheetByName(name) ?? this.insertSheet(name);
    rows.forEach((row, r) => row.forEach((v, c) => s.set(r + 1, c + 1, v)));
    return s;
  }
}

export interface ScriptResponse {
  ok: boolean;
  result?: unknown;
  code?: string;
  error?: string;
  details?: unknown;
}

export interface SheetScript {
  book: FakeSpreadsheet;
  properties: Map<string, string>;
  logs: string[];
  clock: { now: number };
  /** Moves the clock forward. */
  advance(ms: number): void;
  /** A POST to the web app, as its JSON answer. */
  post(body: unknown): ScriptResponse;
  get(): ScriptResponse;
  /** Calls a top-level function, as from the Apps Script editor. */
  run(name: string, ...args: unknown[]): unknown;
  /** Answers UrlFetchApp.fetch (Google sign-in). */
  fetch: (url: string) => { code: number; body: string };
}

/** Loads Code.gs into a fresh context. Each call is a separate deployment with its own spreadsheet. */
export function loadSheetScript(options: { now?: number; code?: string } = {}): SheetScript {
  const book = new FakeSpreadsheet();
  const properties = new Map<string, string>();
  const cache = new Map<string, { value: string; until: number }>();
  const logs: string[] = [];
  const clock = { now: options.now ?? RealDate.UTC(2026, 11, 12, 10, 0, 0) };
  const harness: Partial<SheetScript> = {
    fetch: () => ({ code: 400, body: "{}" }),
  };

  // `new Date()` and Date.now() follow the clock; every Date still passes `instanceof Date`
  class ClockDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(clock.now);
      else super(...(args as [string]));
    }
    static override now() {
      return clock.now;
    }
    static override [Symbol.hasInstance](x: unknown) {
      return x instanceof RealDate;
    }
  }
  const toBytes = (v: unknown) =>
    typeof v === "string" ? Buffer.from(v, "utf8") : Buffer.from(v as number[]);
  const signed = (b: Buffer) => [...b].map((x) => (x > 127 ? x - 256 : x));
  const context = vm.createContext({
    Date: ClockDate,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => book,
      getUi: () => ({ alert: (m: string) => logs.push(`alert: ${m}`) }),
      flush: () => undefined,
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k: string) => {
          const e = cache.get(k);
          return e && e.until > clock.now ? e.value : null;
        },
        put: (k: string, value: string, ttl = 600) => {
          if (value.length > 100_000) throw new Error("Argument too large");
          cache.set(k, { value, until: clock.now + Math.min(ttl, 21_600) * 1000 });
        },
        remove: (k: string) => cache.delete(k),
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => properties.get(k) ?? null,
        setProperty: (k: string, v: string) => properties.set(k, String(v)),
        deleteProperty: (k: string) => properties.delete(k),
        getProperties: () => Object.fromEntries(properties),
      }),
    },
    LockService: {
      getScriptLock: () => {
        let held = false;
        return {
          waitLock: () => {
            held = true;
          },
          tryLock: () => (held = true),
          releaseLock: () => {
            held = false;
          },
          hasLock: () => held,
        };
      },
    },
    Utilities: {
      getUuid: () => randomUUID(),
      base64Encode: (v: unknown) =>
        toBytes(Array.isArray(v) ? v.map((x: number) => x & 0xff) : v).toString("base64"),
      computeHmacSha256Signature: (value: string, key: string) =>
        signed(createHmac("sha256", Buffer.from(key, "utf8")).update(Buffer.from(value, "utf8")).digest()),
      formatDate: (d: Date, tz: string, pattern: string) => {
        if (pattern !== "yyyy-MM-dd") throw new Error(`pattern ${pattern} not faked`);
        return new Intl.DateTimeFormat("en-CA", {
          timeZone: tz,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(d);
      },
    },
    Session: { getScriptTimeZone: () => "Asia/Jerusalem" },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (s: string) => ({
        setMimeType() {
          return this;
        },
        getContent: () => s,
      }),
    },
    UrlFetchApp: {
      fetch: (url: string) => {
        const r = harness.fetch!(url);
        return { getResponseCode: () => r.code, getContentText: () => r.body };
      },
    },
    Logger: { log: (...m: unknown[]) => logs.push(m.map(String).join(" ")) },
  });
  vm.runInContext(options.code ?? readFileSync(CODE_PATH, "utf8"), context, { filename: "Code.gs" });
  const call = (name: string, ...args: unknown[]) => {
    const fn = (context as Record<string, unknown>)[name];
    if (typeof fn !== "function") throw new Error(`Code.gs has no function ${name}`);
    return (fn as (...a: unknown[]) => unknown)(...args);
  };
  const answer = (out: unknown) =>
    JSON.parse((out as { getContent(): string }).getContent()) as ScriptResponse;
  return Object.assign(harness, {
    book,
    properties,
    logs,
    clock,
    advance: (ms: number) => {
      clock.now += ms;
    },
    post: (body: unknown) =>
      answer(
        call("doPost", { postData: { contents: typeof body === "string" ? body : JSON.stringify(body) } }),
      ),
    get: () => answer(call("doGet", {})),
    run: call,
  }) as SheetScript;
}

/** The password hash of the sheet's first version, for a users tab written before this one. */
export function legacyPasswordHash(pepper: string, salt: string, password: string): string {
  const key = `${pepper}:${salt}`;
  let d = createHmac("sha256", key).update(password).digest("base64");
  for (let i = 1; i < 100; i++) d = createHmac("sha256", key).update(d).digest("base64");
  return d;
}

/**
 * A fetch that answers the script's web-app address from a harness, the way Google does: the POST
 * returns 302 to script.googleusercontent.com, which serves the answer (callers must follow redirects).
 */
export function fetchFor(script: SheetScript, url: string): typeof fetch {
  const echo = "https://script.googleusercontent.com/macros/echo?user_content_key=fake";
  let pending: ScriptResponse | null = null;
  return (async (input: string | URL | Request, init: RequestInit = {}) => {
    const target = String(input instanceof Request ? input.url : input);
    const method = (init.method ?? "GET").toUpperCase();
    if (target === url && method === "POST") {
      pending = script.post(String(init.body ?? ""));
      if (init.redirect === "manual") return new Response(null, { status: 302, headers: { location: echo } });
      const body = JSON.stringify(pending);
      pending = null;
      return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    }
    if (target === url && method === "GET") return Response.json(script.get());
    if (target === echo && pending) {
      const body = JSON.stringify(pending);
      pending = null;
      return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response("Not found", { status: 404 });
  }) as typeof fetch;
}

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

export function firstVersionSheet(s: SheetScript = loadSheetScript()): SheetScript {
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
