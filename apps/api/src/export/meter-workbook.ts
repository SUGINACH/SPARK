import {
  aggregate,
  dayNamesHe,
  exceptionDays,
  formatHebrewDate,
  hebrewFromDays,
  peakDayStatistics,
  type HourContext,
  type HourlySeries,
} from "@spark/engine";
import type { MessageKey, Translator } from "@spark/i18n";
import type { Cell, SheetSpec, WallTime } from "./xlsx";

const MS_PER_DAY = 86_400_000;
const SEASONS = ["winter", "transition", "summer"] as const;

export interface MeterForExport {
  name: string;
  from: string;
  to: string;
  coverage: number;
  quality: {
    resolutionMinutes: number;
    meters: { code: string; role: string; readings: number }[];
    warnings: { code: string; message: string; severity: string }[];
  };
  ctx: HourContext;
  load: HourlySeries;
  /** Price per hour (ILS/kWh excl. VAT) on the load's grid. */
  prices: Float64Array;
  /** Where the tariff came from: the site's setting, the default for a site without one, or an analysis. */
  tariff: "site" | "default" | "analysis" | "chosen";
  /** Where the Shabbat and holiday times were computed, in words. */
  holyLocation: string;
  regulationVersion: string;
  /** From holyBackupFor: the windows and the battery each chain length needs. */
  holy: {
    settings: { entryOffsetMinutes: number; exitOffsetMinutes: number; margin: number };
    windows: { firstDay: string; label: string; chainLength: number; hours: number; energyKwh: number }[];
    requirements: {
      chainLength: number;
      basis: "measured" | "scaled";
      energyKwh: number;
      usableRequiredKwh: number;
      nominalRequiredKwh: number;
      futureOccurrences: number;
      nextOccurrences: string[];
    }[];
  };
}

const wallOfDay = (day: number): WallTime => ({ wall: day * MS_PER_DAY });
const yearOfDay = (day: number) => new Date(day * MS_PER_DAY).getUTCFullYear();

interface OverviewLabels {
  hebrewOf: (day: number) => string;
  weekday: (w: number) => string;
  season: (s: number) => string;
  period: (peak: number) => string;
}

/** Columns of the overview: the five group labels, then the hour and its figures. */
const OV = {
  year: 0,
  season: 1,
  date: 2,
  weekday: 3,
  hebrew: 4,
  hour: 5,
  period: 6,
  peak: 7,
  off: 8,
  price: 9,
  cost: 10,
};

/**
 * The overview table (ANL-12): year › season › day (with its Hebrew date) › hour, every hour's consumption in
 * its tariff period's column, and a total row under each day, each season block and each year. The group
 * labels are merged down their rows, and the rows are an outline that folds to day, season or year totals.
 */
