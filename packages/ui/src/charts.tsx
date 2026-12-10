import type { ReactNode } from "react";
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

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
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
