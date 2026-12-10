import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors";
import { meterRowsFromXlsx } from "../src/import/meter-xlsx";
import { formatKind, readXlsx, serialText } from "../src/import/xlsx-read";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

type Cell = string | number | { v: number; s: number } | null;

/**
 * A workbook as Excel saves a meter file: dates and times are numbers with a date or time format. Style 1 is
 * the built-in short date (14), style 2 the built-in time (20), style 3 a custom date and time.
 */
function workbook(sheets: { name: string; rows: Cell[][] }[], date1904 = false): Uint8Array {
  const col = (i: number) => String.fromCharCode(65 + i);
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const files: Record<string, Uint8Array> = {
    "xl/workbook.xml": strToU8(
      `<workbook xmlns:r="r">${date1904 ? '<workbookPr date1904="1"/>' : ""}<sheets>` +
        sheets
          .map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
          .join("") +
        `</sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      `<Relationships>` +
        sheets
          .map((_, i) => `<Relationship Id="rId${i + 1}" Type="ws" Target="worksheets/sheet${i + 1}.xml"/>`)
          .join("") +
        `</Relationships>`,
    ),
    "xl/styles.xml": strToU8(
      `<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy\\ hh:mm"/></numFmts>` +
        `<cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/>` +
        `<xf numFmtId="20" applyNumberFormat="1"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>`,
    ),
  };
  sheets.forEach((s, i) => {
    const rows = s.rows
      .map((r, ri) => {
        const cells = r
          .map((c, ci) => {
            const ref = `${col(ci)}${ri + 1}`;
            if (c === null) return "";
            if (typeof c === "string") return `<c r="${ref}" t="inlineStr"><is><t>${esc(c)}</t></is></c>`;
            if (typeof c === "number") return `<c r="${ref}"><v>${c}</v></c>`;
            return `<c r="${ref}" s="${c.s}"><v>${c.v}</v></c>`;
          })
          .join("");
        return `<row r="${ri + 1}">${cells}</row>`;
      })
      .join("");
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(
      `<worksheet><sheetData>${rows}</sheetData></worksheet>`,
    );
  });
  return zipSync(files);
}

