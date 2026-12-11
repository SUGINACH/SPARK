import { describe, expect, it } from "vitest";
import { EngineError } from "../src/errors";
import { parseCsv } from "../src/ingest/csv";
import { ingestCsv, ingestRows, type IngestResult } from "../src/ingest/iec";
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

/**
 * Exports laid out exactly as IEC writes them (checked against 42 real reports, E-17): BOM, quoted cells,
 * spacer rows of blanks, the meter list, an underscore rule, the column header and its spacer row. Names,
 * numbers and readings here are invented.
 */
function iecExport(meters: [label: string, code: string][], readings: string[]): string {
  const q = (cells: string[]) => cells.map((c) => `"${c.replaceAll('"', '""')}"`).join(",");
  return (
    "﻿" +
    [
      q([" ", "  ", "  "]),
      q(["שם לקוח", "כתובת", "מספר חוזה"]),
      q([" ", " ", " "]),
      q(["לקוח בדוי", "רחוב לדוגמה 1 עיר", "000000000"]),
      q([" ", "  ", "  "]),
      q(["סוג מונה", "קוד מונה", "מספר מונה"]),
      q([" ", " ", " ", " ", " ", " "]),
      ...meters.map(([label, code]) => `${q([label, code.split("-")[0]!, code.split("-")[1]!])},,,`),
      q(["______________________", "________", "_____", "_____", "_____", "_____"]),
      q([" ", "  ", "  ", "  ", "  ", "  "]),
      q(["קוד ומספר מונה", "סוג מונה", "תאריך", "מועד תחילת הפעימה", 'צריכה/ייצור בקוט"ש', 'הזרמה בקוט"ש']),
      q([" ", " ", " ", " ", " ", " "]),
      ...readings,
    ].join("\r\n")
  );
}

/** One day of quarter-hour readings in IEC's form: numbers without a leading zero (".25"), feed column always. */
function iecDay(
  date: string,
  code: string,
  label: string,
  value: (h: number, q: number) => number,
  feed: (h: number, q: number) => number = () => 0,
): string[] {
  const n = (v: number) => (v === 0 ? "0" : v.toFixed(3).replace(/^0\./, "."));
  const out: string[] = [];
  for (let h = 0; h < 24; h++)
    for (let q = 0; q < 4; q++)
      out.push(
        `"${code}","${label}","${date}","${pad(h)}:${pad(q * 15)}",${n(value(h, q))},${n(feed(h, q))}`,
      );
  return out;
}

const sun = (h: number) => (h >= 8 && h < 16 ? 0.6 : 0);
const midday = (h: number) => (h >= 10 && h < 14 ? 0.3 : 0);
const codes = (r: IngestResult) => r.quality.warnings.map((w) => w.code);
const asked = (f: () => unknown): Record<string, unknown> => {
  try {
    f();
  } catch (e) {
    if (e instanceof EngineError) return { code: e.code, ...(e.details as object) };
    throw e;
  }
  throw new Error("expected a question");
};

