/**
 * Financial functions (CALC-19). Conventions follow numpy-financial (verified in tools/golden):
 * - cash flows: values[0] is at t = 0 (not discounted);
 * - PMT/IPMT/PPMT: payment at the end of the period, future value 0, cash paid out is negative.
 */

export function npv(rate: number, values: readonly number[]): number {
  let s = 0;
  let f = 1;
  for (const v of values) {
    s += v / f;
    f *= 1 + rate;
  }
  return s;
}

/** Level payment of an amortising loan (negative for a positive principal). */
export function pmt(rate: number, nper: number, pv: number): number {
  if (nper <= 0) throw new RangeError("nper must be positive");
  if (Math.abs(rate) < 1e-12) return -pv / nper; // zero (or denormal) rate
  // 1 − (1+r)^−n, computed without cancellation for small rates
  return (-pv * rate) / -Math.expm1(-nper * Math.log1p(rate));
}

/** Remaining balance after `k` payments. */
export function loanBalance(rate: number, nper: number, pv: number, k: number): number {
  if (Math.abs(rate) < 1e-12) return pv - (pv / nper) * k;
  const p = -pmt(rate, nper, pv);
  const growthMinusOne = Math.expm1(k * Math.log1p(rate)); // (1+r)^k − 1
  return pv * (1 + growthMinusOne) - (p * growthMinusOne) / rate;
}

/** Interest part of payment `per` (1-based), negative like numpy-financial. */
export function ipmt(rate: number, per: number, nper: number, pv: number): number {
  return -loanBalance(rate, nper, pv, per - 1) * rate;
}

/** Principal part of payment `per` (1-based), negative like numpy-financial. */
export function ppmt(rate: number, per: number, nper: number, pv: number): number {
  return pmt(rate, nper, pv) - ipmt(rate, per, nper, pv);
}

function npvDerivative(rate: number, values: readonly number[]): number {
  let s = 0;
  for (let t = 1; t < values.length; t++) s -= (t * values[t]!) / (1 + rate) ** (t + 1);
  return s;
}

/**
 * Internal rate of return. Every root in (−0.99, 10] is located by a sign-change scan, refined by bisection
 * and polished with Newton; like numpy-financial, the root closest to zero is returned.
 * Returns null when there is no root (no sign change): never reported as 0%.
 */
export function irr(values: readonly number[]): number | null {
  const hasPos = values.some((v) => v > 0);
  const hasNeg = values.some((v) => v < 0);
  if (!hasPos || !hasNeg) return null;
  const grid: number[] = [];
  for (let r = -0.99; r < 1; r += 0.005) grid.push(r);
  for (let r = 1; r <= 10; r += 0.05) grid.push(r);
  const roots: number[] = [];
  let prevR = grid[0]!;
  let prevV = npv(prevR, values);
  for (let i = 1; i < grid.length; i++) {
    const r = grid[i]!;
    const v = npv(r, values);
    if (v === 0) roots.push(r);
    else if (Math.sign(v) !== Math.sign(prevV) && prevV !== 0) {
      let lo = prevR;
      let hi = r;
      let flo = prevV;
      for (let k = 0; k < 200 && hi - lo > 1e-14; k++) {
        const mid = (lo + hi) / 2;
        const fm = npv(mid, values);
        if (Math.sign(fm) === Math.sign(flo)) {
          lo = mid;
          flo = fm;
        } else hi = mid;
      }
      let root = (lo + hi) / 2;
      for (let k = 0; k < 5; k++) {
        const d = npvDerivative(root, values);
        if (d === 0) break;
        const next = root - npv(root, values) / d;
        if (!(next > lo - 1e-9 && next < hi + 1e-9)) break;
        root = next;
      }
      roots.push(root);
    }
    prevR = r;
    prevV = v;
  }
  if (roots.length === 0) return null;
  return roots.reduce((best, r) => (Math.abs(r) < Math.abs(best) ? r : best));
}

/** Modified IRR: ((FV of positives at reinvestRate) / (PV of negatives at financeRate))^(1/N) − 1. */
export function mirr(values: readonly number[], financeRate: number, reinvestRate: number): number | null {
  const n = values.length;
  const pos = values.map((v) => (v > 0 ? v : 0));
  const neg = values.map((v) => (v < 0 ? v : 0));
  if (!pos.some((v) => v > 0) || !neg.some((v) => v < 0)) return null;
  const numer = Math.abs(npv(reinvestRate, pos));
  const denom = Math.abs(npv(financeRate, neg));
  return (numer / denom) ** (1 / (n - 1)) * (1 + reinvestRate) - 1;
}

/** Years until the cumulative cash flow reaches zero, linearly interpolated inside the year; null if never. */
export function paybackYears(values: readonly number[]): number | null {
  let cum = values[0] ?? 0;
  if (cum >= 0) return 0;
  for (let y = 1; y < values.length; y++) {
    const cf = values[y]!;
    const next = cum + cf;
    if (next >= 0) return y - 1 + (cf > 0 ? -cum / cf : 1);
    cum = next;
  }
  return null;
}

/** Levelised cost: Σ disc(costs) / Σ disc(energy). Index 0 = investment year. */
export function lcoe(costs: readonly number[], energy: readonly number[], rate: number): number | null {
  const c = npv(rate, costs);
  const e = npv(rate, energy);
  return e > 0 ? c / e : null;
}
