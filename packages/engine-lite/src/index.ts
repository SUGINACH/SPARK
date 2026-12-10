// the formula only: the client bundle must not pull in the regulation pack or its schemas (ADR-0003)
import { weightedStaircaseRate } from "@spark/regulation/formulas";
import { z } from "zod";

/**
 * Quick estimate (SIZ-09, docs/product/02 §5.3): runs on the device without a connection.
 * Approximate annual formulas only; the full engine on the server produces every saved or proposed result.
 * All parameters come from the company's settings and a regulation snapshot synced from the server:
 * nothing regulatory is hard-coded here.
 */

export const QuickEstimateInput = z
  .object({
    /** Annual consumption (kWh); or derive it from a bill. */
    annualKwh: z.number().positive().optional(),
    bill: z
      .object({
        /** Average monthly bill including VAT (ILS). */
        monthlyIlsInclVat: z.number().positive(),
        vatRate: z.number().min(0).max(1),
        /** Average energy price excluding VAT (ILS/kWh) for the customer's plan. */
        avgPriceIlsExclVat: z.number().positive(),
      })
      .optional(),
    roofAreaM2: z.number().positive(),
    /** Roof area per kWp for this roof type (company setting). */
    m2PerKwp: z.number().positive(),
    /** Regional yield after orientation and shading (kWh/kWp/year, company setting). */
    yieldKwhPerKwp: z.number().positive(),
    /** Largest system the regulation allows (kW), from the synced snapshot. */
    maxKwp: z.number().positive(),
    metering: z.enum(["fullSale", "selfConsumptionSurplus"]),
    /** Feed-in rate (agorot/kWh); or give the staircase from the synced regulation snapshot. */
    feedInAgorot: z.number().min(0).optional(),
    staircase: z
      .object({
        tiers: z
          .array(
            z.object({ fromKw: z.number().min(0), toKw: z.number().positive(), rate: z.number().positive() }),
          )
          .min(1),
        maxKw: z.number().positive(),
        existingKwp: z.number().min(0).default(0),
      })
      .optional(),
    /** Share of production consumed on site under the surplus model (rough, e.g. the property type's daylight share). */
    selfConsumptionShare: z.number().min(0).max(1).default(0.3),
    /** Customer's average retail price excl. VAT (ILS/kWh), for self-consumption savings. */
    retailPriceIlsExclVat: z.number().min(0).default(0),
    /** Installed cost per kWp excl. VAT (company price list). */
    costPerKwpExclVat: z.number().positive(),
    vatRate: z.number().min(0).max(1),
    customerReclaimsVat: z.boolean(),
  })
  .refine((v) => v.annualKwh !== undefined || v.bill !== undefined, {
    message: "annualKwh or bill is required",
  });
export type QuickEstimateInput = z.input<typeof QuickEstimateInput>;

export interface QuickEstimate {
  kind: "estimate";
  annualKwh: number;
  kwpByRoof: number;
  kwpByConsumption: number;
  suggestedKwp: number;
  annualProductionKwh: number;
  annualValueIls: number;
  investmentIls: number;
  simplePaybackYears: number | null;
  limitedBy: "roof" | "consumption" | "regulation";
  feedInAgorot: number;
}

const round1 = (x: number) => Math.floor(x * 10) / 10;

export function quickEstimate(raw: QuickEstimateInput): QuickEstimate {
  const v = QuickEstimateInput.parse(raw);
  const annualKwh =
    v.annualKwh ?? ((v.bill!.monthlyIlsInclVat / (1 + v.bill!.vatRate)) * 12) / v.bill!.avgPriceIlsExclVat;
  const kwpByRoof = round1(v.roofAreaM2 / v.m2PerKwp);
  const kwpByConsumption = round1(annualKwh / v.yieldKwhPerKwp);
  let suggestedKwp = kwpByRoof;
  let limitedBy: QuickEstimate["limitedBy"] = "roof";
  if (v.metering === "selfConsumptionSurplus" && kwpByConsumption < suggestedKwp) {
    suggestedKwp = kwpByConsumption;
    limitedBy = "consumption";
  }
  const regulationMax = Math.min(
    v.maxKwp,
    v.staircase ? v.staircase.maxKw - v.staircase.existingKwp : Number.POSITIVE_INFINITY,
  );
  if (suggestedKwp > regulationMax) {
    suggestedKwp = Math.max(0, regulationMax);
    limitedBy = "regulation";
  }
  const production = suggestedKwp * v.yieldKwhPerKwp;
  const feedIn =
    v.feedInAgorot ??
    (suggestedKwp > 0
      ? weightedStaircaseRate(
          v.staircase!.existingKwp,
          v.staircase!.existingKwp + suggestedKwp,
          v.staircase!.tiers,
          v.staircase!.maxKw,
        )
      : 0);
  const vatFactor = v.customerReclaimsVat ? 1 : 1 + v.vatRate;
  let annualValue: number;
  if (v.metering === "fullSale") annualValue = (production * feedIn) / 100;
  else {
    const self = Math.min(production * v.selfConsumptionShare, annualKwh);
    annualValue = self * v.retailPriceIlsExclVat * vatFactor + ((production - self) * feedIn) / 100;
  }
  const investment = suggestedKwp * v.costPerKwpExclVat * vatFactor;
  return {
    kind: "estimate",
    annualKwh,
    kwpByRoof,
    kwpByConsumption,
    suggestedKwp,
    annualProductionKwh: production,
    annualValueIls: annualValue,
    investmentIls: investment,
    simplePaybackYears: annualValue > 0 ? investment / annualValue : null,
    limitedBy,
    feedInAgorot: feedIn,
  };
}
