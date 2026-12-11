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
/** How a meter's readings were used: added, averaged with the meter it copies, or not counted. */
export type MeterUse = "counted" | "copy" | "ignored";

export interface IngestOptions {
  tz: TimeZone;
  /** Override for an ambiguous number format (asked from the user). */
  decimalFormat?: DecimalFormat;
  /**
   * A production meter without export data: the engine does not assume all production was consumed on site
   * (CALC-02). The user must choose.
   */
  productionWithoutExport?: "assumeAllExported" | "assumeAllSelfConsumed";
  /**
   * By meter code: how to count a meter, overriding the role its label gives (CALC-02). The user's answer when
   * a consumption meter next to a bidirectional meter is not a copy of its import: a separate consumption
   * point ("consumption"), a production meter under the wrong label ("production"), or not at all ("ignore").
   */
  meterRoles?: Record<string, MeterRole | "ignore">;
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
  /** Local times that occur twice (fall-back): assigned in file order when listed twice. */
  dstOverlapReadings: number;
  /** Fall-back times listed once (IEC: both hours in one reading): split evenly between the two hours. */
  dstSplitReadings: number;
  /** Hours whose export is larger than the measured production (missing production data, a battery, …). */
  exportAboveProductionHours: number;
  /** `label`: the role the file gives; `role`: the role used (after the user's answer). */
  meters: { code: string; label: MeterRole; role: MeterRole; readings: number; use: MeterUse }[];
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
    time: find(/שעה|שעת|מועד/, 3),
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
  label: MeterRole;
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
    label: MeterRole;
    stamp: LocalStamp;
    value: number;
    feed: number;
    row: number;
  }
  const readings: Reading[] = [];
  const roles = options.meterRoles ?? {};
  const ignored = new Map<string, { label: MeterRole; readings: number }>();
  const order: string[] = []; // meter codes in file order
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
    const meter = cols.meter >= 0 ? (r[cols.meter] ?? "").trim() || "meter" : "meter";
    const label = cols.role >= 0 ? roleOf(r[cols.role] ?? "") : "consumption";
    const answer = roles[meter];
    if (!order.includes(meter)) order.push(meter);
    if (answer === "ignore") {
      const x = ignored.get(meter) ?? { label, readings: 0 };
      x.readings++;
      ignored.set(meter, x);
      continue;
    }
    readings.push({
      meter,
      role: answer ?? label,
      label,
      stamp,
      value,
      feed: Number.isNaN(feedRaw) ? 0 : feedRaw,
      row: i,
    });
  }
  if (readings.length === 0) throw new EngineError("NO_DATA", "The file contains no valid readings.");
  const answered = (code: string) => roles[code] !== undefined;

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

  // Pass 2: map to UTC instants (DST aware) and accumulate per meter. At the end of DST the hour from 01:00
  // happens twice. A time listed twice is assigned in file order. IEC lists it once, with both hours' energy
  // (checked on real exports: about twice its neighbours), so a time listed once is split evenly between them.
  // At the start of DST, IEC writes zero placeholders for the hour that is skipped.
  const located = readings.map((rd) => {
    let minute = rd.stamp.minute;
    let dayOffset = 0;
    if (minute >= 24 * 60) {
      minute -= 24 * 60;
      dayOffset = 1;
    }
    const day = daysFromCivil(rd.stamp.y, rd.stamp.m, rd.stamp.d) + dayOffset;
    const civil = civilFromDays(day);
    const instants = tz.localToUtc(civil.year, civil.month, civil.day, Math.floor(minute / 60), minute % 60);
    return { rd, instants, key: `${rd.meter}|${day}|${minute}` };
  });
  const listed = new Map<string, number>();
  for (const x of located) if (x.instants.length === 2) listed.set(x.key, (listed.get(x.key) ?? 0) + 1);
  const meters = new Map<string, MeterAcc>();
  const occurrences = new Map<string, number>();
  let duplicateReadings = 0;
  let dstGapReadings = 0;
  let dstGapValues = 0;
  let dstOverlapReadings = 0;
  let dstSplitReadings = 0;
  for (const { rd, instants, key } of located) {
    if (instants.length === 0) {
      dstGapReadings++;
      if (rd.value !== 0 || rd.feed !== 0) dstGapValues++;
      continue;
    }
    let acc = meters.get(rd.meter);
    if (!acc) {
      acc = { role: rd.role, label: rd.label, readings: 0, draw: new Map(), feed: new Map() };
      meters.set(rd.meter, acc);
    }
    acc.readings++;
    let parts: [number, number][];
    if (instants.length === 2) {
      dstOverlapReadings++;
      if (listed.get(key) === 1) {
        dstSplitReadings++;
        parts = [
          [instants[0]!, 0.5],
          [instants[1]!, 0.5],
        ];
      } else {
        const k = occurrences.get(key) ?? 0;
        occurrences.set(key, k + 1);
        parts = [[instants[Math.min(k, 1)]!, 1]];
      }
    } else parts = [[instants[0]!, 1]];
    for (const [ms, share] of parts) {
      if (addTo(acc.draw, ms, rd.value * share)) duplicateReadings++;
      if (rd.role === "bidirectional") addTo(acc.feed, ms, rd.feed * share);
    }
  }
  if (dstGapValues > 0) {
    warnings.push({
      code: "DST_GAP_READINGS",
      message: `${dstGapReadings} readings carry local times that do not exist (start of daylight saving time) and were dropped; ${dstGapValues} of them were not zero.`,
      severity: "warning",
    });
  } else if (dstGapReadings > 0) {
    warnings.push({
      code: "DST_GAP_PLACEHOLDERS",
      message: `${dstGapReadings} zero placeholders for the hour skipped at the start of daylight saving time were dropped.`,
      severity: "info",
    });
  }
  if (dstSplitReadings > 0) {
    warnings.push({
      code: "DST_REPEATED_HOUR_SPLIT",
      message: `${dstSplitReadings} readings of the hour repeated at the end of daylight saving time hold both hours; each was split evenly between them.`,
      severity: "info",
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

  type Part = { sum: Float64Array; cnt: Uint16Array };
  /** Hourly sums for one meter; counts intervals per hour. */
  const hourly = (map: Map<number, [number, number]>): Part => {
    const sum = new Float64Array(grid.length);
    const cnt = new Uint16Array(grid.length);
    for (const [ms, [s, c]] of map) {
      const i = Math.floor(ms / MS_PER_HOUR) - startHour;
      sum[i]! += s / c;
      cnt[i]! += 1;
    }
    return { sum, cnt };
  };
  interface Series {
    code: string;
    role: MeterRole;
    draw: Part;
    feed: Part;
  }
  const series: Series[] = [...meters].map(([code, acc]) => ({
    code,
    role: acc.role,
    draw: hourly(acc.draw),
    feed: hourly(acc.feed),
  }));
  const use = new Map<string, MeterUse>();

  /** One meter copies another (main and check meters): under 1% apart, hour by hour, where both are complete. */
  const similar = (a: Part, b: Part) => {
    let diff = 0;
    let total = 0;
    let common = 0;
    for (let i = 0; i < grid.length; i++) {
      if (a.cnt[i] && a.cnt[i] === b.cnt[i]) {
        diff += Math.abs(a.sum[i]! - b.sum[i]!);
        total += a.sum[i]!;
        common++;
      }
    }
    return common > 0 && (total > 0 ? diff / total < 0.01 : diff === 0);
  };
  /** Copies: their mean, and any copy is enough for the hour. */
  const average = (parts: Part[]): Part => {
    if (parts.length === 1) return parts[0]!;
    const sum = new Float64Array(grid.length);
    const cnt = new Uint16Array(grid.length);
    for (let i = 0; i < grid.length; i++) {
      let s = 0;
      let k = 0;
      for (const p of parts) {
        if (p.cnt[i]) {
          s += p.sum[i]!;
          k++;
          cnt[i] = Math.max(cnt[i]!, p.cnt[i]!);
        }
      }
      sum[i] = k > 0 ? s / k : 0;
    }
    return { sum, cnt };
  };
  /** Distinct meters: their sum, and the hour is complete only if every meter is. */
  const add = (parts: Part[]): Part => {
    if (parts.length === 1) return parts[0]!;
    const sum = new Float64Array(grid.length);
    const cnt = new Uint16Array(grid.length);
    for (let i = 0; i < grid.length; i++) {
      let s = 0;
      let c = Number.POSITIVE_INFINITY;
      for (const p of parts) {
        s += p.sum[i]!;
        c = Math.min(c, p.cnt[i]!);
      }
      sum[i] = s;
      cnt[i] = c;
    }
    return { sum, cnt };
  };
  /** Meters that copy each other, grouped; the first of each group stands for it. */
  const group = (list: Series[], same: (a: Series, b: Series) => boolean): Series[][] => {
    const groups: Series[][] = [];
    for (const x of list) {
      const g = groups.find((y) => same(y[0]!, x));
      if (g) g.push(x);
      else groups.push([x]);
    }
    return groups;
  };
  const duplicateMeters: string[] = [];
  const merged = (groups: Series[][], which: "draw" | "feed"): Part => {
    for (const g of groups) {
      for (const x of g.slice(1)) {
        use.set(x.code, "copy");
        if (!duplicateMeters.includes(x.code)) duplicateMeters.push(x.code);
      }
    }
    return add(groups.map((g) => average(g.map((x) => x[which]))));
  };
  /** Hours where the export is larger than `p` (as production), among the hours `p` produces. */
  const exportAbove = (feed: Part, p: Part) => {
    let producing = 0;
    let above = 0;
    for (let i = 0; i < grid.length; i++) {
      if (!p.cnt[i] || !feed.cnt[i] || p.sum[i]! <= 0.05) continue;
      producing++;
      if (feed.sum[i]! > p.sum[i]! * 1.05 + 0.05) above++;
    }
    return { producing, above };
  };
  /** Production-shaped: almost nothing at night (21:00–05:00 local), and the export never really above it. */
  const looksLikeProduction = (p: Part, feed: Part | null) => {
    let night = 0;
    let total = 0;
    for (let i = 0; i < grid.length; i++) {
      if (!p.cnt[i]) continue;
      total += p.sum[i]!;
      const h = tz.toLocal((startHour + i) * MS_PER_HOUR).hour;
      if (h >= 21 || h < 5) night += p.sum[i]!;
    }
    if (total <= 0 || night / total > 0.005) return false;
    if (!feed) return true;
    const e = exportAbove(feed, p);
    return e.above <= 0.01 * e.producing;
  };

  const of = (role: MeterRole) => series.filter((x) => x.role === role);
  const bidiGroups = group(of("bidirectional"), (a, b) => similar(a.draw, b.draw) && similar(a.feed, b.feed));
  const bidiDraw = bidiGroups.length > 0 ? merged(bidiGroups, "draw") : null;
  const bidiFeed = bidiGroups.length > 0 ? merged(bidiGroups, "feed") : null;
  // Two production meters that agree are one system with a check meter, unless the export says otherwise:
  // export above what one of them produced means the systems are separate.
  const prodGroups = group(of("production"), (a, b) => {
    if (!similar(a.draw, b.draw)) return false;
    if (!bidiFeed) return true;
    const e = exportAbove(bidiFeed, a.draw);
    return e.above <= 0.01 * e.producing;
  });
  const prod = prodGroups.length > 0 ? merged(prodGroups, "draw") : null;
  const consGroups = group(of("consumption"), (a, b) => similar(a.draw, b.draw));
  let importSrc: Part | null;
  if (bidiDraw) {
    // CALC-02: a consumption meter that repeats the bidirectional meter's import is a check meter. Any other
    // consumption meter is the user's call: a separate connection, or production under the wrong label.
    const counted: Part[] = [];
    const checks: string[] = [];
    const open: { code: string; label: MeterRole; suggestion?: MeterRole }[] = [];
    for (const g of consGroups) {
      const draw = average(g.map((x) => x.draw));
      if (g.every((x) => answered(x.code))) counted.push(merged([g], "draw"));
      else if (similar(draw, bidiDraw)) {
        for (const x of g) use.set(x.code, "ignored");
        checks.push(...g.map((x) => x.code));
      } else {
        open.push({
          code: g[0]!.code,
          label: "consumption",
          ...(looksLikeProduction(draw, bidiFeed) ? { suggestion: "production" as const } : {}),
        });
      }
    }
    if (open.length > 0) {
      throw new EngineError(
        "MISSING_PARAMETER",
        "The file has a bidirectional meter and a consumption meter whose readings are not a copy of its import. Choose how to count it (CALC-02).",
        { needs: "meterRoles", meters: open },
      );
    }
    if (checks.length > 0) {
      warnings.push({
        code: "CONSUMPTION_METER_IGNORED",
        message: `Meter ${checks.join(", ")} repeats the bidirectional meter's import (a check meter) and was not counted again (CALC-02).`,
        severity: "info",
        details: { meters: checks.join(", ") },
      });
    }
    importSrc = add([bidiDraw, ...counted]);
  } else importSrc = consGroups.length > 0 ? merged(consGroups, "draw") : null;
  if (duplicateMeters.length > 0) {
    warnings.push({
      code: "DUPLICATE_METERS",
      message: `Meters ${duplicateMeters.join(", ")} repeat another meter's data (check meters) and were averaged, not added.`,
      severity: "info",
      details: { meters: duplicateMeters.join(", ") },
    });
  }
  if (!importSrc)
    throw new EngineError("NO_DATA", "No consumption or bidirectional meter readings were found.");
  if (prod && !bidiFeed && !options.productionWithoutExport) {
    throw new EngineError(
      "MISSING_PARAMETER",
      "The file has a production meter but no export data. Choose whether the production was exported or consumed on site (CALC-02).",
      { needs: "productionWithoutExport" },
    );
  }

  const perHour = 60 / resolutionMinutes;
  const scale = options.partialHours === "scale";
  let completeHours = 0;
  let partialHours = 0;
  let exportAboveProductionHours = 0;
  const gridImport = emptySeries(grid);
  const gridExport = bidiFeed || prod ? emptySeries(grid) : null;
  const production = prod ? emptySeries(grid) : null;
  const load = emptySeries(grid);
  const value = (src: Part, i: number) => {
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
      else if (exp > pr * 1.05 + 0.05) exportAboveProductionHours++;
    }
    if (gridExport) gridExport.values[i] = exp;
    load.values[i] = imp + Math.max(0, pr - exp);
  }
  if (exportAboveProductionHours > 0) {
    warnings.push({
      code: "EXPORT_EXCEEDS_PRODUCTION",
      message: `In ${exportAboveProductionHours} hours the export was larger than the measured production (missing production readings, a battery or another generator). In those hours the load is the import alone.`,
      severity: "warning",
      details: { hours: exportAboveProductionHours },
    });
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
      dstSplitReadings,
      exportAboveProductionHours,
      meters: order.flatMap((code) => {
        const acc = meters.get(code);
        if (acc) {
          const m = { code, label: acc.label, role: acc.role, readings: acc.readings };
          return [{ ...m, use: use.get(code) ?? ("counted" as const) }];
        }
        const x = ignored.get(code);
        return x
          ? [{ code, label: x.label, role: x.label, readings: x.readings, use: "ignored" as const }]
          : [];
      }),
      duplicateMeters,
      coverage: { expectedHours: grid.length, completeHours, partialHours, ratio, byMonth },
      warnings,
    },
  };
}
