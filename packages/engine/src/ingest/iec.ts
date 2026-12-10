import { EngineError, type EngineWarning } from "../errors";
import { civilFromDays, daysFromCivil, MS_PER_HOUR } from "../time/civil";
import { emptySeries, type HourlySeries } from "../time/grid";
import type { TimeZone } from "../time/tz";
import { parseCsv } from "./csv";
import { decideNumberFormat, parseNumber, type DecimalFormat, type NumberFormatDecision } from "./numbers";

/**
 * Meter-data ingestion (CALC-01..03, DAT-01..02): IEC exports (CSV or rows from XLSX) and generic
 * date/time/value tables. Output is hourly, on the UTC grid, with a quality report.
 */

export type MeterRole = "bidirectional" | "consumption" | "production";

export interface IngestOptions {
  tz: TimeZone;
  /** Override for an ambiguous number format (asked from the user). */
  decimalFormat?: DecimalFormat;
  /**
   * A production meter without export data: the engine does not assume all production was consumed on site
   * (CALC-02). The user must choose.
   */
  productionWithoutExport?: "assumeAllExported" | "assumeAllSelfConsumed";
  /** Hours with some intervals missing: leave missing (default) or scale up from the intervals found. */
  partialHours?: "missing" | "scale";
  /** Coverage threshold for warnings (default 0.95). */
  coverageThreshold?: number;
}

export interface FileMetadata {
  customerName?: string;
  address?: string;
  contractNumber?: string;
  meterType?: string;
  meterCode?: string;
  meterNumber?: string;
}

export interface QualityReport {
  layout: "iec" | "generic";
  rowsRead: number;
  readingsUsed: number;
  skipped: { reason: string; count: number; exampleRows: number[] }[];
  numberFormat: NumberFormatDecision;
  resolutionMinutes: number;
  /** Same meter, same instant: values averaged. */
  duplicateReadings: number;
  /** Local times that do not exist (spring-forward gap): dropped. */
  dstGapReadings: number;
  /** Local times that occur twice (fall-back): assigned in file order. */
  dstOverlapReadings: number;
  meters: { code: string; role: MeterRole; readings: number }[];
  /** Meters of the same role whose series are copies of each other (averaged instead of summed). */
  duplicateMeters: string[];
  coverage: {
    expectedHours: number;
    completeHours: number;
    partialHours: number;
    ratio: number;
    byMonth: { month: string; ratio: number }[];
  };
  warnings: EngineWarning[];
}

export interface IngestResult {
  /** True consumption: import + max(0, production − export). NaN = missing hour. */
  load: HourlySeries;
  gridImport: HourlySeries;
  gridExport: HourlySeries | null;
  production: HourlySeries | null;
  metadata: FileMetadata;
  quality: QualityReport;
}

interface Columns {
  meter: number;
  role: number;
  date: number;
  time: number;
  value: number;
  feed: number;
}

const DATE_DMY = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?)?$/;
const DATE_ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{1,2}):(\d{2})(?::\d{2})?)?$/;
const TIME = /^(\d{1,2}):(\d{2})(?::\d{2})?$/;

interface LocalStamp {
  y: number;
  m: number;
  d: number;
  minute: number; // minutes since local midnight
}

function parseStamp(dateRaw: string, timeRaw: string | undefined): LocalStamp | null {
  const ds = dateRaw.trim();
  let y: number;
  let m: number;
  let d: number;
  let hh: number | null = null;
  let mm: number | null = null;
  let match = DATE_DMY.exec(ds);
  if (match) {
    d = Number(match[1]);
    m = Number(match[2]);
    y = Number(match[3]);
    if (y < 100) y += 2000;
    if (match[4] !== undefined) {
      hh = Number(match[4]);
      mm = Number(match[5]);
    }
  } else {
    match = DATE_ISO.exec(ds);
    if (!match) return null;
    y = Number(match[1]);
    m = Number(match[2]);
    d = Number(match[3]);
    if (match[4] !== undefined) {
      hh = Number(match[4]);
      mm = Number(match[5]);
    }
  }
  if (timeRaw !== undefined && timeRaw.trim() !== "") {
    const t = TIME.exec(timeRaw.trim());
    if (!t) return null;
    hh = Number(t[1]);
    mm = Number(t[2]);
  }
  if (hh === null || mm === null || m < 1 || m > 12 || d < 1 || d > 31 || hh > 24 || mm > 59) return null;
  return { y, m, d, minute: hh * 60 + mm };
}

