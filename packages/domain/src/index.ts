import { z } from "zod";

/**
 * Domain schemas shared by the API (validation, OpenAPI) and the clients (forms, types).
 * docs/product/01 §7 (data model). Every tenant-owned entity is scoped by the server; clients never send tenantId.
 */

export const Id = z.uuid();

export const Role = z.enum(["owner", "admin", "sales", "engineer", "viewer"]);
export type Role = z.infer<typeof Role>;

export const Permission = z.enum([
  "customers:read",
  "customers:write",
  "projects:read",
  "projects:write",
  "analysis:run",
  "audit:read",
  "settings:write",
  "proposals:write",
  "proposals:approve",
  "users:manage",
  "catalog:read",
  "catalog:write",
  "catalog:cost",
]);
export type Permission = z.infer<typeof Permission>;

const ALL: Role[] = ["owner", "admin", "sales", "engineer", "viewer"];
export const ROLE_PERMISSIONS: Record<Permission, readonly Role[]> = {
  "customers:read": ALL,
  "customers:write": ["owner", "admin", "sales"],
  "projects:read": ALL,
  "projects:write": ["owner", "admin", "sales", "engineer"],
  "analysis:run": ["owner", "admin", "sales", "engineer"],
  "audit:read": ["owner", "admin"],
  "settings:write": ["owner", "admin"],
  "proposals:write": ["owner", "admin", "sales"],
  "proposals:approve": ["owner", "admin"],
  // admins manage the team, but only an owner can grant, remove or deactivate an owner (see the team routes)
  "users:manage": ["owner", "admin"],
  // the catalog and its sale prices are open to everyone in the company; editing them is for owners,
  // admins and engineers, and so is seeing cost and margin (§3.2)
  "catalog:read": ALL,
  "catalog:write": ["owner", "admin", "engineer"],
  "catalog:cost": ["owner", "admin", "engineer"],
};

export function hasPermission(roles: readonly Role[], permission: Permission): boolean {
  return roles.some((r) => ROLE_PERMISSIONS[permission].includes(r));
}

const optionalText = (max: number) => z.string().trim().max(max).optional().nullable();

/** A set of roles: at least one, each once, in the fixed order of `Role`. */
const RoleSet = z
  .array(Role)
  .min(1)
  .max(Role.options.length)
  .transform((roles) => Role.options.filter((r) => roles.includes(r)));

/** An invitation to join the company (IAM-06): the link works only for this email. */
export const InvitationInput = z.object({
  email: z
    .email()
    .max(320)
    .transform((e) => e.toLowerCase()),
  roles: RoleSet,
});
export type InvitationInput = z.input<typeof InvitationInput>;

export const InvitationToken = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });

/** A change to a member: new roles, or deactivation (immediate) and reactivation. */
export const MemberPatch = z
  .object({ roles: RoleSet.optional(), active: z.boolean().optional() })
  .refine((p) => p.roles !== undefined || p.active !== undefined, { message: "nothing to change" });
export type MemberPatch = z.input<typeof MemberPatch>;

/** Hands a member's projects to another active member (a member who left, IAM-06). */
export const MemberTransfer = z.object({ toUserId: z.uuid() });
const Phone = z
  .string()
  .trim()
  .regex(/^[+\d][\d\s\-()]{5,20}$/, "invalid phone number");

export const CustomerKind = z.enum(["individual", "business", "nonProfit"]);

