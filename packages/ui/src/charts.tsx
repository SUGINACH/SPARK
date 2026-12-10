import { useEffect, useRef, useState, type ReactNode } from "react";
import { TableScroll } from "./components";

/**
 * Small SVG charts with Hebrew labels and a data-table alternative for each (WCAG, docs/product/02 §8.6).
 * Colours carry the tariff language: peak = magenta, off-peak = slate, production = amber.
 */

const COLORS = {
  peak: "var(--sp-peak)",
  offPeak: "var(--sp-offpeak)",
  sun: "var(--sp-sun)",
  ink: "var(--sp-ink)",
};

interface TableAlt {
  caption: string;
  headers: string[];
  rows: (string | number)[][];
}

function DataTable({ summary, table }: { summary: string; table: TableAlt }) {
  return (
    <details>
      <summary>{summary}</summary>
      <TableScroll label={table.caption}>
        <table className="sp-table">
          <caption className="sp-visually-hidden">{table.caption}</caption>
          <thead>
            <tr>
              {table.headers.map((h, i) => (
                <th key={h} className={i > 0 ? "sp-num" : undefined} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} className={j > 0 ? "sp-num" : undefined}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </details>
  );
}

const NICE_STEPS = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/** The smallest "round" number ≥ v (1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8 × a power of ten). */
export function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return NICE_STEPS.find((s) => m <= s + 1e-9)! * p;
}

export interface StackedBar {
  label: string;
  /** Optional second line under the label, e.g. the year on January and on the first bar. */
  group?: string;
  /** Bottom segment (off-peak) and top segment (peak). */
  offPeak: number;
  peak: number;
}

/** Monthly consumption, stacked off-peak / peak. Bars run along the reading direction. */
export function StackedBars({
  bars,
  title,
  legend,
  format,
  tableSummary,
  headers,
  dir = "rtl",
  scaleFormat,
}: {
  bars: StackedBar[];
  title: string;
  legend: { peak: string; offPeak: string };
  format: (v: number) => string;
  /** Format of the scale label at the top (defaults to `format`); include the unit here. */
  scaleFormat?: (v: number) => string;
  tableSummary: string;
  headers: [string, string, string, string];
  /** Reading direction: the first bar sits at the start edge. Set explicitly so SVG text anchors are deterministic. */
  dir?: "rtl" | "ltr";
}) {
  const w = 640;
  const h = 236;
  const pad = { top: 22, bottom: 40, side: 8 };
  const startX = dir === "rtl" ? w - pad.side : pad.side;
  const step = dir === "rtl" ? -1 : 1;
  const max = niceMax(Math.max(1, ...bars.map((b) => b.offPeak + b.peak)));
  const slot = (w - pad.side * 2) / Math.max(1, bars.length);
  const bw = Math.min(36, slot * 0.6);
  const y = (v: number) => pad.top + (h - pad.top - pad.bottom) * (1 - v / max);
  return (
    <figure className="sp-chart" style={{ margin: 0 }}>
      <figcaption className="sp-chart__legend">
        <span>
          <span className="sp-chart__key" style={{ background: COLORS.offPeak }} />
          {legend.offPeak}
        </span>
        <span>
          <span className="sp-chart__key" style={{ background: COLORS.peak }} />
          {legend.peak}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={title} style={{ direction: dir }}>
        {[0.5, 1].map((f) => (
          <line
            key={f}
            x1={pad.side}
            x2={w - pad.side}
            y1={y(max * f)}
            y2={y(max * f)}
            stroke="var(--sp-line)"
          />
        ))}
        {bars.map((b, i) => {
          // the first bar sits at the start edge of the reading direction
          const cx = startX + step * slot * (i + 0.5);
          const yOff = y(b.offPeak);
          const yTop = y(b.offPeak + b.peak);
          return (
            <g key={`${b.group ?? ""}${b.label}-${i}`}>
              <rect
                x={cx - bw / 2}
                y={yOff}
                width={bw}
                height={Math.max(0, h - pad.bottom - yOff)}
                fill={COLORS.offPeak}
                rx={2}
              />
              <rect
                x={cx - bw / 2}
                y={yTop}
                width={bw}
                height={Math.max(0, yOff - yTop)}
                fill={COLORS.peak}
                rx={2}
              />
              <text x={cx} y={h - pad.bottom + 15} textAnchor="middle" fontSize="11" fill="var(--sp-muted)">
                {b.label}
              </text>
              {b.group ? (
                <text
                  x={cx}
                  y={h - pad.bottom + 30}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="600"
                  fill="var(--sp-ink-2)"
                >
                  {b.group}
                </text>
              ) : null}
            </g>
          );
        })}
        <text x={startX} y={pad.top - 8} textAnchor="start" fontSize="11" fill="var(--sp-muted)">
          {(scaleFormat ?? format)(max)}
        </text>
      </svg>
      <DataTable
        summary={tableSummary}
        table={{
          caption: title,
          headers,
          rows: bars.map((b) => [
            b.group ? `${b.label} ${b.group}` : b.label,
            format(b.offPeak),
            format(b.peak),
            format(b.offPeak + b.peak),
          ]),
        }}
      />
    </figure>
  );
}

/** Average consumption by hour of day (0..23) on a clock axis, peak hours highlighted. */
export function HourBars({
  values,
  peakHours,
  title,
  format,
  tableSummary,
  headers,
}: {
  values: number[];
  peakHours: readonly number[];
  title: string;
  format: (v: number) => string;
  tableSummary: string;
  headers: [string, string];
}) {
  const w = 640;
  const h = 180;
  const pad = { top: 10, bottom: 24, side: 8 };
  const max = niceMax(Math.max(0.001, ...values));
  const slot = (w - pad.side * 2) / 24;
  const peak = new Set(peakHours);
  return (
    <figure className="sp-chart" style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={title} style={{ direction: "ltr" }}>
        {values.map((v, hour) => {
          const bh = ((h - pad.top - pad.bottom) * v) / max;
          return (
            <g key={hour}>
              <rect
                x={pad.side + slot * hour + slot * 0.15}
                y={h - pad.bottom - bh}
                width={slot * 0.7}
                height={bh}
                fill={peak.has(hour) ? COLORS.peak : COLORS.offPeak}
                rx={2}
              />
              {hour % 3 === 0 ? (
                <text
                  x={pad.side + slot * (hour + 0.5)}
                  y={h - 6}
                  textAnchor="middle"
                  fontSize="11"
                  fill="var(--sp-muted)"
                >
                  {String(hour).padStart(2, "0")}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <DataTable
        summary={tableSummary}
        table={{ caption: title, headers, rows: values.map((v, hour) => [`${hour}:00`, format(v)]) }}
      />
    </figure>
  );
}

/** Day × hour heat map (one row per day, oldest at the top), with a colour scale from paper to ink. */
export function Heatmap({
  days,
  title,
  note,
}: {
  /** One entry per day: its label and 24 values (null = missing). */
  days: { label: string; values: (number | null)[] }[];
  title: string;
  note?: ReactNode;
}) {
  const cell = 6;
  const w = 24 * cell;
  const h = days.length * 2;
  let max = 0;
  for (const d of days) for (const v of d.values) if (v !== null && v > max) max = v;
  const color = (v: number | null) => {
    if (v === null) return "var(--sp-danger-soft)";
    const t = max > 0 ? v / max : 0;
    // paper → slate → ink
    const a = Math.round(246 - t * 226);
    const b = Math.round(248 - t * 212);
    const c = Math.round(250 - t * 192);
    return `rgb(${a},${b},${c})`;
  };
  return (
    <figure className="sp-chart" style={{ margin: 0 }}>
      <svg
        viewBox={`0 0 ${w} ${Math.max(h, 10)}`}
        role="img"
        aria-label={title}
        preserveAspectRatio="none"
        style={{ direction: "ltr", blockSize: "16rem" }}
      >
        {days.map((d, row) =>
          d.values.map((v, hour) => (
            <rect
              key={`${row}-${hour}`}
              x={hour * cell}
              y={row * 2}
              width={cell}
              height={2}
              fill={color(v)}
            />
          )),
        )}
      </svg>
      {note ? (
        <figcaption className="sp-muted" style={{ fontSize: "var(--sp-step--1)" }}>
          {note}
        </figcaption>
      ) : null}
    </figure>
  );
}

export interface CashflowYear {
  label: string;
  value: number;
  cumulative: number;
}

/**
 * Yearly cash flow as bars (negative years in red) with the cumulative position as a line, year 0 at the
 * start edge of the reading direction. The zero line is drawn; label ticks every `labelEvery` years.
 */
export function CashflowChart({
  years,
  title,
  legend,
  format,
  tableSummary,
  headers,
  dir = "rtl",
  labelEvery = 5,
}: {
  years: CashflowYear[];
  title: string;
  legend: { yearly: string; cumulative: string };
  format: (v: number) => string;
  tableSummary: string;
  headers: [string, string, string];
  dir?: "rtl" | "ltr";
  labelEvery?: number;
}) {
  const w = 640;
  const h = 240;
  const pad = { top: 22, bottom: 26, side: 8 };
  const all = years.flatMap((y) => [y.value, y.cumulative]);
  const hi = niceMax(Math.max(1, ...all));
  const lowest = Math.min(0, ...all);
  const lo = lowest < 0 ? -niceMax(-lowest) : 0;
  const y = (v: number) => pad.top + (h - pad.top - pad.bottom) * ((hi - v) / (hi - lo));
  const slot = (w - pad.side * 2) / Math.max(1, years.length);
  const bw = Math.max(2, Math.min(18, slot * 0.6));
  const startX = dir === "rtl" ? w - pad.side : pad.side;
  const step = dir === "rtl" ? -1 : 1;
  const cx = (i: number) => startX + step * slot * (i + 0.5);
  const line = years
    .map((yr, i) => `${i === 0 ? "M" : "L"}${cx(i).toFixed(1)},${y(yr.cumulative).toFixed(1)}`)
    .join(" ");
  return (
    <figure className="sp-chart" style={{ margin: 0 }}>
      <figcaption className="sp-chart__legend">
        <span>
          <span className="sp-chart__key" style={{ background: COLORS.offPeak }} />
          {legend.yearly}
        </span>
        <span>
          <span className="sp-chart__key sp-chart__key--line" style={{ background: COLORS.ink }} />
          {legend.cumulative}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={title} style={{ direction: dir }}>
        <line x1={pad.side} x2={w - pad.side} y1={y(0)} y2={y(0)} stroke="var(--sp-line-strong)" />
        {years.map((yr, i) => {
          const top = Math.min(y(0), y(yr.value));
          const height = Math.abs(y(0) - y(yr.value));
          return (
            <g key={`${yr.label}-${i}`}>
              <rect
                x={cx(i) - bw / 2}
                y={top}
                width={bw}
                height={height}
                fill={yr.value < 0 ? "var(--sp-danger)" : COLORS.offPeak}
                rx={1.5}
              />
              {i % labelEvery === 0 || i === years.length - 1 ? (
                <text x={cx(i)} y={h - 8} textAnchor="middle" fontSize="11" fill="var(--sp-muted)">
                  {yr.label}
                </text>
              ) : null}
            </g>
          );
        })}
        <path d={line} fill="none" stroke={COLORS.ink} strokeWidth={2} />
        <text x={startX} y={pad.top - 8} textAnchor="start" fontSize="11" fill="var(--sp-muted)">
          {format(hi)}
        </text>
        {lo < 0 ? (
          // at the end edge: the start edge holds year 0, usually the deepest bar
          <text
            x={dir === "rtl" ? pad.side : w - pad.side}
            y={h - pad.bottom - 4}
            textAnchor="end"
            fontSize="11"
            fill="var(--sp-muted)"
          >
            {format(lo)}
          </text>
        ) : null}
      </svg>
      <DataTable
        summary={tableSummary}
        table={{
          caption: title,
          headers,
          rows: years.map((yr) => [yr.label, format(yr.value), format(yr.cumulative)]),
        }}
      />
    </figure>
  );
}

export interface BarItem {
  /** Shown under some bars and in the table. */
  label: string;
  value: number;
  /** Drawn in the accent colour (e.g. the window that sets the requirement). */
  highlight?: boolean;
}

/** The element's width in CSS pixels, so a chart can draw at 1 unit = 1px and keep its text readable. */
function useWidth(fallback: number) {
  const ref = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) setWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/**
 * One bar per item, the first at the start edge of the reading direction, with a data-table alternative.
 * Drawn at the container's own width, so labels stay at 12px on a phone and on a wide screen.
 */
export function BarSeries({
  items,
  title,
  format,
  scaleFormat,
  tableSummary,
  headers,
  dir = "rtl",
}: {
  items: BarItem[];
  title: string;
  format: (v: number) => string;
  scaleFormat?: (v: number) => string;
  tableSummary: string;
  headers: [string, string];
  dir?: "rtl" | "ltr";
}) {
  const [ref, w] = useWidth(640);
  const h = 220;
  const pad = { top: 24, bottom: 26, side: 36 };
  const max = niceMax(Math.max(1, ...items.map((i) => i.value)));
  const y = (v: number) => pad.top + (h - pad.top - pad.bottom) * (1 - v / max);
  const slot = (w - pad.side * 2) / Math.max(1, items.length);
  const bw = Math.max(1.5, Math.min(18, slot * 0.7));
  // a date label is about 64px wide at 12px; keep a gap between neighbours
  const labelEvery = Math.max(1, Math.ceil(76 / Math.max(slot, 1)));
  const startX = dir === "rtl" ? w - pad.side : pad.side;
  const step = dir === "rtl" ? -1 : 1;
  return (
    <figure className="sp-chart" style={{ margin: 0 }} ref={ref}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={title}
        style={{ direction: dir, maxBlockSize: `${h}px` }}
      >
        <line x1={pad.side} x2={w - pad.side} y1={y(0)} y2={y(0)} stroke="var(--sp-line-strong)" />
        {items.map((it, i) => {
          const cx = startX + step * slot * (i + 0.5);
          return (
            <g key={`${it.label}-${i}`}>
              <rect
                x={cx - bw / 2}
                y={y(it.value)}
                width={bw}
                height={Math.max(0, y(0) - y(it.value))}
                fill={it.highlight ? COLORS.peak : COLORS.offPeak}
                rx={1}
              />
              {i % labelEvery === 0 ? (
                <text x={cx} y={h - 8} textAnchor="middle" fontSize="12" fill="var(--sp-muted)">
                  {it.label}
                </text>
              ) : null}
            </g>
          );
        })}
        <text x={startX} y={pad.top - 10} textAnchor="start" fontSize="12" fill="var(--sp-muted)">
          {(scaleFormat ?? format)(max)}
        </text>
      </svg>
      <DataTable
        summary={tableSummary}
        table={{ caption: title, headers, rows: items.map((it) => [it.label, format(it.value)]) }}
      />
    </figure>
  );
}

/**
 * Tick values inside [lo, hi] in steps of 1, 2, 2.5 or 5 × 10^k: the step whose tick count is closest to
 * `count` (the fewer ticks on a tie).
 */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  if (!(hi > lo)) return [lo];
  const p = 10 ** Math.floor(Math.log10((hi - lo) / Math.max(1, count - 1)));
  const ticksFor = (step: number) => {
    const out: number[] = [];
    for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++)
      out.push(k === 0 ? 0 : k * step);
    return out;
  };
  let best: number[] = [];
  for (const m of [10, 5, 2.5, 2, 1]) {
    const t = ticksFor(m * p);
    if (best.length === 0 || Math.abs(t.length - count) < Math.abs(best.length - count)) best = t;
  }
  return best;
}

/** A rounded axis domain that covers [lo, hi], with a tick every nice step (about `count` ticks). */
export function niceScale(lo: number, hi: number, count = 5): { lo: number; hi: number; ticks: number[] } {
  if (!(hi > lo)) return { lo: lo - 1, hi: hi + 1, ticks: [lo] };
  const p = 10 ** Math.floor(Math.log10((hi - lo) / Math.max(1, count - 1)));
  let best: { lo: number; hi: number; ticks: number[] } | null = null;
  for (const m of [10, 5, 2.5, 2, 1]) {
    const step = m * p;
    const a = Math.floor(lo / step + 1e-9);
    const b = Math.ceil(hi / step - 1e-9);
    const ticks = Array.from({ length: b - a + 1 }, (_, k) => (a + k === 0 ? 0 : (a + k) * step));
    if (!best || Math.abs(ticks.length - count) < Math.abs(best.ticks.length - count)) {
      best = { lo: a * step, hi: b * step, ticks };
    }
  }
  return best!;
}

/** A horizontal bar from `base` to `end`: square where it leaves the base line, rounded at the data end. */
function hbarPath(base: number, end: number, y: number, h: number, r = 4): string {
  const s = end >= base ? 1 : -1;
  const rr = Math.min(r, Math.abs(end - base), h / 2);
  return (
    `M${base},${y} H${end - s * rr} Q${end},${y} ${end},${y + rr} V${y + h - rr} ` +
    `Q${end},${y + h} ${end - s * rr},${y + h} H${base} Z`
  );
}

/** Polarity against the base case: a warm and a cool pole, the base itself in gray (validated pair). */
const LOWER = "var(--sp-peak)";
const HIGHER = "#2b6cb0";

export interface TornadoRow {
  label: string;
  /** The outcome with the variable at its low and at its high value. */
  atLow: number;
  atHigh: number;
  /** How the two values of the variable are written, e.g. "−10%" and "+10%" (isolated for bidi). */
  lowLabel: string;
  highLabel: string;
}

/**
 * One-at-a-time sensitivity: one row per variable, a bar from the base outcome to the outcome at each of the
 * variable's two values, warm where the outcome falls below the base and cool where it rises. Each bar end
 * names the variable's value; the axis, the native tooltip and the table carry the outcomes.
 */
export function Tornado({
  rows,
  base,
  title,
  format,
  scaleFormat,
  legend,
  tableSummary,
  headers,
  dir = "rtl",
}: {
  rows: TornadoRow[];
  base: number;
  title: string;
  format: (v: number) => string;
  scaleFormat: (v: number) => string;
  legend: { lower: string; higher: string; base: string };
  tableSummary: string;
  headers: [string, string, string, string, string];
  dir?: "rtl" | "ltr";
}) {
  const [ref, w] = useWidth(640);
  const wide = w >= 560;
  const labelW = wide ? Math.min(220, Math.round(w * 0.3)) : 0;
  const endPad = 56; // room for the value written beyond each bar end
  const barH = 16;
  const rowH = wide ? 34 : 52;
  const top = 30;
  const axisH = 28;
  const h = top + rows.length * rowH + axisH;
  // the plot sits between the labels (at the start edge) and the end edge, inset for the end labels
  const px0 = dir === "rtl" ? endPad : labelW + (wide ? 12 : 0) + endPad;
  const px1 = dir === "rtl" ? w - labelW - (wide ? 12 : 0) - endPad : w - endPad;
  const values = [base, ...rows.flatMap((r) => [r.atLow, r.atHigh])];
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (!(hi > lo)) [lo, hi] = [lo - 1, hi + 1];
  const span = hi - lo;
  lo -= span * 0.04;
  hi += span * 0.04;
  // larger values lie further along the reading direction
  const x = (v: number) =>
    dir === "rtl" ? px1 - ((v - lo) / (hi - lo)) * (px1 - px0) : px0 + ((v - lo) / (hi - lo)) * (px1 - px0);
  const ticks = niceTicks(lo, hi, wide ? 5 : 3).filter((v) => v >= lo && v <= hi);
  const xb = x(base);
  // text anchored by its physical right or left edge, whatever the reading direction
  const rightEdge = dir === "rtl" ? "start" : "end";
  const leftEdge = dir === "rtl" ? "end" : "start";
  const plotBottom = top + rows.length * rowH;
  return (
    <figure className="sp-chart" style={{ margin: 0 }} ref={ref}>
      <figcaption className="sp-chart__legend">
        <span>
          <span className="sp-chart__key" style={{ background: LOWER }} />
          {legend.lower}
        </span>
        <span>
          <span className="sp-chart__key" style={{ background: HIGHER }} />
          {legend.higher}
        </span>
        <span>
          <span className="sp-chart__key sp-chart__key--rule" />
          {legend.base}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={title} style={{ direction: dir }}>
        {ticks.map((v) => (
          <g key={v}>
            <line
              x1={x(v)}
              x2={x(v)}
              y1={top - 6}
              y2={plotBottom}
              stroke={v === 0 ? "var(--sp-line-strong)" : "var(--sp-line)"}
            />
            <text x={x(v)} y={h - 8} textAnchor="middle" fontSize="12" fill="var(--sp-muted)">
              {scaleFormat(v)}
            </text>
          </g>
        ))}
        {rows.map((r, i) => {
          const y0 = top + i * rowH;
          const barY = wide ? y0 + (rowH - barH) / 2 : y0 + 24;
          // a hair inside the edge: a glyph may reach past its advance and the SVG clips at its box
          const labelX = dir === "rtl" ? w - 2 : 2;
          return (
            <g key={r.label}>
              <text
                x={labelX}
                y={wide ? y0 + rowH / 2 + 4 : y0 + 15}
                textAnchor="start"
                fontSize="13"
                fill="var(--sp-ink)"
              >
                {r.label}
              </text>
              {(
                [
                  [r.atLow, r.lowLabel],
                  [r.atHigh, r.highLabel],
                ] as const
              ).map(([v, label], k) => {
                const xe = x(v);
                if (Math.abs(xe - xb) < 0.5) return null;
                const towardsLeft = xe < xb;
                return (
                  <g key={k}>
                    <path d={hbarPath(xb, xe, barY, barH)} fill={v < base ? LOWER : HIGHER}>
                      <title>{`${r.label}, ${label}: ${format(v)}`}</title>
                    </path>
                    <text
                      x={towardsLeft ? xe - 6 : xe + 6}
                      y={barY + barH / 2 + 4}
                      textAnchor={towardsLeft ? rightEdge : leftEdge}
                      fontSize="12"
                      fill="var(--sp-muted)"
                    >
                      {label}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}
        <line x1={xb} x2={xb} y1={top - 8} y2={plotBottom + 2} stroke="var(--sp-ink)" strokeWidth={1.5} />
        <text x={xb} y={top - 14} textAnchor="middle" fontSize="12" fill="var(--sp-ink)">
          {scaleFormat(base)}
        </text>
      </svg>
      <DataTable
        summary={tableSummary}
        table={{
          caption: title,
          headers,
          rows: rows.map((r) => [r.label, r.lowLabel, format(r.atLow), r.highLabel, format(r.atHigh)]),
        }}
      />
    </figure>
  );
}

/** Categorical series colours, in a fixed order (validated: CVD and normal-vision separation, chroma). */
export const SERIES_COLORS = ["#2b6cb0", "#b3245b", "#d99a00"] as const;

export interface LineSeriesItem {
  name: string;
  values: number[];
}

/**
 * Up to three series over the same x positions (e.g. cumulative cash flow of designs), the first x at the
 * start edge. A crosshair readout follows the pointer, and the arrow keys when the chart has focus; the
 * table holds every value.
 */
export function LineSeries({
  series,
  xLabels,
  title,
  format,
  scaleFormat,
  tableSummary,
  xHeader,
  readoutLabel,
  keyboardHint,
  dir = "rtl",
  labelEvery = 5,
}: {
  series: LineSeriesItem[];
  xLabels: string[];
  title: string;
  format: (v: number) => string;
  scaleFormat: (v: number) => string;
  tableSummary: string;
  xHeader: string;
  /** The heading of the readout for an x position, e.g. "Year 7". */
  readoutLabel: (i: number) => string;
  keyboardHint: string;
  dir?: "rtl" | "ltr";
  labelEvery?: number;
}) {
  const [ref, w] = useWidth(640);
  const [at, setAt] = useState<number | null>(null);
  if (series.length > SERIES_COLORS.length) throw new Error(`At most ${SERIES_COLORS.length} series.`);
  const n = xLabels.length;
  const h = 260;
  const pad = { top: 18, bottom: 28, side: 12 };
  const all = series.flatMap((s) => s.values);
  const { lo, hi, ticks } = niceScale(Math.min(0, ...all), Math.max(0, ...all), 5);
  const y = (v: number) => pad.top + (h - pad.top - pad.bottom) * ((hi - v) / (hi - lo || 1));
  const startX = dir === "rtl" ? w - pad.side : pad.side;
  const step = dir === "rtl" ? -1 : 1;
  const plotW = w - pad.side * 2;
  const x = (i: number) => startX + step * plotW * (n > 1 ? i / (n - 1) : 0.5);
  const nearest = (px: number) => {
    const f = n > 1 ? ((px - startX) * step) / plotW : 0;
    return Math.max(0, Math.min(n - 1, Math.round(f * (n - 1))));
  };
  const move = (delta: number) => setAt((cur) => Math.max(0, Math.min(n - 1, (cur ?? n - 1) + delta)));
  const tipLeft = at === null ? 0 : Math.max(8, Math.min(w - 248, x(at) - 120));
  return (
    <figure className="sp-chart" style={{ margin: 0 }} ref={ref}>
      <figcaption className="sp-chart__legend">
        {series.map((s, i) => (
          <span key={s.name}>
            <span className="sp-chart__key sp-chart__key--line" style={{ background: SERIES_COLORS[i] }} />
            {s.name}
          </span>
        ))}
      </figcaption>
      <div
        className="sp-chart__plot"
        tabIndex={0}
        role="group"
        aria-label={`${title}. ${keyboardHint}`}
        onFocus={() => setAt((cur) => cur ?? n - 1)}
        onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          // the arrow that points along the reading direction moves forward
          const forward = dir === "rtl" ? "ArrowLeft" : "ArrowRight";
          const back = dir === "rtl" ? "ArrowRight" : "ArrowLeft";
          if (e.key === forward) move(1);
          else if (e.key === back) move(-1);
          else if (e.key === "Home") setAt(0);
          else if (e.key === "End") setAt(n - 1);
          else return;
          e.preventDefault();
        }}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt(nearest(((e.clientX - box.left) / Math.max(1, box.width)) * w));
        }}
        onPointerLeave={() => setAt(null)}
      >
        <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={title} style={{ direction: dir }}>
          {ticks.map((v) => (
            <g key={v}>
              <line
                x1={pad.side}
                x2={w - pad.side}
                y1={y(v)}
                y2={y(v)}
                stroke={v === 0 ? "var(--sp-line-strong)" : "var(--sp-line)"}
              />
              <text x={startX} y={y(v) - 4} textAnchor="start" fontSize="12" fill="var(--sp-muted)">
                {scaleFormat(v)}
              </text>
            </g>
          ))}
          {xLabels.map((label, i) =>
            i % labelEvery === 0 || i === n - 1 ? (
              <text key={label} x={x(i)} y={h - 8} textAnchor="middle" fontSize="12" fill="var(--sp-muted)">
                {label}
              </text>
            ) : null,
          )}
          {at !== null ? (
            <line x1={x(at)} x2={x(at)} y1={pad.top} y2={h - pad.bottom} stroke="var(--sp-muted)" />
          ) : null}
          {series.map((s, si) => (
            <g key={s.name}>
              <path
                d={s.values
                  .map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`)
                  .join(" ")}
                fill="none"
                stroke={SERIES_COLORS[si]}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {(at === null ? [s.values.length - 1] : [at]).map((i) =>
                s.values[i] === undefined ? null : (
                  <circle
                    key={i}
                    cx={x(i)}
                    cy={y(s.values[i]!)}
                    r={4}
                    fill={SERIES_COLORS[si]}
                    stroke="var(--sp-surface)"
                    strokeWidth={2}
                  />
                ),
              )}
            </g>
          ))}
        </svg>
        {at !== null ? (
          <div className="sp-chart__readout" style={{ left: tipLeft }} aria-live="polite">
            <div className="sp-muted">{readoutLabel(at)}</div>
            {series.map((s, si) => (
              <div key={s.name} className="sp-chart__readout-row">
                <span
                  className="sp-chart__key sp-chart__key--line"
                  style={{ background: SERIES_COLORS[si] }}
                />
                <strong>{s.values[at] === undefined ? "—" : format(s.values[at]!)}</strong>
                <span className="sp-muted">{s.name}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
      <DataTable
        summary={tableSummary}
        table={{
          caption: title,
          headers: [xHeader, ...series.map((s) => s.name)],
          rows: xLabels.map((label, i) => [
            label,
            ...series.map((s) => (s.values[i] === undefined ? "—" : format(s.values[i]!))),
          ]),
        }}
      />
    </figure>
  );
}
