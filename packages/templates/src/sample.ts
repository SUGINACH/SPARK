import type { ProposalData } from "./model";

/** A plain grey stand-in for a component's picture in the template preview (48 × 36 px). */
const SAMPLE_PICTURE =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAkCAIAAABAJy5dAAAAQklEQVR42u3WsQkAIAwAwew/l51tZhBsnMEdJKDCwQ9w5ceY66kCCAgICOgA1HqWBAQEBAQEBAT0K8gxAgEBAV1sA9p59cB2kHVUAAAAAElFTkSuQmCC";

/**
 * Made-up proposal data for previewing a template while it is edited: no real customer, company or prices.
 * The figures only fill the sections; they are not an example of any real calculation.
 */
export const SAMPLE_PROPOSAL: ProposalData = {
  company: { name: "שם החברה" },
  customer: { name: "לקוח לדוגמה", address: "כתובת לדוגמה", vatReclaim: true },
  project: { title: "פרויקט לדוגמה" },
  site: { name: "אתר לדוגמה", address: null },
  proposal: { number: "0000-0001", version: 1, date: "2026-01-01", validUntil: "2026-01-31" },
  system: {
    kwp: 50,
    batteryKwh: 60,
    metering: "selfConsumptionSurplus",
    annualPvKwh: 80_000,
    selfConsumptionShare: 0.7,
    holyBackup: true,
    equipment: [
      { description: "פאנל לדוגמה", quantity: 100, warrantyYears: 25, imageDataUrl: SAMPLE_PICTURE },
      { description: "ממיר לדוגמה", quantity: 1, warrantyYears: 10, imageDataUrl: SAMPLE_PICTURE },
    ],
  },
  pricing: {
    lines: [
      { description: "מערכת סולארית", amountExVat: 150_000 },
      { description: "אגירה", amountExVat: 90_000 },
    ],
    subtotalExVat: 240_000,
    discountPct: 0.05,
    discountExVat: 12_000,
    netExVat: 228_000,
    vatRate: 0.18,
    vatIls: 41_040,
    totalInclVat: 269_040,
  },
  economics: {
    npvIls: 200_000,
    irr: 0.1,
    paybackYears: 7.5,
    year1BenefitIls: 32_000,
    totalProfitIls: 450_000,
    investmentIls: 228_000,
    horizonYears: 25,
    discountRate: 0.035,
    years: Array.from({ length: 26 }, (_, y) => ({
      year: y,
      cashFlowIls: y === 0 ? -228_000 : 30_000,
      cumulativeIls: -228_000 + y * 30_000,
    })),
  },
  assumptions: ["נתונים לדוגמה בלבד, להצגת התבנית"],
  estimate: true,
  versions: { engine: "sample", regulation: "sample" },
};