function roleOf(raw: string): MeterRole {
  const s = raw.trim();
  if (s.includes("דו") && s.includes("כיוונ")) return "bidirectional";
  if (s.includes("ייצור") || /prod|gen/i.test(s)) return "production";
  return "consumption";
}

function findIecHeader(rows: string[][]): number {
  for (let i = 0; i < Math.min(rows.length, 200); i++) {
    if ((rows[i]?.[0] ?? "").includes("קוד ומספר מונה")) return i;
  }
  return -1;
}

function iecColumns(header: string[]): Columns {
  const find = (re: RegExp, fallback: number) => {
    const i = header.findIndex((h) => re.test(h));
    return i >= 0 ? i : fallback;
  };
  return {
    meter: 0,
    role: find(/סוג מונה/, 1),
    date: find(/תאריך/, 2),
    time: find(/שעה|שעת/, 3),
    value: find(/צריכה|קוט"?ש|kwh/i, 4),
    feed: find(/הזרמה/, 5),
  };
}

function genericColumns(rows: string[][]): { start: number; cols: Columns } | null {
  for (let i = 0; i < Math.min(rows.length, 200); i++) {
    const r = rows[i] ?? [];
    for (let c = 0; c < r.length; c++) {
      const cell = r[c] ?? "";
      const next = r[c + 1];
      const timeSeparate = next !== undefined && TIME.test(next.trim());
      const stamp = parseStamp(cell, timeSeparate ? next : undefined);
      if (!stamp) continue;
      const valueCol = timeSeparate ? c + 2 : c + 1;
      const v = r[valueCol];
      if (v !== undefined && /\d/.test(v) && !Number.isNaN(parseNumber(v, "dot"))) {
        return {
          start: i,
          cols: { meter: -1, role: -1, date: c, time: timeSeparate ? c + 1 : -1, value: valueCol, feed: -1 },
        };
      }
    }
  }
  return null;
}

function metadataFrom(rows: string[][], headerRow: number): FileMetadata {
  const meta: FileMetadata = {};
  const nextValues = (i: number): string[] => {
    for (let k = i + 1; k < Math.min(i + 4, rows.length); k++) {
      const r = rows[k] ?? [];
      if (r.some((x) => x.trim() !== "")) return r;
    }
    return [];
  };
  for (let i = 0; i < Math.min(headerRow, 30); i++) {
    const first = rows[i]?.[0] ?? "";
    if (first.includes("שם לקוח")) {
      const v = nextValues(i);
      meta.customerName = v[0]?.trim();
      meta.address = v[1]?.trim();
      meta.contractNumber = v[2]?.trim();
    } else if (first.includes("סוג מונה")) {
      const v = nextValues(i);
      meta.meterType = v[0]?.trim();
      meta.meterCode = v[1]?.trim();
      meta.meterNumber = v[2]?.trim();
    }
  }
  return Object.fromEntries(
    Object.entries(meta).filter(([, v]) => v !== undefined && v !== ""),
  ) as FileMetadata;
}

interface MeterAcc {
  role: MeterRole;
  readings: number;
  /** instant ms → [sum, count] (draw), and feed for bidirectional */
  draw: Map<number, [number, number]>;
  feed: Map<number, [number, number]>;
}

function addTo(map: Map<number, [number, number]>, key: number, v: number): boolean {
  const cur = map.get(key);
  if (cur) {
    cur[0] += v;
    cur[1] += 1;
    return true;
  }
  map.set(key, [v, 1]);
  return false;
}

function mode(values: number[]): number {
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best = 60;
  let bestN = -1;
  for (const [v, n] of counts) {
    if (n > bestN || (n === bestN && v < best)) {
      best = v;
      bestN = n;
    }
  }
  return best;
}

/** Parse a meter file given as text (CSV). */
export function ingestCsv(text: string, options: IngestOptions): IngestResult {
  return ingestRows(parseCsv(text), options);
}

/** Parse a meter table given as rows of cells (CSV, or XLSX converted by the caller). */
export function ingestRows(rows: string[][], options: IngestOptions): IngestResult {
  const tz = options.tz;
  const warnings: EngineWarning[] = [];
  const skipped = new Map<string, { count: number; exampleRows: number[] }>();
  const skip = (reason: string, row: number) => {
    const s = skipped.get(reason) ?? { count: 0, exampleRows: [] };
    s.count++;
    if (s.exampleRows.length < 5) s.exampleRows.push(row + 1);
    skipped.set(reason, s);
  };

  let layout: "iec" | "generic";
  let start: number;
  let cols: Columns;
  let metadata: FileMetadata = {};
  const header = findIecHeader(rows);
  if (header >= 0) {
    layout = "iec";
    start = header + 1;
    cols = iecColumns(rows[header]!);
    metadata = metadataFrom(rows, header);
  } else {
    const g = genericColumns(rows);
    if (!g) {
      throw new EngineError(
        "UNRECOGNISED_FILE",
        "No IEC header ('קוד ומספר מונה') and no date/time/value columns were found.",
      );
    }
    layout = "generic";
    start = g.start;
    cols = g.cols;
  }

  const numberValues: string[] = [];
  for (let i = start; i < rows.length; i++) {
    const r = rows[i]!;
    const v = r[cols.value];
    if (v !== undefined) numberValues.push(v);
    if (cols.feed >= 0 && r[cols.feed] !== undefined) numberValues.push(r[cols.feed]!);
  }
  const numberFormat = decideNumberFormat(numberValues, options.decimalFormat);

  // Pass 1: parse readings in file order.
  interface Reading {
    meter: string;
    role: MeterRole;
    stamp: LocalStamp;
    value: number;
    feed: number;
    row: number;
  }
  const readings: Reading[] = [];
  for (let i = start; i < rows.length; i++) {
    const r = rows[i]!;
    if (r.every((c) => c.trim() === "")) continue;
    const stamp = parseStamp(r[cols.date] ?? "", cols.time >= 0 ? r[cols.time] : undefined);
    if (!stamp) {
      skip("unparseable date/time", i);
      continue;
    }
    const value = parseNumber(r[cols.value], numberFormat.format);
    if (Number.isNaN(value)) {
      skip("missing or invalid value", i);
      continue;
    }
    if (value < 0) {
      skip("negative value", i);
      continue;
    }
    const feedRaw = cols.feed >= 0 ? parseNumber(r[cols.feed], numberFormat.format) : Number.NaN;
    readings.push({
      meter: cols.meter >= 0 ? (r[cols.meter] ?? "").trim() || "meter" : "meter",
      role: cols.role >= 0 ? roleOf(r[cols.role] ?? "") : "consumption",
      stamp,
      value,
      feed: Number.isNaN(feedRaw) ? 0 : feedRaw,
      row: i,
    });
  }
  if (readings.length === 0) throw new EngineError("NO_DATA", "The file contains no valid readings.");

  // Resolution: most common step between consecutive readings of the first meter.
  const firstMeter = readings[0]!.meter;
  const steps: number[] = [];
  let prev: LocalStamp | null = null;
  for (const rd of readings) {
    if (rd.meter !== firstMeter) continue;
    if (prev && prev.y === rd.stamp.y && prev.m === rd.stamp.m && prev.d === rd.stamp.d) {
      const step = rd.stamp.minute - prev.minute;
      if (step > 0) steps.push(step);
    }
    prev = rd.stamp;
  }
  const resolutionMinutes = steps.length > 0 ? mode(steps) : 60;
  if (![5, 10, 15, 30, 60].includes(resolutionMinutes)) {
    warnings.push({
      code: "UNUSUAL_RESOLUTION",
      message: `Unusual reading interval: ${resolutionMinutes} minutes.`,
      severity: "warning",
    });
  }

  // Pass 2: map to UTC instants (DST aware) and accumulate per meter.
  const meters = new Map<string, MeterAcc>();
  const occurrences = new Map<string, number>();
  let duplicateReadings = 0;
  let dstGapReadings = 0;
  let dstOverlapReadings = 0;
  for (const rd of readings) {
    const { y, m, d } = rd.stamp;
    let minute = rd.stamp.minute;
    let dayOffset = 0;
    if (minute >= 24 * 60) {
      minute -= 24 * 60;
      dayOffset = 1;
    }
    const day = daysFromCivil(y, m, d) + dayOffset;
    const civil = civilFromDays(day);
    const instants = tz.localToUtc(civil.year, civil.month, civil.day, Math.floor(minute / 60), minute % 60);
    let ms: number;
    if (instants.length === 0) {
      dstGapReadings++;
      continue;
    } else if (instants.length === 2) {
      const key = `${rd.meter}|${day}|${minute}`;
      const k = occurrences.get(key) ?? 0;
      occurrences.set(key, k + 1);
      ms = instants[Math.min(k, 1)]!;
      dstOverlapReadings++;
    } else ms = instants[0]!;
    let acc = meters.get(rd.meter);
    if (!acc) {
      acc = { role: rd.role, readings: 0, draw: new Map(), feed: new Map() };
      meters.set(rd.meter, acc);
    }
    acc.readings++;
    if (addTo(acc.draw, ms, rd.value)) duplicateReadings++;
    if (rd.role === "bidirectional") addTo(acc.feed, ms, rd.feed);
  }
  if (dstGapReadings > 0) {
    warnings.push({
      code: "DST_GAP_READINGS",
      message: `${dstGapReadings} readings carry local times that do not exist (start of daylight saving time) and were dropped.`,
      severity: "warning",
    });
  }
  if (duplicateReadings > 0) {
    warnings.push({
      code: "DUPLICATE_READINGS",
      message: `${duplicateReadings} duplicate readings (same meter and time) were averaged.`,
      severity: "info",
    });
  }

  // Grid spanning all readings.
  let minMs = Number.POSITIVE_INFINITY;
  let maxMs = Number.NEGATIVE_INFINITY;
  for (const acc of meters.values()) {
    for (const ms of acc.draw.keys()) {
      if (ms < minMs) minMs = ms;
      if (ms > maxMs) maxMs = ms;
    }
  }
  const startHour = Math.floor(minMs / MS_PER_HOUR);
  const endHour = Math.floor(maxMs / MS_PER_HOUR) + 1;
  const grid = { startHour, length: endHour - startHour };
  const perHour = 60 / resolutionMinutes;

  /** Hourly sums for one meter; counts intervals per hour. */
  const hourly = (map: Map<number, [number, number]>) => {
    const sum = new Float64Array(grid.length);
    const cnt = new Uint16Array(grid.length);
    for (const [ms, [s, c]] of map) {
      const i = Math.floor(ms / MS_PER_HOUR) - startHour;
      sum[i]! += s / c;
      cnt[i]! += 1;
    }
    return { sum, cnt };
  };

  // Combine meters of the same role: copies are averaged, distinct meters summed.
  const byRole = new Map<
    MeterRole,
    { code: string; draw: ReturnType<typeof hourly>; feed: ReturnType<typeof hourly> | null }[]
  >();
  for (const [code, acc] of meters) {
    const list = byRole.get(acc.role) ?? [];
    list.push({ code, draw: hourly(acc.draw), feed: acc.role === "bidirectional" ? hourly(acc.feed) : null });
    byRole.set(acc.role, list);
  }
  const duplicateMeters: string[] = [];
  const combine = (role: MeterRole, which: "draw" | "feed") => {
    const list = byRole.get(role);
    if (!list || list.length === 0) return null;
    const sum = new Float64Array(grid.length);
    const cnt = new Uint16Array(grid.length);
    const parts = list.map((x) => x[which]).filter((x): x is ReturnType<typeof hourly> => x !== null);
    const first = parts[0]!;
    const copies = parts.slice(1).every((p) => {
      let diff = 0;
      let total = 0;
      for (let i = 0; i < grid.length; i++) {
        if (p.cnt[i] && first.cnt[i]) {
          diff += Math.abs(p.sum[i]! - first.sum[i]!);
          total += first.sum[i]!;
        }
      }
      return total > 0 && diff / total < 0.01;
    });
    if (parts.length > 1 && copies) {
      for (const x of list.slice(1)) if (!duplicateMeters.includes(x.code)) duplicateMeters.push(x.code);
    }
    for (let i = 0; i < grid.length; i++) {
      let s = 0;
      let k = 0;
      let maxC = 0;
      let minC = Number.POSITIVE_INFINITY;
      for (const p of parts) {
        const c = p.cnt[i]!;
        if (c) {
          s += p.sum[i]!;
          k++;
        }
        maxC = Math.max(maxC, c);
        minC = Math.min(minC, c);
      }
      // Copies: any copy is enough. Distinct meters: the hour is complete only if every meter is.
      sum[i] = copies && k > 0 ? s / k : s;
      cnt[i] = copies ? maxC : minC;
    }
    return { sum, cnt };
  };
  if (duplicateMeters.length > 0) {
    warnings.push({
      code: "DUPLICATE_METERS",
      message: `Meters ${duplicateMeters.join(", ")} repeat another meter's data and were averaged, not added.`,
      severity: "warning",
    });
  }

  const bidiDraw = combine("bidirectional", "draw");
  const bidiFeed = combine("bidirectional", "feed");
  const cons = combine("consumption", "draw");
  const prod = combine("production", "draw");
  if (bidiDraw && cons) {
    warnings.push({
      code: "CONSUMPTION_METER_IGNORED",
      message: "A bidirectional meter exists; the separate consumption meter is not counted again (CALC-02).",
      severity: "info",
    });
  }
  const importSrc = bidiDraw ?? cons;
  if (!importSrc)
    throw new EngineError("NO_DATA", "No consumption or bidirectional meter readings were found.");
  if (prod && !bidiFeed && !options.productionWithoutExport) {
    throw new EngineError(
      "MISSING_PARAMETER",
      "The file has a production meter but no export data. Choose whether the production was exported or consumed on site (CALC-02).",
      { needs: "productionWithoutExport" },
    );
  }

  const scale = options.partialHours === "scale";
  let completeHours = 0;
  let partialHours = 0;
  const gridImport = emptySeries(grid);
  const gridExport = bidiFeed || prod ? emptySeries(grid) : null;
  const production = prod ? emptySeries(grid) : null;
  const load = emptySeries(grid);
  const value = (src: { sum: Float64Array; cnt: Uint16Array }, i: number) => {
    const c = src.cnt[i]!;
    if (c >= perHour) return src.sum[i]!;
    if (c > 0 && scale) return (src.sum[i]! * perHour) / c;
    return Number.NaN;
  };
  for (let i = 0; i < grid.length; i++) {
    const c = importSrc.cnt[i]!;
    if (c >= perHour) completeHours++;
    else if (c > 0) partialHours++;
    const imp = value(importSrc, i);
    gridImport.values[i] = imp;
    let exp = 0;
    if (bidiFeed) exp = value(bidiFeed, i);
    let pr = 0;
    if (prod) {
      pr = value(prod, i);
      production!.values[i] = pr;
      if (!bidiFeed) exp = options.productionWithoutExport === "assumeAllExported" ? pr : 0;
    }
    if (gridExport) gridExport.values[i] = exp;
    load.values[i] = imp + Math.max(0, pr - exp);
  }

  // Coverage by local month.
  const monthTotals = new Map<string, [number, number]>();
  for (let i = 0; i < grid.length; i++) {
    const l = tz.toLocal((startHour + i) * MS_PER_HOUR);
    const key = `${l.year}-${String(l.month).padStart(2, "0")}`;
    const t = monthTotals.get(key) ?? [0, 0];
    t[0]++;
    if (Number.isFinite(load.values[i]!)) t[1]++;
    monthTotals.set(key, t);
  }
  const byMonth = [...monthTotals].map(([month, [exp, found]]) => ({ month, ratio: found / exp }));
  const okHours = load.values.reduce((s, v) => s + (Number.isFinite(v) ? 1 : 0), 0);
  const ratio = okHours / grid.length;
  const threshold = options.coverageThreshold ?? 0.95;
  if (ratio < threshold) {
    warnings.push({
      code: "LOW_COVERAGE",
      message: `Data covers ${(ratio * 100).toFixed(1)}% of the hours in the period (threshold ${(threshold * 100).toFixed(0)}%).`,
      severity: "warning",
    });
  }

  return {
    load,
    gridImport,
    gridExport,
    production,
    metadata,
    quality: {
      layout,
      rowsRead: rows.length,
      readingsUsed: readings.length - dstGapReadings,
      skipped: [...skipped].map(([reason, s]) => ({ reason, ...s })),
      numberFormat,
      resolutionMinutes,
      duplicateReadings,
      dstGapReadings,
      dstOverlapReadings,
      meters: [...meters].map(([code, acc]) => ({ code, role: acc.role, readings: acc.readings })),
      duplicateMeters,
      coverage: { expectedHours: grid.length, completeHours, partialHours, ratio, byMonth },
      warnings,
    },
  };
}