const pad = (n: number) => String(n).padStart(2, "0");
const serialOf = (y: number, m: number, d: number) =>
  (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86_400_000;
const META: Cell[][] = [["שם לקוח", "כתובת", "מספר חוזה"], [], ["לקוח בדוי", "כתובת בדויה", "0"], []];
const HEADER = ["קוד ומספר מונה", "סוג מונה", "תאריך", "שעת התחלה", 'צריכה (קוט"ש)', "הזרמה"];

/** The same fictional readings as a CSV text and as workbook rows (15-minute, office hours heavier). */
function readings(fromIso: string, days: number, formatted = true) {
  const csv = [...META.map((r) => r.join(",")), HEADER.join(",")];
  const rows: Cell[][] = [...META, HEADER];
  const start = new Date(`${fromIso}T12:00:00Z`);
  for (let d = 0; d < days; d++) {
    const date = new Date(start.getTime() + d * 86_400_000);
    const [y, m, day] = [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
    const serial = serialOf(y, m, day);
    for (let h = 0; h < 24; h++) {
      const kw = date.getUTCDay() === 6 ? 1.5 : h >= 8 && h < 18 ? 4.5 : 2.5;
      for (let q = 0; q < 4; q++) {
        const minutes = h * 60 + q * 15;
        csv.push(`01-1,צריכה,${pad(day)}/${pad(m)}/${y},${pad(h)}:${pad(q * 15)},${kw / 4},`);
        rows.push([
          "01-1",
          "צריכה",
          formatted ? { v: serial, s: 1 } : serial,
          formatted ? { v: minutes / 1440, s: 2 } : minutes / 1440,
          kw / 4,
          null,
        ]);
      }
    }
  }
  return { csv: csv.join("\n"), rows };
}

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

describe("dates and times in workbooks", () => {
  it("tells date, time and number formats apart", () => {
    expect(formatKind("dd/mm/yyyy")).toBe("date");
    expect(formatKind("[$-he-IL]d mmmm yyyy")).toBe("date");
    expect(formatKind("mmm-yy")).toBe("date");
    expect(formatKind("h:mm")).toBe("time");
    expect(formatKind("mm:ss")).toBe("time");
    expect(formatKind("[h]:mm")).toBe("time");
    expect(formatKind("hh:mm AM/PM")).toBe("time");
    expect(formatKind("dd/mm/yyyy\\ hh:mm")).toBe("datetime");
    expect(formatKind('#,##0.00 "₪"')).toBe(null);
    expect(formatKind("[Red]#,##0;-#,##0")).toBe(null);
    expect(formatKind("0.0%")).toBe(null);
    expect(formatKind("General")).toBe(null);
    expect(formatKind('0.00 "days"')).toBe(null);
  });

  it("writes serial dates and times as text", () => {
    expect(serialText(45658, "date")).toBe("01/01/2025");
    expect(serialText(45658.5, "date")).toBe("01/01/2025 12:00");
    expect(serialText(45658, "datetime")).toBe("01/01/2025 00:00");
    expect(serialText(15 / 1440, "time")).toBe("00:15");
    expect(serialText(45658 + 23.75 / 24, "time")).toBe("23:45");
    // a time a hair under midnight is midnight of the next day
    expect(serialText(45658.9999999, "datetime")).toBe("02/01/2025 00:00");
    expect(serialText(0, "date", true)).toBe("01/01/1904");
  });

  it("reads formatted cells as text only when asked", () => {
    const bytes = workbook([
      {
        name: "גיליון",
        rows: [[{ v: 45658, s: 1 }, { v: 0.25, s: 2 }, { v: 45658.75, s: 3 }, { v: 12.5, s: 0 }, 3]],
      },
    ]);
    expect(readXlsx(bytes)[0]!.rows[0]).toEqual([45658, 0.25, 45658.75, 12.5, 3]);
    expect(readXlsx(bytes, { dates: "text" })[0]!.rows[0]).toEqual([
      "01/01/2025",
      "06:00",
      "01/01/2025 18:00",
      12.5,
      3,
    ]);
    // the 1904 date system starts four years later
    const mac = workbook([{ name: "גיליון", rows: [[{ v: 44196, s: 1 }]] }], true);
    expect(readXlsx(mac, { dates: "text" })[0]!.rows[0]).toEqual(["01/01/2025"]);
  });
});

describe("meter sheets", () => {
  it("finds the sheet with the IEC header, after other sheets", () => {
    const { rows } = readings("2025-01-01", 1);
    const m = meterRowsFromXlsx(
      workbook([
        { name: "הערות", rows: [["הערה"], ["עוד הערה"]] },
        { name: "נתונים", rows },
      ]),
    );
    expect(m.sheet).toBe("נתונים");
    expect(m.textNumbers).toBe(false);
    // an empty cell at the end of a row is not stored, so the row ends at the reading
    expect(m.rows[5]).toEqual(["01-1", "צריכה", "01/01/2025", "00:00", "0.625"]);
    expect(m.rows[6]![3]).toBe("00:15");
  });

  it("reads dates and times that lost their format, in the IEC columns", () => {
    const { rows } = readings("2025-03-01", 1, false);
    const m = meterRowsFromXlsx(workbook([{ name: "Sheet1", rows }]));
    expect(m.rows[5]!.slice(2, 4)).toEqual(["01/03/2025", "00:00"]);
    expect(m.rows[100]!.slice(2, 4)).toEqual(["01/03/2025", "23:45"]);
  });

  it("notices numbers typed as text with a decimal comma", () => {
    const m = meterRowsFromXlsx(
      workbook([
        { name: "Sheet1", rows: [HEADER, ["01-1", "צריכה", { v: 45658, s: 1 }, { v: 0, s: 2 }, "0,25"]] },
      ]),
    );
    expect(m.textNumbers).toBe(true);
  });

  it("refuses a workbook without readings", () => {
    try {
      meterRowsFromXlsx(workbook([{ name: "ריק", rows: [] }]));
      expect.unreachable();
    } catch (e) {
      expect(e instanceof HttpError && e.code).toBe("NO_DATA");
    }
  });
});

describe("meter workbooks through the API", () => {
  let env: TestEnv;
  let owner: Client;
  let projectId: string;

  beforeAll(async () => {
    env = await createTestEnv();
    owner = await env.as("owner-a", env.tenantA);
    const c = (await owner("POST", "/v1/customers", customer("עסק בדוי"))).json();
    projectId = (await owner("POST", "/v1/projects", { customerId: c.id, title: "גג" })).json().id;
  });
  afterAll(async () => env.close());

  it("saves the same hourly series from a workbook as from the CSV of the same readings", async () => {
    const { csv, rows } = readings("2025-01-01", 35);
    const fromCsv = await owner("POST", `/v1/projects/${projectId}/load-profiles`, { name: "CSV", csv });
    const fromXlsx = await owner("POST", `/v1/projects/${projectId}/load-profiles`, {
      name: "Excel",
      xlsx: base64(workbook([{ name: "נתונים", rows }])),
    });
    expect(fromCsv.statusCode).toBe(201);
    expect(fromXlsx.statusCode).toBe(201);
    const a = fromCsv.json();
    const b = fromXlsx.json();
    expect(b).toMatchObject({ from: a.from, to: a.to, coverage: a.coverage });
    expect(b.totalKwh).toBeCloseTo(a.totalKwh, 6);
    expect(b.quality.resolutionMinutes).toBe(15);
  });

  it("analyses a workbook with dates and times in one column", async () => {
    const rows: Cell[][] = [["תאריך ושעה", 'צריכה (קוט"ש)']];
    const day = serialOf(2025, 6, 1);
    for (let i = 0; i < 24 * 31; i++) rows.push([{ v: day + i / 24, s: 3 }, 1.125]);
    const r = await owner("POST", "/v1/analysis/meter-file", {
      xlsx: base64(workbook([{ name: "שעתי", rows }])),
    });
    expect(r.statusCode).toBe(200);
    const a = r.json();
    expect(a.quality.layout).toBe("generic");
    expect(a.quality.resolutionMinutes).toBe(60);
    expect(a.aggregates.totalKwh).toBeCloseTo(24 * 31 * 1.125, 6);
  });

  it("exports a file that is not saved as the same workbook, with the overview first", async () => {
    const { rows } = readings("2025-01-01", 35);
    const r = await owner("POST", "/v1/analysis/meter-file/export.xlsx", {
      xlsx: base64(workbook([{ name: "נתונים", rows }])),
      name: "מונה בדוי",
    });
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toContain("spreadsheetml");
    expect(String(r.headers["content-disposition"])).toContain(encodeURIComponent("מונה בדוי.xlsx"));
    const sheets = readXlsx(new Uint8Array(r.rawPayload));
    expect(sheets.map((s) => s.name).slice(0, 2)).toEqual(["טבלת-על", "שעתי"]);
    const source = sheets.find((s) => s.name === "מקור ואיכות")!;
    const said = Object.fromEntries(source.rows.filter((x) => x.length === 2).map((x) => [x[0], x[1]]));
    expect(said["קובץ המונה"]).toBe("מונה בדוי");
    expect(said["מיקום לחישוב זמני שבת וחג"]).toBe("מיקום ברירת המחדל של החברה (הקובץ לא שויך לפרויקט)");
    expect(said["תעריף החשמל בחישוב"]).toContain("לא שויך לפרויקט");
    // nothing was saved: the project's list is what the earlier tests left there
    const listed = (await owner("GET", `/v1/projects/${projectId}/load-profiles`)).json().items;
    expect(listed.map((p: { name: string }) => p.name)).not.toContain("מונה בדוי");
  });

  it("takes exactly one file, and refuses what is not a workbook", async () => {
    const both = await owner("POST", "/v1/analysis/meter-file", { csv: "x", xlsx: "eA==" });
    expect(both.statusCode).toBe(400);
    const none = await owner("POST", `/v1/projects/${projectId}/load-profiles`, { name: "ריק" });
    expect(none.statusCode).toBe(400);
    const text = await owner("POST", "/v1/analysis/meter-file", { xlsx: base64(strToU8("a,b\n1,2\n")) });
    expect(text.statusCode).toBe(422);
    expect(text.json().error.code).toBe("NOT_A_WORKBOOK");
  });
});