describe("IEC exports as written (E-17)", () => {
  it("reads the interval-start column and numbers without a leading zero", () => {
    const r = ingestCsv(
      iecExport(
        [["צריכה", "503-0000001"]],
        iecDay("01/07/2026", "503-0000001", "צריכה", () => 0.25),
      ),
      {
        tz,
      },
    );
    expect(r.quality.layout).toBe("iec");
    expect(r.quality.resolutionMinutes).toBe(15);
    expect(r.load.values[0]).toBeCloseTo(1, 10);
    expect(r.metadata.meterCode).toBe("503");
  });

  it("drops IEC's zero placeholders for the skipped hour at the start of DST without a warning", () => {
    const r = ingestCsv(
      iecExport(
        [["צריכה", "503-0000001"]],
        iecDay("27/03/2026", "503-0000001", "צריכה", (h) => (h === 2 ? 0 : 0.25)),
      ),
      { tz },
    );
    expect(r.quality.dstGapReadings).toBe(4);
    expect(r.load.length).toBe(23);
    expect(codes(r)).toContain("DST_GAP_PLACEHOLDERS");
    expect(codes(r)).not.toContain("DST_GAP_READINGS");
    expect(r.quality.warnings.find((w) => w.code === "DST_GAP_PLACEHOLDERS")?.severity).toBe("info");
  });

  it("splits the repeated hour at the end of DST, which IEC lists once with both hours' energy", () => {
    // 25/10/2026: 01:00–02:00 happens twice; IEC writes four readings for it, each holding both quarters
    const r = ingestCsv(
      iecExport(
        [["צריכה", "503-0000001"]],
        iecDay("25/10/2026", "503-0000001", "צריכה", (h) => (h === 1 ? 0.5 : 0.25)),
      ),
      { tz },
    );
    expect(r.load.length).toBe(25);
    expect(Array.from(r.load.values.slice(0, 4))).toEqual([1, 1, 1, 1]);
    expect(r.quality.coverage.ratio).toBe(1);
    expect(r.quality.dstSplitReadings).toBe(4);
    expect(codes(r)).toContain("DST_REPEATED_HOUR_SPLIT");
    const total = r.load.values.reduce((s, v) => s + v, 0);
    expect(total).toBeCloseTo(23 + 2, 10);
  });

  it("averages main and check meters and adds a separate meter (three consumption meters)", () => {
    const r = ingestCsv(
      iecExport(
        [
          ["צריכה", "509-0000001"],
          ["צריכה", "738-0000002"],
          ["צריכה", "739-0000003"],
        ],
        [
          ...iecDay("01/07/2026", "509-0000001", "צריכה", () => 0.2),
          ...iecDay("01/07/2026", "738-0000002", "צריכה", () => 0.5),
          ...iecDay("01/07/2026", "739-0000003", "צריכה", () => 0.501),
        ],
      ),
      { tz },
    );
    expect(r.load.values[3]).toBeCloseTo(0.8 + 2.002, 10);
    expect(r.quality.duplicateMeters).toEqual(["739-0000003"]);
    expect(codes(r)).toContain("DUPLICATE_METERS");
    expect(r.quality.meters.map((m) => m.use)).toEqual(["counted", "counted", "copy"]);
  });

  it("does not count a check meter of the bidirectional meter's import, and averages a production check meter", () => {
    const r = ingestCsv(
      iecExport(
        [
          ["דו-כיווני", "739-0000001"],
          ["צריכה", "739-0000002"],
          ["ייצור", "739-0000003"],
          ["ייצור", "739-0000004"],
        ],
        [
          ...iecDay("01/07/2026", "739-0000001", "דו-כיווני", () => 0.5, midday),
          ...iecDay("01/07/2026", "739-0000002", "צריכה", () => 0.5),
          ...iecDay("01/07/2026", "739-0000003", "ייצור", sun),
          ...iecDay("01/07/2026", "739-0000004", "ייצור", sun),
        ],
      ),
      { tz },
    );
    // hour 12: import 2.0, export 1.2, production 2.4 (one system, two meters) → 2.0 + 1.2
    expect(r.load.values[12]).toBeCloseTo(3.2, 10);
    expect(r.production!.values[12]).toBeCloseTo(2.4, 10);
    expect(codes(r)).toEqual(expect.arrayContaining(["CONSUMPTION_METER_IGNORED", "DUPLICATE_METERS"]));
    expect(r.quality.meters.map((m) => [m.code, m.use])).toEqual([
      ["739-0000001", "counted"],
      ["739-0000002", "ignored"],
      ["739-0000003", "counted"],
      ["739-0000004", "copy"],
    ]);
  });

  it("adds two production meters when the export shows they are separate systems", () => {
    const r = ingestCsv(
      iecExport(
        [
          ["דו-כיווני", "509-0000001"],
          ["ייצור", "509-0000002"],
          ["ייצור", "509-0000003"],
        ],
        [
          ...iecDay(
            "01/07/2026",
            "509-0000001",
            "דו-כיווני",
            () => 0.1,
            (h) => (h >= 10 && h < 14 ? 0.9 : 0),
          ),
          ...iecDay("01/07/2026", "509-0000002", "ייצור", (h) => (h >= 8 && h < 16 ? 0.5 : 0)),
          ...iecDay("01/07/2026", "509-0000003", "ייצור", (h) => (h >= 8 && h < 16 ? 0.5 : 0)),
        ],
      ),
      { tz },
    );
    // export 3.6 kWh in hour 12 is more than one meter's 2.0: two systems, production 4.0 → 0.4 + (4.0 − 3.6)
    expect(r.production!.values[12]).toBeCloseTo(4, 10);
    expect(r.load.values[12]).toBeCloseTo(0.8, 10);
    expect(r.quality.duplicateMeters).toEqual([]);
  });

  it("asks about a consumption meter that is not a copy of the bidirectional meter, and suggests production when it looks like one", () => {
    // as in a real report: a meter labelled consumption that reads nothing at night and never less than the export
    const file = iecExport(
      [
        ["צריכה", "502-0000001"],
        ["דו-כיווני", "739-0000002"],
      ],
      [
        ...iecDay("01/07/2026", "502-0000001", "צריכה", sun),
        ...iecDay("01/07/2026", "739-0000002", "דו-כיווני", () => 0.5, midday),
      ],
    );
    expect(asked(() => ingestCsv(file, { tz }))).toMatchObject({
      code: "MISSING_PARAMETER",
      needs: "meterRoles",
      meters: [{ code: "502-0000001", label: "consumption", suggestion: "production" }],
    });
    const asProduction = ingestCsv(file, { tz, meterRoles: { "502-0000001": "production" } });
    expect(asProduction.load.values[12]).toBeCloseTo(2 + 2.4 - 1.2, 10);
    expect(asProduction.quality.meters[0]).toMatchObject({
      label: "consumption",
      role: "production",
      use: "counted",
    });
    const ignored = ingestCsv(file, { tz, meterRoles: { "502-0000001": "ignore" } });
    expect(ignored.load.values[12]).toBeCloseTo(2, 10);
    expect(ignored.quality.meters[0]).toMatchObject({ use: "ignored" });
  });

  it("asks about a separate consumption meter next to a bidirectional meter without suggesting production", () => {
    const file = iecExport(
      [
        ["דו-כיווני", "739-0000001"],
        ["צריכה", "503-0000002"],
      ],
      [
        ...iecDay("01/07/2026", "739-0000001", "דו-כיווני", () => 0.5, midday),
        ...iecDay("01/07/2026", "503-0000002", "צריכה", () => 0.3),
      ],
    );
    const q = asked(() => ingestCsv(file, { tz }));
    expect(q).toMatchObject({ needs: "meterRoles", meters: [{ code: "503-0000002" }] });
    expect((q.meters as { suggestion?: string }[])[0]!.suggestion).toBeUndefined();
    const added = ingestCsv(file, { tz, meterRoles: { "503-0000002": "consumption" } });
    expect(added.load.values[3]).toBeCloseTo(2 + 1.2, 10);
    expect(added.gridImport.values[3]).toBeCloseTo(3.2, 10);
  });

  it("reports hours whose export is larger than the measured production", () => {
    const r = ingestCsv(
      iecExport(
        [
          ["דו-כיווני", "509-0000001"],
          ["ייצור", "509-0000002"],
        ],
        [
          ...iecDay("01/07/2026", "509-0000001", "דו-כיווני", () => 0.5, midday),
          ...iecDay("01/07/2026", "509-0000002", "ייצור", (h) => (h === 11 ? 0 : sun(h))),
        ],
      ),
      { tz },
    );
    const w = r.quality.warnings.find((x) => x.code === "EXPORT_EXCEEDS_PRODUCTION");
    expect(w?.details).toEqual({ hours: 1 });
    expect(r.load.values[11]).toBeCloseTo(2, 10);
  });
});
