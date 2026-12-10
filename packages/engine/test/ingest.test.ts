import { describe, expect, it } from "vitest";
import { EngineError } from "../src/errors";
import { parseCsv } from "../src/ingest/csv";
import { ingestCsv, ingestRows } from "../src/ingest/iec";
import { decideNumberFormat, parseNumber } from "../src/ingest/numbers";
import { TimeZone } from "../src/time/tz";

const tz = TimeZone.of("Asia/Jerusalem");
const pad = (n: number) => String(n).padStart(2, "0");

/** Builds an IEC-style export (fictional customer) with readings from `rows`. */
function iecFile(readings: string[], meterType = "צריכה"): string {
  return [
    "שם לקוח,כתובת,מספר חוזה",
    "",
    'לקוח בדוי,"רחוב לדוגמה 1, עיר",000000000',
    "סוג מונה,קוד מונה,מספר מונה",
    "",
    `${meterType},01,000000001`,
    "",
    'קוד ומספר מונה,סוג מונה,תאריך,שעת התחלה,צריכה (קוט"ש),הזרמה',
    ...readings,
  ].join("\n");
}

function day15(
  date: string,
  value: (h: number, q: number) => number,
  meter = "01-1",
  type = "צריכה",
  feed?: (h: number, q: number) => number,
) {
  const out: string[] = [];
  for (let h = 0; h < 24; h++) {
    for (let q = 0; q < 4; q++) {
      out.push(
        `${meter},${type},${date},${pad(h)}:${pad(q * 15)},${value(h, q).toFixed(3)},${feed ? feed(h, q).toFixed(3) : ""}`,
      );
    }
  }
  return out;
}

describe("CSV and numbers", () => {
  it("parses quotes, doubled quotes and CRLF", () => {
    expect(parseCsv('a,"b, c","d ""e"""\r\n1,2,3')).toEqual([
      ["a", "b, c", 'd "e"'],
      ["1", "2", "3"],
    ]);
  });

  it("decides the decimal format per file (V-31)", () => {
    expect(decideNumberFormat(["0.25", "1,234.5"]).format).toBe("dot");
    expect(decideNumberFormat(["0,25", "1,5"]).format).toBe("comma");
    expect(decideNumberFormat(["0,125", "1,234"]).format).toBe("comma"); // "0,125" cannot be thousands
    expect(() => decideNumberFormat(["1,234", "2,500"])).toThrowError(EngineError);
    expect(decideNumberFormat(["1,234"], "comma").basis).toBe("user-confirmed");
    expect(parseNumber("1,234", "dot")).toBe(1234);
    expect(parseNumber("1,5", "comma")).toBe(1.5);
    expect(parseNumber("abc", "dot")).toBeNaN();
  });
});

