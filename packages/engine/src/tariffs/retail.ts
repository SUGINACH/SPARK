import type { Provenance, RegulationView } from "@spark/regulation";
import { z } from "zod";
import type { HourContext } from "../context/hour-context";
import { SEASON_IDS } from "../context/hour-context";
import { EngineError } from "../errors";
import { isoFromDays } from "../time/civil";

/**
 * The customer's tariff plan decides the price of every hour (CALC-07, V-16).
 * Prices are ILS/kWh excluding VAT.
 */
export const RetailPlan = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("flat"),
    segment: z.string().default("residential"),
    /** Explicit price (agorot/kWh excl. VAT) for periods without a loaded value, or to override. */
    priceAgorot: z.number().positive().optional(),
  }),
  z.object({ kind: z.literal("tou"), voltage: z.string().default("LV") }),
  z.object({
    kind: z.literal("supplier"),
    base: z.enum(["flat", "tou"]),
    segment: z.string().default("residential"),
    voltage: z.string().default("LV"),
    /** Discount on the base price in every hour without a window rule, 0..1. */
    discount: z.number().min(0).max(1),
    windows: z
      .array(
        z.object({
          days: z.array(z.number().int().min(0).max(6)),
          fromHour: z.number().int().min(0).max(23),
          toHour: z.number().int().min(1).max(24),
          discount: z.number().min(0).max(1),
        }),
      )
      .default([]),
  }),
]);
export type RetailPlan = z.infer<typeof RetailPlan>;

export interface PriceSeries {
  /** ILS/kWh excl. VAT for every grid hour. */
  ilsPerKwh: Float64Array;
  provenance: Provenance[];
}

const AGOROT = 0.01;

export function retailPrices(
  ctx: HourContext,
  planInput: RetailPlan,
  regulation: RegulationView,
  options: { assumeNearest?: boolean } = {},
): PriceSeries {
  const select = { nearest: options.assumeNearest === true };
  const plan = RetailPlan.parse(planInput);
  const n = ctx.grid.length;
  const out = new Float64Array(n);
  const provenance: Provenance[] = [];
  const seen = new Set<string>();
  const note = (p: Provenance) => {
    const key = `${p.family}@${p.validFrom}@${p.assumedForDate ? "assumed" : ""}`;
    if (!seen.has(key)) {
      seen.add(key);
      provenance.push(p);
    }
  };

  const base = plan.kind === "supplier" ? plan.base : plan.kind;
  let lastDay = Number.NaN;
  let flat = 0;
  let tou: number[] = [];
  for (let i = 0; i < n; i++) {
    const day = ctx.day[i]!;
    if (day !== lastDay) {
      lastDay = day;
      const iso = isoFromDays(day);
      if (base === "flat") {
        if (plan.kind === "flat" && plan.priceAgorot !== undefined) {
          flat = plan.priceAgorot * AGOROT;
        } else {
          const segment = plan.kind === "tou" ? "residential" : plan.segment;
          try {
            const r = regulation.flatTariff(segment, iso, select);
            note(r.provenance);
            flat = r.value.price * AGOROT;
          } catch (e) {
            throw new EngineError(
              "MISSING_PARAMETER",
              `No flat tariff loaded for ${iso}; enter the customer's price for this period.`,
              { date: iso, cause: (e as Error).message },
            );
          }
        }
      } else {
        const voltage = plan.kind === "flat" ? "LV" : plan.voltage;
        let r;
        try {
          r = regulation.touPrices(voltage, iso, select);
        } catch (e) {
          throw new EngineError("MISSING_PARAMETER", `No TOU prices loaded for ${iso}.`, {
            date: iso,
            cause: (e as Error).message,
          });
        }
        note(r.provenance);
        tou = SEASON_IDS.flatMap((s) => [r.value[s].offPeak * AGOROT, r.value[s].peak * AGOROT]);
      }
    }
    let price = base === "flat" ? flat : tou[ctx.season[i]! * 2 + ctx.peak[i]!]!;
    if (plan.kind === "supplier") {
      const h = ctx.hour[i]!;
      const wd = ctx.weekday[i]!;
      const rule = plan.windows.find((w) => w.days.includes(wd) && h >= w.fromHour && h < w.toHour);
      price *= 1 - (rule ? rule.discount : plan.discount);
    }
    out[i] = price;
  }
  return { ilsPerKwh: out, provenance };
}