export function overviewSheet(
  t: Translator,
  m: { name: string; ctx: HourContext; load: HourlySeries; prices: Float64Array },
  labels: OverviewLabels,
): SheetSpec {
  const { ctx, load, prices } = m;
  const rows: Cell[][] = [];
  const outline: number[] = [];
  const merges: NonNullable<SheetSpec["merges"]> = [];
  interface Acc {
    first: number;
    peak: number;
    off: number;
    cost: number;
  }
  const acc = (): Acc => ({ first: rows.length, peak: 0, off: 0, cost: 0 });
  const add = (a: Acc, peak: number, off: number, cost: number) => {
    a.peak += peak;
    a.off += off;
    a.cost += cost;
  };
  /** A total row: its label from `col` to the period column, then the sums, on the fill. */
  const total = (col: number, label: string, a: Acc, level: number) => {
    const row: Cell[] = Array.from({ length: OV.cost + 1 }, (_, i) =>
      i < col ? null : { v: null, s: "total" },
    );
    row[col] = { v: label, s: "total" };
    row[OV.peak] = { v: a.peak, s: "totalDec2" };
    row[OV.off] = { v: a.off, s: "totalDec2" };
    row[OV.cost] = { v: a.cost, s: "totalIls2" };
    merges.push({ row: rows.length, col, cols: OV.period - col + 1 });
    rows.push(row);
    outline.push(level);
  };
  /** The label of a group, merged down the rows from its first to the last one so far. */
  const label = (col: number, a: Acc) => {
    if (rows.length - a.first > 1) merges.push({ row: a.first, col, rows: rows.length - a.first });
  };

  let year: Acc | null = null;
  let season: Acc | null = null;
  let day: Acc | null = null;
  let yearNo = 0;
  let seasonNo = -1;
  let dayNo = Number.NaN;
  const closeDay = () => {
    if (!day) return;
    for (const col of [OV.date, OV.weekday, OV.hebrew]) label(col, day);
    // the date as the date column shows it
    const d = new Date(dayNo * MS_PER_DAY);
    const pad = (n: number) => String(n).padStart(2, "0");
    const date = `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
    total(OV.date, t.t("export.totalDay", { date }), day, 2);
    day = null;
  };
  const closeSeason = () => {
    closeDay();
    if (!season) return;
    label(OV.season, season);
    total(
      OV.season,
      t.t("export.totalSeason", { season: labels.season(seasonNo), year: String(yearNo) }),
      season,
      1,
    );
    season = null;
  };
  const closeYear = () => {
    closeSeason();
    if (!year) return;
    label(OV.year, year);
    total(OV.year, t.t("export.totalYear", { year: String(yearNo) }), year, 0);
    year = null;
  };

  for (let i = 0; i < ctx.grid.length; i++) {
    const d = ctx.day[i]!;
    const y = yearOfDay(d);
    const sn = ctx.season[i]!;
    if (year && y !== yearNo) closeYear();
    else if (season && sn !== seasonNo) closeSeason();
    else if (day && d !== dayNo) closeDay();
    const row: Cell[] = Array.from({ length: OV.cost + 1 }, () => null);
    if (!year) {
      year = acc();
      yearNo = y;
      row[OV.year] = { v: y, s: "group" };
    }
    if (!season) {
      season = acc();
      seasonNo = sn;
      row[OV.season] = { v: labels.season(sn), s: "group" };
    }
    if (!day) {
      day = acc();
      dayNo = d;
      row[OV.date] = { v: wallOfDay(d), s: "groupDate" };
      row[OV.weekday] = { v: labels.weekday(ctx.weekday[i]!), s: "group" };
      row[OV.hebrew] = { v: labels.hebrewOf(d), s: "group" };
    }
    const x = load.values[i]!;
    const ok = Number.isFinite(x);
    const peak = ctx.peak[i]!;
    const price = prices[i]!;
    row[OV.hour] = `${String(ctx.hour[i]!).padStart(2, "0")}:00`;
    row[OV.period] = labels.period(peak);
    row[OV.peak] = ok && peak ? x : null;
    row[OV.off] = ok && !peak ? x : null;
    row[OV.price] = price;
    row[OV.cost] = ok ? x * price : null;
    rows.push(row);
    outline.push(3);
    if (ok) for (const a of [day, season, year]) add(a, peak ? x : 0, peak ? 0 : x, x * price);
  }
  closeYear();

  return {
    name: t.t("export.overview"),
    title: m.name,
    notes: [t.t("export.overviewNote")],
    columns: [
      { header: t.t("export.col.year"), width: 7 },
      { header: t.t("export.col.season"), width: 8 },
      { header: t.t("export.col.date"), width: 11, style: "date" },
      { header: t.t("export.col.weekday"), width: 7 },
      { header: t.t("export.col.hebrewDate"), width: 17 },
      { header: t.t("export.col.hour"), width: 7 },
      { header: t.t("export.col.period"), width: 7 },
      { header: t.t("export.col.peakKwh"), width: 12, style: "dec2" },
      { header: t.t("export.col.offPeakKwh"), width: 12, style: "dec2" },
      { header: t.t("export.col.price"), width: 15, style: "dec4" },
      { header: t.t("export.col.cost"), width: 14, style: "ils2" },
    ],
    rows,
    merges,
    outline,
    filter: false,
  };
}

/**
 * The meter-file workbook (F-07, ANL-12): the overview table folded by year, season and day; every hour with
 * its calendar, tariff period, price and cost (with filters and a colour scale); daily and monthly totals,
 * peak-day statistics, exception days, the Shabbat and holiday windows, the source and its quality, and the
 * tariff structure used.
 */
export function meterWorkbook(t: Translator, m: MeterForExport): SheetSpec[] {
  const { ctx, load, prices } = m;
  const n = ctx.grid.length;
  const hebrew = new Map<number, string>();
  const hebrewOf = (day: number) => {
    let h = hebrew.get(day);
    if (h === undefined) {
      h = formatHebrewDate(hebrewFromDays(day));
      hebrew.set(day, h);
    }
    return h;
  };
  const weekday = (w: number) => t.t(`export.weekday.${w}` as MessageKey);
  const dayType = (d: number) => t.t(`export.dayType.${d}` as MessageKey);
  const season = (s: number) => t.t(`season.${SEASONS[s] ?? "winter"}` as MessageKey);
  const yes = t.t("common.yes");
  const period = (peak: number) => (peak ? t.t("export.peak") : t.t("export.offPeak"));

  // ---- hourly ----
  const hourly: Cell[][] = [];
  const daily = new Map<
    number,
    {
      weekday: number;
      dayType: number;
      kwh: number;
      peak: number;
      off: number;
      cost: number;
      missing: number;
    }
  >();
  for (let i = 0; i < n; i++) {
    const day = ctx.day[i]!;
    const x = load.values[i]!;
    const ok = Number.isFinite(x);
    const price = prices[i]!;
    hourly.push([
      { wall: day * MS_PER_DAY + ctx.hour[i]! * 3_600_000 },
      hebrewOf(day),
      weekday(ctx.weekday[i]!),
      season(ctx.season[i]!),
      dayType(ctx.dayType[i]!),
      period(ctx.peak[i]!),
      ok ? x : null,
      price,
      ok ? x * price : null,
      ok ? null : yes,
    ]);
    const d = daily.get(day) ?? {
      weekday: ctx.weekday[i]!,
      dayType: ctx.dayType[i]!,
      kwh: 0,
      peak: 0,
      off: 0,
      cost: 0,
      missing: 0,
    };
    if (ok) {
      d.kwh += x;
      if (ctx.peak[i]) d.peak += x;
      else d.off += x;
      d.cost += x * price;
    } else d.missing++;
    daily.set(day, d);
  }

  /** Shabbat, the holidays and the other special days of the calendar on a day. */
  const specialName = (day: number, wd: number) => {
    const names = dayNamesHe(day);
    if (wd === 6) names.push(t.t("export.weekday.6"));
    return names.join(", ");
  };
  const dailyRows: Cell[][] = [...daily.entries()].map(([day, d]) => [
    wallOfDay(day),
    hebrewOf(day),
    weekday(d.weekday),
    dayType(d.dayType),
    specialName(day, d.weekday) || null,
    d.kwh,
    d.peak,
    d.off,
    d.cost,
    d.missing || null,
  ]);

  const agg = aggregate(ctx, load, prices);
  const monthly: Cell[][] = agg.byMonth.map((mo) => [
    mo.month,
    mo.kwh,
    mo.peakKwh,
    mo.offPeakKwh,
    mo.costIls,
    mo.hours,
    mo.missingHours || null,
  ]);

  const peakStats = peakDayStatistics(ctx, load, prices);
  const statRows: Cell[][] = peakStats.flatMap((p) => {
    const name =
      p.season === "combined" ? t.t("export.season.combined") : t.t(`season.${p.season}` as MessageKey);
    return [
      [
        name,
        t.t("export.consumption"),
        p.consumption.count,
        p.consumption.median,
        p.consumption.trimmedMean,
        p.consumption.topMean,
        p.consumption.bottomMean,
      ],
      [
        name,
        t.t("export.costPeak"),
        p.cost.count,
        p.cost.median,
        p.cost.trimmedMean,
        p.cost.topMean,
        p.cost.bottomMean,
      ],
    ];
  });

  const exceptions: Cell[][] = exceptionDays(ctx, load).map((e) => [
    { wall: Date.parse(`${e.date}T00:00:00Z`) },
    t.t(`export.kind.${e.kind}` as MessageKey),
    e.kwh,
    e.direction ? t.t(`export.direction.${e.direction}` as MessageKey) : null,
    e.reason,
  ]);

  // ---- tariff structure: each (season, day type, period, price) with its hours and dates ----
  interface Band {
    season: number;
    dayType: number;
    peak: number;
    price: number;
    hours: Set<number>;
    first: number;
    last: number;
  }
  const bands = new Map<string, Band>();
  for (let i = 0; i < n; i++) {
    const key = `${ctx.season[i]}|${ctx.dayType[i]}|${ctx.peak[i]}|${prices[i]!.toFixed(6)}`;
    const day = ctx.day[i]!;
    const b = bands.get(key) ?? {
      season: ctx.season[i]!,
      dayType: ctx.dayType[i]!,
      peak: ctx.peak[i]!,
      price: prices[i]!,
      hours: new Set<number>(),
      first: day,
      last: day,
    };
    b.hours.add(ctx.hour[i]!);
    b.first = Math.min(b.first, day);
    b.last = Math.max(b.last, day);
    bands.set(key, b);
  }
  const hourRanges = (hours: Set<number>) => {
    const sorted = [...hours].sort((a, b) => a - b);
    const out: string[] = [];
    let start = sorted[0]!;
    let prev = start;
    for (const h of [...sorted.slice(1), Number.NaN]) {
      if (h === prev + 1) {
        prev = h;
        continue;
      }
      out.push(`${String(start).padStart(2, "0")}:00–${String((prev + 1) % 24).padStart(2, "0")}:00`);
      start = h;
      prev = h;
    }
    return out.join(", ");
  };
  const tariffRows: Cell[][] = [...bands.values()]
    .sort((a, b) => a.season - b.season || a.dayType - b.dayType || b.peak - a.peak || a.first - b.first)
    .map((b) => [
      season(b.season),
      dayType(b.dayType),
      period(b.peak),
      hourRanges(b.hours),
      b.price,
      wallOfDay(b.first),
      wallOfDay(b.last),
    ]);

  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const missingHours = [...daily.values()].reduce((s, d) => s + d.missing, 0);
  const sourceRows: Cell[][] = [
    [{ v: t.t("export.src.file"), s: "label" }, m.name],
    [
      { v: t.t("export.src.period"), s: "label" },
      `${t.date(`${m.from}T12:00:00Z`)} – ${t.date(`${m.to}T12:00:00Z`)}`,
    ],
    [
      { v: t.t("export.src.coverage"), s: "label" },
      { v: m.coverage, s: "pct" },
    ],
    [
      { v: t.t("export.src.missing"), s: "label" },
      { v: missingHours, s: "int" },
    ],
    [
      { v: t.t("export.src.resolution"), s: "label" },
      { v: m.quality.resolutionMinutes, s: "int" },
    ],
    [
      { v: t.t("export.src.meters"), s: "label" },
      m.quality.meters.map((x) => `${x.code} (${x.role}, ${x.readings})`).join("; "),
    ],
    [
      { v: t.t("export.src.tariff"), s: "label" },
      t.t(
        m.tariff === "site"
          ? "export.src.tariffSite"
          : m.tariff === "chosen"
            ? "export.src.tariffChosen"
            : m.tariff === "analysis"
              ? "export.src.tariffAnalysis"
              : "export.src.tariffDefault",
      ),
    ],
    [{ v: t.t("export.src.holyLocation"), s: "label" }, m.holyLocation],
    [{ v: t.t("export.src.pack"), s: "label" }, m.regulationVersion],
    ...m.quality.warnings.map((w): Cell[] => [{ v: t.t("export.src.warning"), s: "label" }, w.message]),
  ];

  const holy = m.holy;
  const offset = (minutes: number) =>
    minutes === 0
      ? t.t("holy.offset.at")
      : t.t(minutes < 0 ? "holy.offset.before" : "holy.offset.after", { n: String(Math.abs(minutes)) });
  const chainLabel = (k: number) =>
    k <= 3 ? t.t(`holy.chain.${k}` as MessageKey) : t.t("holy.chain.n", { n: String(k) });

  return [
    overviewSheet(t, m, { hebrewOf, weekday, season, period }),
    {
      name: t.t("export.hourly"),
      title: m.name,
      notes: [t.t("export.hourlyNote")],
      columns: [
        { header: t.t("export.col.time"), width: 17, style: "datetime" },
        { header: t.t("export.col.hebrewDate"), width: 18 },
        { header: t.t("export.col.weekday"), width: 8 },
        { header: t.t("export.col.season"), width: 8 },
        { header: t.t("export.col.dayType"), width: 13 },
        { header: t.t("export.col.period"), width: 8 },
        { header: t.t("export.col.kwh"), width: 13, style: "dec2" },
        { header: t.t("export.col.price"), width: 15, style: "dec4" },
        { header: t.t("export.col.cost"), width: 13, style: "ils2" },
        { header: t.t("export.col.missing"), width: 10 },
      ],
      rows: hourly,
      colorScale: [6],
    },
    {
      name: t.t("export.daily"),
      title: m.name,
      columns: [
        { header: t.t("export.col.date"), width: 12, style: "date" },
        { header: t.t("export.col.hebrewDate"), width: 18 },
        { header: t.t("export.col.weekday"), width: 8 },
        { header: t.t("export.col.dayType"), width: 13 },
        { header: t.t("export.col.special"), width: 18 },
        { header: t.t("export.col.kwh"), width: 13, style: "dec1" },
        { header: t.t("export.col.peakKwh"), width: 13, style: "dec1" },
        { header: t.t("export.col.offPeakKwh"), width: 13, style: "dec1" },
        { header: t.t("export.col.cost"), width: 13, style: "ils" },
        { header: t.t("export.col.missingHours"), width: 10, style: "int" },
      ],
      rows: dailyRows,
      colorScale: [5],
    },
    {
      name: t.t("export.monthly"),
      title: m.name,
      columns: [
        { header: t.t("export.col.month"), width: 10 },
        { header: t.t("export.col.kwh"), width: 14, style: "int" },
        { header: t.t("export.col.peakKwh"), width: 14, style: "int" },
        { header: t.t("export.col.offPeakKwh"), width: 14, style: "int" },
        { header: t.t("export.col.cost"), width: 14, style: "ils" },
        { header: t.t("export.col.hours"), width: 8, style: "int" },
        { header: t.t("export.col.missingHours"), width: 10, style: "int" },
      ],
      rows: monthly,
      colorScale: [1],
    },
    {
      name: t.t("export.peakDays"),
      title: m.name,
      columns: [
        { header: t.t("export.col.season"), width: 10 },
        { header: t.t("export.col.measure"), width: 30 },
        { header: t.t("export.col.days"), width: 8, style: "int" },
        { header: t.t("export.col.median"), width: 12, style: "dec1" },
        { header: t.t("export.col.trimmed"), width: 12, style: "dec1" },
        { header: t.t("export.col.top"), width: 14, style: "dec1" },
        { header: t.t("export.col.bottom"), width: 14, style: "dec1" },
      ],
      rows: statRows,
    },
    {
      name: t.t("export.exceptions"),
      title: m.name,
      columns: [
        { header: t.t("export.col.date"), width: 12, style: "date" },
        { header: t.t("export.col.kind"), width: 16 },
        { header: t.t("export.col.kwh"), width: 13, style: "dec1" },
        { header: t.t("export.col.direction"), width: 14 },
        { header: t.t("export.col.reason"), width: 30 },
      ],
      rows: exceptions,
    },
    {
      name: t.t("export.holyWindows"),
      title: m.name,
      notes: [
        t.t("holy.window", {
          entry: offset(holy.settings.entryOffsetMinutes),
          exit: offset(holy.settings.exitOffsetMinutes),
        }),
        t.t("holy.disclaimer"),
      ],
      columns: [
        { header: t.t("export.col.date"), width: 12, style: "date" },
        { header: t.t("export.col.holyName"), width: 28 },
        { header: t.t("export.col.chainDays"), width: 10, style: "int" },
        { header: t.t("holy.hours"), width: 8, style: "dec1" },
        { header: t.t("export.col.kwh"), width: 13, style: "dec1" },
      ],
      rows: holy.windows.map((w): Cell[] => [
        { wall: Date.parse(`${w.firstDay}T00:00:00Z`) },
        w.label,
        w.chainLength,
        w.hours,
        w.energyKwh,
      ]),
      colorScale: [4],
    },
    {
      name: t.t("export.holyNeeds"),
      title: m.name,
      notes: [t.t("export.holyMargin", { margin: pct(holy.settings.margin) }), t.t("holy.disclaimer")],
      columns: [
        { header: t.t("holy.chainLength"), width: 16 },
        { header: t.t("holy.maxEnergy"), width: 14, style: "dec1" },
        { header: t.t("holy.basis"), width: 10 },
        { header: t.t("holy.usable"), width: 16, style: "dec1" },
        { header: t.t("holy.nominal"), width: 16, style: "dec1" },
        { header: t.t("holy.future"), width: 14, style: "int" },
        { header: t.t("holy.next"), width: 12, style: "date" },
      ],
      rows: holy.requirements.map((q): Cell[] => [
        chainLabel(q.chainLength),
        q.energyKwh,
        t.t(`holy.basis.${q.basis}` as MessageKey),
        q.usableRequiredKwh,
        q.nominalRequiredKwh,
        q.futureOccurrences,
        q.nextOccurrences[0] ? { wall: Date.parse(`${q.nextOccurrences[0]}T00:00:00Z`) } : null,
      ]),
      filter: false,
    },
    {
      name: t.t("export.source"),
      title: m.name,
      columns: [
        { header: t.t("export.metric"), width: 26 },
        { header: t.t("export.value"), width: 60 },
      ],
      rows: sourceRows,
      filter: false,
    },
    {
      name: t.t("export.tariff"),
      title: m.name,
      notes: [t.t("export.tariffNote")],
      columns: [
        { header: t.t("export.col.season"), width: 8 },
        { header: t.t("export.col.dayType"), width: 13 },
        { header: t.t("export.col.period"), width: 8 },
        { header: t.t("export.col.hours"), width: 26 },
        { header: t.t("export.col.price"), width: 15, style: "dec4" },
        { header: t.t("export.col.from"), width: 12, style: "date" },
        { header: t.t("export.col.to"), width: 12, style: "date" },
      ],
      rows: tariffRows,
    },
  ];
}
