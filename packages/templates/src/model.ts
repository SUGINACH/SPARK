import { z } from "zod";

/**
 * A proposal template (Q-01): an ordered list of sections. Text sections carry the company's own wording with
 * merge fields ({{customer.name}}); data sections (system, pricing, economics…) are rendered from the proposal
 * snapshot. Templates are data, so a company can edit them without code (Q-03, later).
 */

/** Conditions a section can depend on. A closed list: templates cannot run expressions. */
export const ShowIf = z.enum(["hasBattery", "hasDiscount", "holyBackup", "estimate", "notEstimate"]);
export type ShowIf = z.infer<typeof ShowIf>;

const Text = z.string().max(10_000);
const Heading = z.string().trim().min(1).max(200);

export const Section = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("cover"), title: Heading, showIf: ShowIf.optional() }),
  z.object({ kind: z.literal("header"), title: Heading, showIf: ShowIf.optional() }),
  z.object({ kind: z.literal("text"), heading: Heading.optional(), body: Text, showIf: ShowIf.optional() }),
  z.object({ kind: z.literal("system"), heading: Heading, showIf: ShowIf.optional() }),
  z.object({ kind: z.literal("pricing"), heading: Heading, showIf: ShowIf.optional() }),
  z.object({
    kind: z.literal("economics"),
    heading: Heading,
    /** Show the year-by-year chart and table, or the headline figures only. */
    detail: z.enum(["full", "summary"]).default("full"),
    showIf: ShowIf.optional(),
  }),
  z.object({ kind: z.literal("assumptions"), heading: Heading, showIf: ShowIf.optional() }),
  z.object({
    kind: z.literal("signature"),
    heading: Heading,
    body: Text.optional(),
    showIf: ShowIf.optional(),
  }),
  z.object({ kind: z.literal("pageBreak"), showIf: ShowIf.optional() }),
  /**
   * Pictures (PRO-05): one from the company's library, or the pictures of the main components from the
   * catalog. The pictures are copied into the version when it is made; one that is missing is left out.
   */
  z.object({
    kind: z.literal("image"),
    source: z.enum(["library", "equipment"]),
    /** The library picture (source "library"). */
    imageId: z.uuid().optional(),
    caption: z.string().trim().max(500).optional(),
    size: z.enum(["full", "half"]).default("full"),
    showIf: ShowIf.optional(),
  }),
]);
export type Section = z.infer<typeof Section>;

export const Template = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  name: Heading,
  /** Accent colour for headings and rules (the company's brand colour, later from its theme). */
  accent: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default("#14243a"),
  sections: z.array(Section).min(1).max(60),
});
export type Template = z.infer<typeof Template>;
export type TemplateInput = z.input<typeof Template>;

/** Everything a proposal shows, frozen when its version is created (the renderer reads nothing else). */
export interface ProposalData {
  company: {
    name: string;
    legalName?: string | null;
    businessId?: string | null;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    website?: string | null;
    /** PNG or JPEG data URL. */
    logoDataUrl?: string | null;
    /** The company's accent; replaces the template's. */
    accent?: string | null;
  };
  customer: { name: string; address: string | null; vatReclaim: boolean };
  project: { title: string };
  site: { name: string; address: string | null } | null;
  proposal: { number: string; version: number; date: string; validUntil: string };
  system: {
    kwp: number;
    batteryKwh: number;
    metering: "fullSale" | "selfConsumptionSurplus" | "zeroExport";
    annualPvKwh: number;
    selfConsumptionShare: number | null;
    holyBackup: boolean;
    /** Main components from the design's bill of quantities (panels, inverters, batteries); empty without one. */
    equipment?: {
      description: string;
      quantity: number;
      warrantyYears: number | null;
      /** The component's picture from the catalog (CAT-06), as a data URL. */
      imageDataUrl?: string | null;
    }[];
  };
  pricing: {
    lines: { description: string; amountExVat: number }[];
    subtotalExVat: number;
    discountPct: number;
    discountExVat: number;
    netExVat: number;
    vatRate: number;
    vatIls: number;
    totalInclVat: number;
  };
  economics: {
    npvIls: number;
    irr: number | null;
    paybackYears: number | null;
    year1BenefitIls: number;
    totalProfitIls: number;
    investmentIls: number;
    horizonYears: number;
    discountRate: number;
    /** Year 0 first; equity cash flow and the running total. */
    years: { year: number; cashFlowIls: number; cumulativeIls: number }[];
  };
  /** Sentences in Hebrew, already worded for the customer. */
  assumptions: string[];
  /** Library pictures the template shows (PRO-05), by id, as data URLs; frozen with the version. */
  images?: Record<string, { dataUrl: string; alt: string }>;
  estimate: boolean;
  versions: { engine: string; regulation: string };
}

export interface SignatureMark {
  name: string;
  /** ISO timestamp. */
  at: string;
  documentSha256: string;
}
