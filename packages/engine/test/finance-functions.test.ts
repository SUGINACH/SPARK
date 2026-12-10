import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ipmt, irr, lcoe, loanBalance, mirr, npv, paybackYears, pmt, ppmt } from "../src/finance/functions";
import { fixture, type FinanceFixture } from "./fixtures";

const ref = fixture<FinanceFixture>("finance.json");
const rel = (a: number, b: number) => Math.abs(a - b) / Math.max(1, Math.abs(b));

describe("financial functions vs numpy-financial", () => {
  it("doc-04 vectors: PMT −14,237.75; IRR 8.14417%; NPV 24,749.08", () => {
    expect(pmt(0.07, 10, 100_000)).toBeCloseTo(-14_237.75, 2);
    expect(irr(ref.doc04.irr.flows)!).toBeCloseTo(0.0814417, 7);
    expect(npv(0.035, ref.doc04.npv.flows)).toBeCloseTo(24_749.08, 2);
    expect(pmt(ref.doc04.pmt.rate, ref.doc04.pmt.nper, ref.doc04.pmt.pv)).toBeCloseTo(
      ref.doc04.pmt.expected,
      8,
    );
  });

  it.each(ref.pmt)("PMT/IPMT/PPMT rate=%f nper=%i pv=%f", (rate, nper, pv, p, per, ip, pp) => {
    expect(rel(pmt(rate, nper, pv), p)).toBeLessThan(1e-9);
    expect(rel(ipmt(rate, per, nper, pv), ip)).toBeLessThan(1e-8);
    expect(rel(ppmt(rate, per, nper, pv), pp)).toBeLessThan(1e-8);
  });

  it.each(ref.flows.map((c, i) => [i, c] as const))("NPV/IRR/MIRR case %i", (_i, c) => {
    expect(rel(npv(c.rate, c.flows), c.npv)).toBeLessThan(1e-9);
    expect(Math.abs(irr(c.flows)! - c.irr)).toBeLessThan(1e-9);
    expect(Math.abs(mirr(c.flows, c.financeRate, c.reinvestRate)! - c.mirr)).toBeLessThan(1e-9);
  });

  it("returns null instead of 0% when there is no IRR", () => {
    expect(irr([-100, -10, -5])).toBeNull();
    expect(irr([100, 10])).toBeNull();
    expect(mirr([100, 10], 0.05, 0.05)).toBeNull();
  });

  it("interpolates payback and computes LCOE", () => {
    expect(paybackYears([-100, 40, 40, 40])).toBeCloseTo(2.5, 10);
    expect(paybackYears([-100, 10, 10])).toBeNull();
    expect(paybackYears([0, 10])).toBe(0);
    expect(lcoe([100, 10, 10], [0, 50, 50], 0)).toBeCloseTo(1.2, 10);
    expect(lcoe([100], [0], 0)).toBeNull();
  });

  it("amortises the loan to zero, and interest + principal = payment", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 0.2, noNaN: true }),
        fc.integer({ min: 1, max: 30 }),
        fc.double({ min: 1000, max: 1e7, noNaN: true }),
        (rate, nper, pv) => {
          expect(Math.abs(loanBalance(rate, nper, pv, nper))).toBeLessThan(1e-6 * pv);
          for (let k = 1; k <= nper; k++) {
            expect(ipmt(rate, k, nper, pv) + ppmt(rate, k, nper, pv)).toBeCloseTo(pmt(rate, nper, pv), 6);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