export const CustomerInput = z.object({
  kind: CustomerKind,
  name: z.string().trim().min(1).max(200),
  taxId: optionalText(20),
  phone: Phone.optional().nullable(),
  email: z.email().optional().nullable(),
  address: optionalText(300),
  locality: optionalText(100),
  /** Whether the customer reclaims VAT (drives every cost and saving in the finance model, V-05/V-37). */
  vatReclaim: z.boolean(),
  notes: optionalText(5000),
});
export type CustomerInput = z.infer<typeof CustomerInput>;
export const CustomerPatch = CustomerInput.partial();
export const Customer = CustomerInput.extend({
  id: Id,
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type Customer = z.infer<typeof Customer>;

export const ContactInput = z.object({
  name: z.string().trim().min(1).max(200),
  role: optionalText(100),
  phone: Phone.optional().nullable(),
  email: z.email().optional().nullable(),
});
export type ContactInput = z.infer<typeof ContactInput>;
export const Contact = ContactInput.extend({ id: Id, customerId: Id });

export const SiteInput = z.object({
  name: z.string().trim().min(1).max(200),
  address: optionalText(300),
  locality: optionalText(100),
  lat: z.number().min(-90).max(90).optional().nullable(),
  lon: z.number().min(-180).max(180).optional().nullable(),
  roofAreaM2: z.number().positive().optional().nullable(),
  connectionAmps: z.number().int().positive().optional().nullable(),
  existingKwp: z.number().min(0).default(0),
  /** The customer's tariff plan (CALC-07): see @spark/engine RetailPlan. */
  tariffPlan: z.record(z.string(), z.unknown()).optional().nullable(),
});
export type SiteInput = z.infer<typeof SiteInput>;
export const Site = SiteInput.extend({ id: Id, customerId: Id });

export const ProjectStage = z.enum([
  "lead",
  "survey",
  "analysis",
  "design",
  "proposal",
  "negotiation",
  "won",
  "lost",
  "installation",
  "operation",
]);
export type ProjectStage = z.infer<typeof ProjectStage>;

/** Allowed stage transitions (pipeline). "lost" can be reached from any open stage and reopened to "lead". */
export const STAGE_TRANSITIONS: Record<ProjectStage, readonly ProjectStage[]> = {
  lead: ["survey", "analysis", "lost"],
  survey: ["analysis", "lost"],
  analysis: ["design", "lost"],
  design: ["proposal", "analysis", "lost"],
  proposal: ["negotiation", "won", "lost", "design"],
  negotiation: ["won", "lost", "proposal"],
  won: ["installation"],
  lost: ["lead"],
  installation: ["operation"],
  operation: [],
};

export const ProjectInput = z.object({
  customerId: Id,
  siteId: Id.optional().nullable(),
  title: z.string().trim().min(1).max(200),
  ownerUserId: Id.optional().nullable(),
  expectedValueIls: z.number().min(0).optional().nullable(),
});
export type ProjectInput = z.infer<typeof ProjectInput>;
export const ProjectPatch = ProjectInput.omit({ customerId: true }).partial();
export const Project = ProjectInput.extend({
  id: Id,
  stage: ProjectStage,
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type Project = z.infer<typeof Project>;

export const ActivityKind = z.enum(["note", "call", "meeting", "task", "stageChange"]);
export const ActivityInput = z.object({
  kind: ActivityKind.exclude(["stageChange"]),
  text: z.string().trim().min(1).max(5000),
  dueAt: z.iso.datetime({ offset: true }).optional().nullable(),
});
export const Activity = z.object({
  id: Id,
  projectId: Id,
  kind: ActivityKind,
  text: z.string(),
  dueAt: z.string().nullable(),
  doneAt: z.string().nullable(),
  createdBy: Id.nullable(),
  createdAt: z.string(),
});

export const ListQuery = z.object({
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const ApiError = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
});
export type ApiError = z.infer<typeof ApiError>;

// ---- Company settings (D-14) ----

const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** WCAG contrast ratio of a #rrggbb colour against white. */
export function contrastOnWhite(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const l = 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
  return 1.05 / (l + 0.05);
}

const Share = z.number().min(0).max(1);

/** Property types the engine can synthesise an hourly profile for (CALC-04); mirrors @spark/engine. */
export const PropertyType = z.enum([
  "private_home",
  "office",
  "school",
  "academic",
  "yeshiva_dormitory",
  "synagogue",
  "hotel",
  "guest_units",
  "retail",
  "industrial_day",
]);
export type PropertyType = z.infer<typeof PropertyType>;

/**
 * Company-level assumptions (D-14). Defaults are the prototype's settings (settings.js, unified-server
 * branch); every company reviews them in Settings. Operating costs default to 0 because the prototype had no
 * values for them: 0 means "not set", and results say so.
 */
export const CompanySettings = z.object({
  production: z
    .object({
      yieldKwhPerKwp: z.number().positive().max(3000).default(1600),
      shapeExponent: z.number().positive().max(4).default(1),
      pvDegradationAnnual: z.number().min(0).max(0.05).default(0.0025),
      m2PerKwp: z.number().positive().max(20).default(5.5),
    })
    .prefault({}),
  battery: z
    .object({
      depthOfDischarge: Share.default(0.95),
      chargeEfficiency: Share.default(0.93),
      dischargeEfficiency: Share.default(0.94),
      cRate: z.number().positive().max(4).default(0.2),
      degradationAnnual: z.number().min(0).max(0.2).default(0.022),
    })
    .prefault({}),
  finance: z
    .object({
      horizonYears: z.number().int().min(1).max(40).default(25),
      discountRate: z.number().min(0).max(0.5).default(0.035),
      cpiEscalation: z.number().min(-0.1).max(0.2).default(0),
      retailEscalation: z.number().min(-0.1).max(0.2).default(0),
      opexPvPerKwp: z.number().min(0).default(0),
      opexStoragePerKwh: z.number().min(0).default(0),
      opexFixed: z.number().min(0).default(0),
      insurance: z.number().min(0).default(0),
      inverterReplacementYear: z.number().int().min(1).max(40).default(14),
      /** Share of the PV investment. */
      inverterReplacementShare: Share.default(0.15),
      batteryReplacementYear: z.number().int().min(1).max(40).default(15),
      /** Share of the storage investment. */
      batteryReplacementShare: Share.default(0.6),
    })
    .prefault({}),
  /** Used when a site has no coordinates and no recognised locality (prototype default: Tel Aviv). */
  defaultLocation: z
    .object({
      lat: z.number().min(29).max(34).default(32.0853),
      lon: z.number().min(34).max(36.5).default(34.7818),
    })
    .prefault({}),
  holy: z
    .object({
      entryOffsetMinutes: z.number().int().min(-120).max(120).default(-20),
      exitOffsetMinutes: z.number().int().min(-120).max(180).default(40),
      /** Safety margin on top of the energy measured in a window when sizing the backup (default 10%). */
      backupMargin: Share.default(0.1),
    })
    .prefault({}),
  proposals: z
    .object({
      validityDays: z.number().int().min(1).max(365).default(30),
      /** A discount above this share needs approval; 0 = every discount. */
      discountApprovalThreshold: Share.default(0),
    })
    .prefault({}),
  /** How the company presents itself on proposals (any company: nothing here is built in). */
  profile: z
    .object({
      legalName: optionalText(200),
      businessId: optionalText(30),
      address: optionalText(300),
      phone: optionalText(40),
      email: z.email().optional().nullable(),
      website: optionalText(200),
    })
    .prefault({}),
  branding: z
    .object({
      /** Headings and rules in documents; dark enough for text on white (WCAG 4.5:1). */
      accent: HexColor.refine((c) => contrastOnWhite(c) >= 4.5, {
        message: "accent too light for text on white",
      }).default("#14243a"),
      /** PNG or JPEG as a data URL, up to about 200 KB. */
      logoDataUrl: z
        .string()
        .max(280_000)
        .regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/)
        .optional()
        .nullable(),
    })
    .prefault({}),
});
export type CompanySettings = z.infer<typeof CompanySettings>;
export const DEFAULT_COMPANY_SETTINGS: CompanySettings = CompanySettings.parse({});

// ---- Designs (F-08, F-10) ----

export const MeteringModel = z.enum(["fullSale", "selfConsumptionSurplus", "zeroExport"]);
export type MeteringModel = z.infer<typeof MeteringModel>;

export const DesignLoad = z.discriminatedUnion("kind", [
  z.object({
    /** A typical profile for the property type, scaled to the annual consumption: an estimate. */
    kind: z.literal("annual"),
    annualKwh: z.number().positive().max(1_000_000_000),
    propertyType: PropertyType,
  }),
  z.object({
    /** The latest year of a meter file saved on the project; the property type fills missing hours. */
    kind: z.literal("meter"),
    profileId: Id,
    propertyType: PropertyType,
  }),
]);
export type DesignLoad = z.infer<typeof DesignLoad>;

/** A meter file saved on a project (F-05): its hourly consumption feeds the project's designs. */
export const LoadProfileInput = z.object({
  name: z.string().trim().min(1).max(200),
  csv: z.string().min(1).max(20_000_000),
  decimalFormat: z.enum(["dot", "comma"]).optional(),
  productionWithoutExport: z.enum(["assumeAllExported", "assumeAllSelfConsumed"]).optional(),
});
export type LoadProfileInput = z.infer<typeof LoadProfileInput>;

/** One design of a project, evaluated by the server engine. Designs are immutable: a change is a new design. */
export const DesignInput = z.object({
  name: z.string().trim().min(1).max(200),
  load: DesignLoad,
  system: z.object({
    kwp: z.number().min(0).max(100_000),
    batteryKwh: z.number().min(0).max(100_000).default(0),
    /** Battery inverter power (kW); default: the company's C-rate × capacity. */
    batteryInverterKw: z.number().positive().max(100_000).optional(),
  }),
  metering: MeteringModel,
  fitTrack: z.enum(["staircase", "accelerated"]).default("staircase"),
  urbanPremium: z.boolean().default(false),
  /** Keep the battery charged for Shabbat and holidays (the window is set in company settings). */
  holyBackup: z.boolean().default(false),
  connectionRequestDate: z.iso.date().optional(),
  firstYear: z.number().int().min(2000).max(2100).optional(),
  capexExVat: z.object({
    pv: z.number().min(0),
    storage: z.number().min(0).default(0),
    other: z.number().min(0).default(0),
  }),
  loan: z
    .object({ fraction: Share, rate: z.number().min(0).max(0.3), years: z.number().int().min(1).max(30) })
    .nullable()
    .default(null),
});
export type DesignInput = z.input<typeof DesignInput>;
export type DesignInputParsed = z.infer<typeof DesignInput>;

/** The figures a list, a comparison or a proposal needs, without the full result. */
export interface DesignSummary {
  kwp: number;
  batteryKwh: number;
  metering: MeteringModel;
  annualPvKwh: number;
  /** Share of the new PV used on site in year 1 (null under full sale). */
  selfConsumptionShare: number | null;
  /** Year-1 benefit (sales + premium + bill savings), ILS, as the cash flow counts it. */
  year1BenefitIls: number;
  /** Investment in year 0 as the customer pays it (with VAT when the customer does not reclaim it). */
  investmentIls: number;
  npvIls: number;
  irr: number | null;
  paybackYears: number | null;
  lcoeIlsPerKwh: number | null;
  totalProfitIls: number;
  horizonYears: number;
  discountRate: number;
  /** True when the load is a typical profile rather than metered data. */
  estimate: boolean;
}

// ---- Proposals (Q-01..Q-10) ----

export const ProposalStatus = z.enum([
  "draft",
  "pendingApproval",
  "approved",
  "sent",
  "viewed",
  "signed",
  "declined",
  "superseded",
]);
export type ProposalStatus = z.infer<typeof ProposalStatus>;

/**
 * A proposal version: a design, a template, the wording of the price lines and a discount. The prices come
 * from the design's investment, so the proposal and its economics always agree; a discount re-evaluates the
 * design at the discounted price.
 */
export const ProposalInput = z.object({
  designId: Id,
  templateId: z.enum(["standard", "short"]).default("standard"),
  lineDescriptions: z
    .object({ pv: optionalText(200), storage: optionalText(200), other: optionalText(200) })
    .partial()
    .default({}),
  /** Share of the price (0.05 = 5%). */
  discountPct: z.number().min(0).max(0.5).default(0),
  validityDays: z.number().int().min(1).max(365).optional(),
});
export type ProposalInput = z.input<typeof ProposalInput>;
export type ProposalInputParsed = z.infer<typeof ProposalInput>;

/** What a customer sends from the portal to accept a proposal. */
export const PortalSignInput = z.object({
  name: z.string().trim().min(2).max(120),
  consent: z.literal(true),
  /** Optional drawn signature, a PNG data URL (kept as evidence). */
  signaturePng: z
    .string()
    .max(300_000)
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/)
    .optional(),
});
export type PortalSignInput = z.infer<typeof PortalSignInput>;

export const PortalDeclineInput = z.object({ reason: z.string().trim().max(1000).optional() });

// ---- Catalog and price lists (CAT) ----

export const CatalogCategory = z.enum([
  "panel",
  "inverter",
  "battery",
  "mounting",
  "installation",
  "protection",
  "addon",
  "service",
]);
export type CatalogCategory = z.infer<typeof CatalogCategory>;

/** The part of the investment an item belongs to: replacements and operating costs follow it. */
export const CapexGroup = z.enum(["pv", "storage", "other"]);
export type CapexGroup = z.infer<typeof CapexGroup>;

export const DEFAULT_CAPEX_GROUP: Record<CatalogCategory, CapexGroup> = {
  panel: "pv",
  inverter: "pv",
  mounting: "pv",
  installation: "pv",
  protection: "pv",
  battery: "storage",
  addon: "other",
  service: "other",
};

export const CatalogUnit = z.enum(["unit", "kwp", "kwh", "m2", "meter", "hour", "lumpSum"]);
export type CatalogUnit = z.infer<typeof CatalogUnit>;

const positive = z.number().positive();
const optionalPositive = positive.optional().nullable();

/** A panel (CAT-02, CAT-04): the roof area it needs is its own area plus half the spacing it requires. */
export const PanelSpecs = z.object({
  powerW: positive.max(1_500),
  lengthMm: positive.max(4_000),
  widthMm: positive.max(3_000),
  efficiency: Share.optional().nullable(),
  /** Area between rows and around the panel that it needs, in m² (half of it counts for the panel). */
  spacingM2: z.number().min(0).max(20).default(0),
  degradationFirstYear: z.number().min(0).max(0.1).optional().nullable(),
  degradationAnnual: z.number().min(0).max(0.05).optional().nullable(),
  warrantyYears: z.number().int().min(0).max(50).optional().nullable(),
});
export type PanelSpecs = z.infer<typeof PanelSpecs>;

/** Roof area per panel for the roof ceiling (CAT-04): panel area plus half the required spacing. */
export function panelFootprintM2(s: Pick<PanelSpecs, "lengthMm" | "widthMm" | "spacingM2">): number {
  return (s.lengthMm * s.widthMm) / 1e6 + s.spacingM2 / 2;
}

export const InverterType = z.enum(["grid", "hybrid", "offgrid"]);

export const InverterSpecs = z
  .object({
    type: InverterType,
    acKw: positive.max(5_000),
    dcMinV: optionalPositive,
    dcMaxV: optionalPositive,
    mpptCount: z.number().int().min(1).max(50),
    maxDcAcRatio: z.number().min(1).max(3).optional().nullable(),
    phases: z.union([z.literal(1), z.literal(3)]),
    /** Compatibility groups of the batteries it works with (hybrid and off-grid). */
    batteryGroups: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
    warrantyYears: z.number().int().min(0).max(50).optional().nullable(),
  })
  .refine((s) => !s.dcMinV || !s.dcMaxV || s.dcMinV < s.dcMaxV, {
    message: "The DC range must run from low to high.",
    path: ["dcMaxV"],
  });
export type InverterSpecs = z.infer<typeof InverterSpecs>;

export const BatterySpecs = z.object({
  nominalKwh: positive.max(10_000),
  depthOfDischarge: Share,
  roundTripEfficiency: Share.optional().nullable(),
  cRate: positive.max(5),
  voltageV: optionalPositive,
  warrantyYears: z.number().int().min(0).max(50).optional().nullable(),
  warrantyCycles: z.number().int().min(0).max(100_000).optional().nullable(),
  /** Capacity left at the end of the warranty, as a share of nominal. */
  warrantyCapacityShare: Share.optional().nullable(),
  degradationAnnual: z.number().min(0).max(0.2).optional().nullable(),
});
export type BatterySpecs = z.infer<typeof BatterySpecs>;

/** Everything else is described in words. */
export const GeneralSpecs = z.object({ description: z.string().trim().max(2_000).optional().nullable() });

/** Combination rules (CAT-03). */
export const CatalogRules = z.object({
  /** How many units can be connected at all (in parallel). */
  maxParallel: z.number().int().min(1).max(1_000).optional().nullable(),
  /** How many units one inverter can take (chaining). */
  maxPerInverter: z.number().int().min(1).max(1_000).optional().nullable(),
  bmsIncluded: z.boolean().optional().nullable(),
  /** The compatibility group an inverter lists in `batteryGroups`. */
  compatGroup: z.string().trim().min(1).max(60).optional().nullable(),
});
export type CatalogRules = z.infer<typeof CatalogRules>;

const itemBase = {
  manufacturer: z.string().trim().min(1).max(120),
  model: z.string().trim().min(1).max(160),
  sku: z.string().trim().max(80).optional().nullable(),
  unit: CatalogUnit.default("unit"),
  capexGroup: CapexGroup.optional().nullable(),
  rules: CatalogRules.prefault({}),
  active: z.boolean().default(true),
};

/** A catalog item: its specs are checked against its category's schema (CAT-02). */
export const CatalogItemInput = z.discriminatedUnion("category", [
  z.object({ category: z.literal("panel"), specs: PanelSpecs, ...itemBase }),
  z.object({ category: z.literal("inverter"), specs: InverterSpecs, ...itemBase }),
  z.object({ category: z.literal("battery"), specs: BatterySpecs, ...itemBase }),
  ...(["mounting", "installation", "protection", "addon", "service"] as const).map((c) =>
    z.object({ category: z.literal(c), specs: GeneralSpecs.prefault({}), ...itemBase }),
  ),
]);
export type CatalogItemInput = z.input<typeof CatalogItemInput>;
export type CatalogItemParsed = z.output<typeof CatalogItemInput>;

/** A price-list version: from its date on it replaces the one before (CAT-05). */
export const PriceListInput = z.object({
  name: z.string().trim().min(1).max(120),
  validFrom: z.iso.date(),
  /** Start from another version's prices (default: the version in force on `validFrom`). */
  copyFrom: z.uuid().optional().nullable(),
});
export type PriceListInput = z.input<typeof PriceListInput>;

/** A price, in shekels before VAT. */
export const PriceInput = z.object({
  saleIls: z.number().min(0).max(100_000_000),
  costIls: z.number().min(0).max(100_000_000).optional().nullable(),
  supplier: z.string().trim().max(120).optional().nullable(),
});
export type PriceInput = z.input<typeof PriceInput>;
