import { israelRegulation, type Provenance } from "@spark/regulation";
import { describe, expect, it } from "vitest";
import { weakestConfidence } from "../src/explain/tree";
import { phasedTrackRate } from "../src/tariffs/fit";
import { alignToGrid, countFinite, emptySeries, hourOf, msOfHour, sumFinite } from "../src/time/grid";
import { EngineError } from "../src/errors";

describe("grid helpers", () => {
  it("align, sum and count with missing hours", () => {
    const s = { startHour: 100, length: 4, values: new Float64Array([1, Number.NaN, 3, 4]) };
    expect(sumFinite(s.values)).toBe(8);
    expect(countFinite(s.values)).toBe(3);
    const a = alignToGrid(s, { startHour: 102, length: 4 });
    expect(Array.from(a.values)).toEqual([3, 4, Number.NaN, Number.NaN]);
    expect(Array.from(emptySeries({ startHour: 0, length: 2 }, 0).values)).toEqual([0, 0]);
    expect(hourOf(msOfHour(123) + 59 * 60_000)).toBe(123);
  });
});

describe("feed-in tracks", () => {
  it("requires the rate after the accelerated phase (not loaded in the pack)", () => {
    const t = israelRegulation().fitTrack("accelerated", "2026-06-01").value;
    if (!("phases" in t)) throw new Error("expected phases");
    expect(phasedTrackRate(t.phases, 1, "accelerated")).toBe(60);
    expect(() => phasedTrackRate(t.phases, 6, "accelerated")).toThrowError(EngineError);
    const filled = t.phases.map((p) => ({ ...p, rate: p.rate ?? 30 }));
    expect(phasedTrackRate(filled, 6, "accelerated")).toBe(30);
    expect(phasedTrackRate(filled, 27, "accelerated")).toBe(0);
  });
});

describe("explanations", () => {
  it("report the weakest confidence of their parameters", () => {
    const p = (confidence: Provenance["confidence"]) =>
      ({
        family: "x",
        packId: "IL",
        packVersion: "0",
        validFrom: "2026-01-01",
        validTo: null,
        sources: ["a"],
        confidence,
        status: "inForce",
      }) as Provenance;
    expect(weakestConfidence([p("high"), p("medium")])).toBe("medium");
    expect(weakestConfidence([p("high"), p("unverified"), p("low")])).toBe("unverified");
  });
});
