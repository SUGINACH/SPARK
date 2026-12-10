import type { HourContext } from "../context/hour-context";
import { EngineError, type EngineWarning } from "../errors";
import type { HourlySeries } from "../time/grid";

/**
 * Combining consumption sources (CALC-06, DAT-09). Hierarchy: meter file (≥ 11 months) > inventory calibrated
 * to bills > annual/monthly total + property type > manual matrix > other. Weights and the deviation
 * threshold are not calibrated yet (V-33, D-13): tenant settings, defaults as in the prototype.
 */

export type SourceKind = "iec" | "inventory" | "annualTotal" | "matrix" | "other";
const RANK: SourceKind[] = ["iec", "inventory", "annualTotal", "matrix", "other"];
const CONFIDENCE = {
  iec: "high",
  inventory: "medium-high",
  annualTotal: "medium",
  matrix: "medium",
  other: "low",
} as const;

export interface LoadSource {
  kind: SourceKind;
  series: HourlySeries;
}

export interface UnifyOptions {
  /** Shape weights for the two best non-meter sources (default 0.6 / 0.4). */
  shapeWeights?: [number, number];
  deviationThreshold?: number;
  minMeterMonths?: number;
}

export interface UnifyResult {
  series: HourlySeries;
  primary: SourceKind;
  confidence: (typeof CONFIDENCE)[SourceKind];
  filledHours: number;
  totals: { kind: SourceKind; kwh: number; finiteHours: number }[];
  deviations: { kind: SourceKind; ratioToPrimary: number }[];
  warnings: EngineWarning[];
}

function sameGrid(a: HourlySeries, b: { startHour: number; length: number }) {
  return a.startHour === b.startHour && a.length === b.length;
}

export function unifySources(
  ctx: HourContext,
  sources: readonly LoadSource[],
  options: UnifyOptions = {},
): UnifyResult {
  if (sources.length === 0) throw new EngineError("NO_DATA", "No consumption source.");
  for (const s of sources) {
    if (!sameGrid(s.series, ctx.grid))
      throw new EngineError("INVALID_INPUT", `Source '${s.kind}' is not on the analysis grid.`);
  }
  const n = ctx.grid.length;
  const warnings: EngineWarning[] = [];
  const threshold = options.deviationThreshold ?? 0.15;
  const totals = sources.map((s) => {
    let kwh = 0;
    let finite = 0;
    for (const v of s.series.values)
      if (Number.isFinite(v)) {
        kwh += v;
        finite++;
      }
    return { kind: s.kind, kwh, finiteHours: finite };
  });
  const sorted = sources.slice().sort((a, b) => RANK.indexOf(a.kind) - RANK.indexOf(b.kind));
  const meter = sorted.find((s) => s.kind === "iec");
  const meterMonths = meter ? (totals.find((t) => t.kind === "iec")!.finiteHours / n) * 12 : 0;
  const values = new Float64Array(n);
  let primary: SourceKind;
  let filledHours = 0;

  if (meter && meterMonths >= (options.minMeterMonths ?? 11)) {
    primary = "iec";
    const helper = sorted.find((s) => s.kind !== "iec");
    // scale factor helper→meter over hours where both exist
    let a = 0;
    let b = 0;
    if (helper) {
      for (let i = 0; i < n; i++) {
        const m = meter.series.values[i]!;
        const h = helper.series.values[i]!;
        if (Number.isFinite(m) && Number.isFinite(h)) {
          a += m;
          b += h;
        }
      }
    }
    const scale = b > 0 ? a / b : 0;
    // fallback: the meter's own average for the same month, weekday class and hour
    const key = (i: number) => `${ctx.month[i]}|${ctx.weekday[i]! >= 5 ? 1 : 0}|${ctx.hour[i]}`;
    const avg = new Map<string, [number, number]>();
    for (let i = 0; i < n; i++) {
      const v = meter.series.values[i]!;
      if (!Number.isFinite(v)) continue;
      const k = avg.get(key(i)) ?? [0, 0];
      k[0] += v;
      k[1]++;
      avg.set(key(i), k);
    }
    for (let i = 0; i < n; i++) {
      const v = meter.series.values[i]!;
      if (Number.isFinite(v)) {
        values[i] = v;
        continue;
      }
      filledHours++;
      const h = helper?.series.values[i];
      if (helper && scale > 0 && h !== undefined && Number.isFinite(h)) values[i] = h * scale;
      else {
        const k = avg.get(key(i));
        values[i] = k ? k[0] / k[1] : 0;
      }
    }
    if (filledHours > 0) {
      warnings.push({
        code: "GAPS_FILLED",
        message: `${filledHours} missing hours were filled (${helper ? "from the next source, scaled to the meter" : "from the meter's own averages"}).`,
        severity: "info",
      });
    }
  } else {
    const others = sorted.filter((s) => s.kind !== "iec" || meterMonths > 0);
    const best = others[0]!;
    primary = best.kind;
    const total = totals.find((t) => t.kind === best.kind)!.kwh;
    const weights = options.shapeWeights ?? [0.6, 0.4];
    const parts = others
      .slice(0, 2)
      .map((s, k) => ({ s, w: weights[k] ?? 0, t: totals.find((t) => t.kind === s.kind)!.kwh }));
    const wsum = parts.reduce((acc, p) => acc + (p.t > 0 ? p.w : 0), 0);
    for (let i = 0; i < n; i++) {
      let shape = 0;
      for (const p of parts) {
        const v = p.s.series.values[i]!;
        if (p.t > 0 && Number.isFinite(v)) shape += (p.w / wsum) * (v / p.t);
      }
      values[i] = shape * total;
    }
    if (meter) {
      warnings.push({
        code: "METER_TOO_SHORT",
        message: `The meter file covers about ${meterMonths.toFixed(1)} months; under 11 months it does not lead the profile.`,
        severity: "warning",
      });
    }
  }

  const primaryTotal = totals.find((t) => t.kind === primary)!.kwh;
  const deviations = totals
    .filter((t) => t.kind !== primary && primaryTotal > 0)
    .map((t) => ({ kind: t.kind, ratioToPrimary: t.kwh / primaryTotal - 1 }));
  for (const d of deviations) {
    if (Math.abs(d.ratioToPrimary) > threshold) {
      warnings.push({
        code: "SOURCES_DISAGREE",
        message: `The '${d.kind}' source differs from '${primary}' by ${(d.ratioToPrimary * 100).toFixed(0)}%.`,
        severity: "warning",
        details: { kind: d.kind, ratio: d.ratioToPrimary },
      });
    }
  }
  return {
    series: { startHour: ctx.grid.startHour, length: n, values },
    primary,
    confidence: CONFIDENCE[primary],
    filledHours,
    totals,
    deviations,
    warnings,
  };
}