describe("IEC ingestion", () => {
  it("reads metadata, detects 15-minute resolution and sums to hours", () => {
    const r = ingestCsv(
      iecFile([...day15("01/07/2026", () => 0.25), ...day15("02/07/2026", (h) => (h === 18 ? 1 : 0.1))]),
      { tz },
    );
    expect(r.metadata.customerName).toBe("לקוח בדוי");
    expect(r.metadata.meterType).toBe("צריכה");
    expect(r.quality.resolutionMinutes).toBe(15);
    expect(r.load.length).toBe(48);
    expect(r.load.values[0]).toBeCloseTo(1.0, 10);
    expect(r.load.values[24 + 18]).toBeCloseTo(4.0, 10);
    expect(r.quality.coverage.ratio).toBe(1);
    // the first hour is 00:00 local = 21:00Z the day before (UTC+3 in summer)
    expect(new Date(r.load.startHour * 3_600_000).toISOString()).toBe("2026-06-30T21:00:00.000Z");
  });

  it("assigns the repeated hour at the end of DST in file order (25-hour day)", () => {
    const rows: string[] = [];
    for (let h = 0; h < 24; h++) {
      const reps = h === 1 ? 2 : 1;
      for (let k = 0; k < reps; k++)
        rows.push(`01-1,צריכה,25/10/2026,${pad(h)}:00,${k === 0 ? "1.000" : "2.000"},`);
    }
    const r = ingestCsv(iecFile(rows), { tz });
    expect(r.load.length).toBe(25);
    expect(r.quality.dstOverlapReadings).toBe(2);
    expect(Array.from(r.load.values.slice(0, 4))).toEqual([1, 1, 2, 1]);
  });

  it("drops readings at local times that do not exist (start of DST) and reports them", () => {
    const rows = day15("27/03/2026", () => 0.1);
    const r = ingestCsv(iecFile(rows), { tz });
    expect(r.quality.dstGapReadings).toBe(4);
    expect(r.load.length).toBe(23);
    expect(r.quality.warnings.map((w) => w.code)).toContain("DST_GAP_READINGS");
  });

  it("combines a bidirectional and a production meter (CALC-02)", () => {
    const rows = [
      ...day15(
        "01/07/2026",
        () => 0.5,
        "01-1",
        "דו כיווני",
        (h) => (h >= 10 && h < 14 ? 0.3 : 0),
      ),
      ...day15("01/07/2026", (h) => (h >= 8 && h < 16 ? 0.6 : 0), "02-2", "ייצור"),
    ];
    const r = ingestCsv(iecFile(rows), { tz });
    // hour 12: import 2.0, export 1.2, production 2.4 → load = 2.0 + (2.4 − 1.2) = 3.2
    expect(r.load.values[12]).toBeCloseTo(3.2, 10);
    expect(r.production!.values[12]).toBeCloseTo(2.4, 10);
    expect(r.gridExport!.values[12]).toBeCloseTo(1.2, 10);
    // hour 9: production 2.4, no export → all self-consumed: 2.0 + 2.4
    expect(r.load.values[9]).toBeCloseTo(4.4, 10);
  });

  it("asks before assuming what happened to production without export data", () => {
    const rows = [...day15("01/07/2026", () => 0.5), ...day15("01/07/2026", () => 0.2, "02-2", "ייצור")];
    expect(() => ingestCsv(iecFile(rows), { tz })).toThrowError(/production meter but no export/);
    const r = ingestCsv(iecFile(rows), { tz, productionWithoutExport: "assumeAllSelfConsumed" });
    expect(r.load.values[5]).toBeCloseTo(2.8, 10);
  });

  it("averages exact duplicates and meters that copy each other, sums distinct meters", () => {
    const dup = ingestCsv(iecFile([...day15("01/07/2026", () => 0.25), ...day15("01/07/2026", () => 0.25)]), {
      tz,
    });
    expect(dup.quality.duplicateReadings).toBe(96);
    expect(dup.load.values[3]).toBeCloseTo(1, 10);
    const copies = ingestCsv(
      iecFile([...day15("01/07/2026", () => 0.2), ...day15("01/07/2026", () => 0.2, "03-3", "צריכה")]),
      { tz },
    );
    expect(copies.quality.duplicateMeters).toEqual(["03-3"]);
    expect(copies.load.values[3]).toBeCloseTo(0.8, 10);
    const distinct = ingestCsv(
      iecFile([...day15("01/07/2026", () => 0.2), ...day15("01/07/2026", () => 0.5, "03-3", "צריכה")]),
      { tz },
    );
    expect(distinct.quality.duplicateMeters).toEqual([]);
    expect(distinct.load.values[3]).toBeCloseTo(2.8, 10);
  });

  it("leaves incomplete hours missing unless scaling is chosen", () => {
    const rows = day15("01/07/2026", () => 0.25).filter((_, i) => i !== 5); // drop 01:15
    const strict = ingestCsv(iecFile(rows), { tz });
    expect(strict.load.values[1]).toBeNaN();
    expect(strict.quality.coverage.partialHours).toBe(1);
    const scaled = ingestCsv(iecFile(rows), { tz, partialHours: "scale" });
    expect(scaled.load.values[1]).toBeCloseTo(1, 10);
  });

  it("reads generic date/time/value tables", () => {
    const rows = [
      ["timestamp", "kwh"],
      ...Array.from({ length: 48 }, (_, h) => [
        `2026-01-0${1 + Math.floor(h / 24)} ${pad(h % 24)}:00`,
        "2.5",
      ]),
    ];
    const r = ingestRows(rows, { tz });
    expect(r.quality.layout).toBe("generic");
    expect(r.quality.resolutionMinutes).toBe(60);
    expect(r.load.length).toBe(48);
    expect(r.load.values[47]).toBe(2.5);
  });

  it("rejects files it cannot understand", () => {
    expect(() => ingestRows([["hello", "world"]], { tz })).toThrowError(/IEC header/);
  });
});
