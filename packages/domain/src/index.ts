import { z } from "zod";
import { BomInput } from "./catalog";
import { Id, Share } from "./primitives";

export * from "./primitives";
export * from "./catalog";
export * from "./combinations";
export * from "./wizard";
import type { Combination } from "./combinations";

/** A proposal template's id: a built-in name or a company template's id (Q-03). */
export const TemplateId = z.string().regex(/^[a-z0-9-]{1,40}$/);

/**
 * Domain schemas shared by the API (validation, OpenAPI) and the clients (forms, types).
 * docs/product/01 §7 (data model). Every tenant-owned entity is scoped by the server; clients never send tenantId.
 */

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
  "privacy:manage",
  "company:export",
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
  // a customer's personal data: export it, erase it on request, and run the retention policy (H-04)
  "privacy:manage": ["owner", "admin"],
  // everything the company holds, in one file (PLT-04)
  "company:export": ["owner"],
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

/** How long an invitation link works (IAM-06). */
export const INVITATION_DAYS = 7;

/** An invitation to join the company (IAM-06): the link works only for this email. */
export const InvitationInput = z.object({
  email: z
    .email()
    .max(320)
    .transform((e) => e.toLowerCase()),
  roles: RoleSet,
  /** Also email the link to the person (when the deployment sends email, B-10). */
  sendEmail: z.boolean().default(false),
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
  /** The modules' tilt from horizontal and azimuth from north (180 = south), for typical-year production (E-09). */
  pvTiltDeg: z.number().min(0).max(90).optional().nullable(),
  pvAzimuthDeg: z.number().min(0).max(360).optional().nullable(),
  connectionAmps: z.number().int().positive().optional().nullable(),
  /** Single-phase (230 V) or three-phase (400 V): with the amps, the connection's capacity (F-08). */
  connectionPhases: z
    .union([z.literal(1), z.literal(3)])
    .optional()
    .nullable(),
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
      /**
       * Typical-year production (E-09): losses from the modules' DC to AC at the meter (PVGIS's default is
       * 14%), the cell temperature model (NOCT) and the modules' power change per °C, ground reflectance, and the
       * orientation used when a site has none. Typical values, for each company to set for its equipment.
       */
      systemLosses: Share.default(0.14),
      noctC: z.number().min(30).max(60).default(45),
      tempCoeffPerC: z.number().min(-0.01).max(0).default(-0.0035),
      albedo: Share.default(0.2),
      defaultTiltDeg: z.number().min(0).max(90).default(20),
      defaultAzimuthDeg: z.number().min(0).max(360).default(180),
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
  /** How long personal data is kept (H-04, AUD-03): meter data in months after upload; null keeps it. */
  privacy: z
    .object({
      loadProfileMonths: z.number().int().min(1).max(240).nullable().default(null),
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
      /** The template new proposals start from (Q-03). */
      defaultTemplateId: TemplateId.default("standard"),
      /**
       * Q-08: "email" asks the signer for a one-time code sent by email before signing (when the deployment
       * sends email); "off" signs with name and consent only.
       */
      signatureOtp: z.enum(["off", "email"]).default("off"),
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
      /** For the accessibility statement (F-13): whom to contact; the company's phone and email otherwise. */
      accessibilityContact: optionalText(120),
      accessibilityPhone: optionalText(40),
      accessibilityEmail: z.email().optional().nullable(),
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
  /**
   * The company's own values for regulation families (B-08, F-11), on its responsibility: they win over the
   * platform pack for their dates. The server checks each against the pack's schema before saving.
   */
  regulationOverrides: z
    .array(
      z.object({
        family: z
          .string()
          .max(80)
          .regex(/^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z0-9_]+)*$/),
        validFrom: z.iso.date(),
        validTo: z.iso.date().nullable(),
        value: z.unknown(),
        note: z.string().trim().min(3).max(500),
        source: z.string().trim().max(500).optional(),
      }),
    )
    .max(50)
    .default([]),
});
export type CompanySettings = z.infer<typeof CompanySettings>;
export type RegulationOverride = CompanySettings["regulationOverrides"][number];
export const DEFAULT_COMPANY_SETTINGS: CompanySettings = CompanySettings.parse({});

// ---- Designs (F-08, F-10) ----

export const MeteringModel = z.enum(["fullSale", "selfConsumptionSurplus", "zeroExport"]);
export type MeteringModel = z.infer<typeof MeteringModel>;

// ---- Consumption estimates (DAT-05, DAT-06, E-07) ----

/** Device categories of a consumer inventory (POR-02). */
export const DeviceCategory = z.enum([
  "hvac",
  "lighting",
  "kitchen",
  "operations",
  "office",
  "general",
  "other",
]);
export type DeviceCategory = z.infer<typeof DeviceCategory>;

const Month = z.number().int().min(1).max(12);
const HebrewDay = z.object({ month: z.number().int().min(1).max(13), day: z.number().int().min(1).max(30) });

/** One line of a consumer inventory: a device type, how many, and when it runs. */
export const ConsumerDevice = z
  .object({
    name: z.string().trim().min(1).max(120),
    category: DeviceCategory.default("general"),
    location: z.string().trim().max(80).optional(),
    watts: z.number().positive().max(10_000_000).optional(),
    horsepower: z.number().positive().max(100_000).optional(),
    quantity: z.number().int().min(1).max(100_000),
    /** Share of the running time the device draws its rated power (a compressor cycling, a dimmed light). */
    dutyFactor: z.number().min(0).max(1).default(1),
    schedule: z
      .object({
        /** 0 = Sunday … 6 = Saturday. */
        days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
        fromHour: z.number().int().min(0).max(23),
        /** Exclusive. A range that ends before it starts runs past midnight (22 → 6). */
        toHour: z.number().int().min(1).max(24),
        months: z.array(Month).min(1).max(12).optional(),
        /**
         * Hebrew-date ranges, inclusive (POR-03): a term, a season. Months: Nisan = 1 … Elul = 6, Tishrei = 7
         * … Adar = 12, Adar II = 13 (Adar in a year without it). A range may run past Tishrei.
         */
        hebrewRanges: z
          .array(z.object({ from: HebrewDay, to: HebrewDay }))
          .min(1)
          .max(6)
          .optional(),
        /** Not running on Shabbat and Yom Tov. */
        offOnHolyDays: z.boolean().default(false),
      })
      .refine((s) => s.fromHour !== s.toHour % 24, {
        message: "The running hours are empty.",
        path: ["toHour"],
      }),
  })
  .refine((d) => (d.watts === undefined) !== (d.horsepower === undefined), {
    message: "Give the power in watts or in horsepower (one of them).",
    path: ["watts"],
  });
export type ConsumerDevice = z.infer<typeof ConsumerDevice>;

/** What an estimate is made of: a consumer inventory, or the kWh of bills with the property type. */
export const LoadEstimateData = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("inventory"),
    devices: z.array(ConsumerDevice).min(1).max(500),
    /** Share of the devices that run at the same time (1 = all of them). */
    diversity: z.number().min(0.1).max(1).default(1),
  }),
  z.object({
    kind: z.literal("bills"),
    propertyType: PropertyType,
    periods: z
      .array(z.object({ months: z.array(Month).min(1).max(12), kwh: z.number().min(0).max(1_000_000_000) }))
      .min(1)
      .max(12)
      .refine((ps) => new Set(ps.flatMap((p) => p.months)).size === ps.flatMap((p) => p.months).length, {
        message: "Each month can be on one bill only.",
      })
      .refine((ps) => ps.some((p) => p.kwh > 0), { message: "The bills have no consumption." }),
  }),
]);
export type LoadEstimateData = z.infer<typeof LoadEstimateData>;

/** A consumption estimate saved on a project: by the company, or sent by the customer from the portal. */
export const LoadEstimateInput = z.object({
  name: z.string().trim().min(1).max(200),
  data: LoadEstimateData,
});
export type LoadEstimateInput = z.input<typeof LoadEstimateInput>;

// ---- Files (B-06) and the customer's data form (Q-09) ----

/** Largest file accepted: 10 MB (a phone photo of a bill, a PDF, an IEC meter export). */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** B-06: a thumbnail's largest size. */
export const MAX_THUMBNAIL_BYTES = 64 * 1024;
/** Files one data-form link may hold. */
export const MAX_INTAKE_FILES = 20;

/** A file as it is sent: its name and its content in base64. The server decides its type from the content. */
export const FileUploadInput = z.object({
  name: z.string().trim().min(1).max(200),
  base64: z
    .string()
    .min(4)
    .max(Math.ceil((MAX_FILE_BYTES * 4) / 3) + 8)
    .regex(/^[A-Za-z0-9+/=\s]+$/),
  /** B-06: a preview of an image, JPEG, WebP or PNG of at most 64 KB, made by the uploading browser. */
  thumbnail: z
    .string()
    .min(4)
    .max(Math.ceil((MAX_THUMBNAIL_BYTES * 4) / 3) + 8)
    .regex(/^[A-Za-z0-9+/=]+$/)
    .optional(),
});
export type FileUploadInput = z.infer<typeof FileUploadInput>;

/**
 * CAT-06: a picture in the company's library (products, its own photos) is at most 1 MB, so a proposal
 * that carries a few stays light. The browser shrinks a larger photo before sending it.
 */
export const MAX_IMAGE_BYTES = 1024 * 1024;

/** A picture for the company's library: JPEG, PNG or WebP (what a PDF can show), with its thumbnail. */
export const ImageUploadInput = z.object({
  name: z.string().trim().min(1).max(200),
  base64: z
    .string()
    .min(4)
    .max(Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 8)
    .regex(/^[A-Za-z0-9+/=\s]+$/),
  thumbnail: z
    .string()
    .min(4)
    .max(Math.ceil((MAX_THUMBNAIL_BYTES * 4) / 3) + 8)
    .regex(/^[A-Za-z0-9+/=]+$/)
    .optional(),
});
export type ImageUploadInput = z.infer<typeof ImageUploadInput>;

export const ImagePatch = z.object({ name: z.string().trim().min(1).max(200) });

/** A link that asks the customer for consumption data, with an optional email to send it to. */
export const IntakeLinkInput = z
  .object({
    email: z.string().trim().email().max(200).optional(),
    note: z.string().trim().max(1000).optional(),
    /** How long the link stays open (default 30 days). */
    days: z.number().int().min(1).max(90).default(30),
  })
  .default({ days: 30 });
export type IntakeLinkInput = z.input<typeof IntakeLinkInput>;

/** The form as the customer leaves it to come back later: kept as typed, checked only when sent. */
export const IntakeDraftInput = z.object({ draft: z.record(z.string(), z.unknown()) });

/** What the customer sends (POR-02..POR-07): checked in full, with consent to the privacy notice. */
export const IntakeSubmission = z.object({
  consent: z.literal(true),
  contact: z
    .object({
      name: z.string().trim().max(200).optional(),
      phone: z.string().trim().max(40).optional(),
      email: z.string().trim().max(200).optional(),
    })
    .default({}),
  propertyType: PropertyType.optional(),
  tariff: z.enum(["flat", "tou", "unknown"]).default("unknown"),
  meter: z.enum(["regular", "smart", "unknown"]).default("unknown"),
  bills: z
    .array(
      z.object({
        months: z.array(z.number().int().min(1).max(12)).min(1).max(2),
        kwh: z.number().min(0).max(1_000_000_000),
      }),
    )
    .max(12)
    .default([])
    .refine((ps) => new Set(ps.flatMap((p) => p.months)).size === ps.flatMap((p) => p.months).length, {
      message: "Each month can be on one bill only.",
    }),
  devices: z.array(ConsumerDevice).max(500).default([]),
  notes: z.string().trim().max(4000).optional(),
});
export type IntakeSubmission = z.input<typeof IntakeSubmission>;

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
  z.object({
    /** A consumption estimate saved on the project (inventory or bills): an estimate. */
    kind: z.literal("estimate"),
    estimateId: Id,
  }),
]);
export type DesignLoad = z.infer<typeof DesignLoad>;

/** Largest meter workbook accepted, as base64 (about 18 MB of file). */
export const MAX_METER_XLSX_BASE64 = 24 * 1024 * 1024;

/**
 * A meter file as it is sent (F-05): the text of a CSV file, or an Excel workbook (.xlsx) in base64. One of
 * the two; the answers to the parser's questions come with it when the user gave them.
 */
export const MeterFileFields = {
  csv: z.string().min(1).max(20_000_000).optional(),
  xlsx: z
    .string()
    .min(1)
    .max(MAX_METER_XLSX_BASE64)
    .regex(/^[A-Za-z0-9+/=\s]+$/)
    .optional(),
  decimalFormat: z.enum(["dot", "comma"]).optional(),
  productionWithoutExport: z.enum(["assumeAllExported", "assumeAllSelfConsumed"]).optional(),
  meterRoles: z
    .record(z.string().min(1).max(100), z.enum(["consumption", "production", "bidirectional", "ignore"]))
    .refine((r) => Object.keys(r).length <= 50, "Too many meters.")
    .optional(),
};

/** How to count each meter the parser asked about (CALC-02), by meter code. */
export const MeterRoles = MeterFileFields.meterRoles;
export type MeterRoles = NonNullable<z.infer<typeof MeterRoles>>;

/** Exactly one of `csv` and `xlsx`. */
export const oneMeterFile = (b: { csv?: string | undefined; xlsx?: string | undefined }) =>
  (b.csv === undefined) !== (b.xlsx === undefined);

/** A meter file saved on a project (F-05): its hourly consumption feeds the project's designs. */
export const LoadProfileInput = z
  .object({ name: z.string().trim().min(1).max(200), ...MeterFileFields })
  .refine(oneMeterFile, { message: "Send the file as csv or as xlsx (one of them).", path: ["csv"] });
export type LoadProfileInput = z.infer<typeof LoadProfileInput>;

/** One design of a project, evaluated by the server engine. Designs are immutable: a change is a new design. */
export const DesignInput = z.object({
  name: z.string().trim().min(1).max(200),
  load: DesignLoad,
  /** An EPW weather file of the project: production from the typical year instead of the company's yield (E-09). */
  weatherFileId: Id.optional(),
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
  /**
   * The bill of quantities (DES-02). When there is one, the server prices it and sets `capexExVat` from it,
   * and the panels and batteries it lists set the system's kWp and kWh.
   */
  bom: BomInput.optional().nullable(),
});
export type DesignInput = z.input<typeof DesignInput>;
export type DesignInputParsed = z.infer<typeof DesignInput>;

/** A new design as the client sends it: the investment either entered or priced from a bill of quantities. */
export const DesignRequest = DesignInput.extend({
  capexExVat: DesignInput.shape.capexExVat.optional(),
}).superRefine((v, ctx) => {
  if (!v.bom && !v.capexExVat) {
    ctx.addIssue({
      code: "custom",
      path: ["capexExVat", "pv"],
      message: "Enter the investment or a bill of quantities.",
    });
  }
});
export type DesignRequest = z.input<typeof DesignRequest>;
export type DesignRequestParsed = z.infer<typeof DesignRequest>;

// ---- Sizing (F-09, CALC-17) ----

export const SizingObjective = z.enum(["npvAtHurdle", "irr", "totalProfit", "payback"]);
export type SizingObjective = z.infer<typeof SizingObjective>;

/** Most PV × storage pairs a sizing run scans. */
export const MAX_SIZING_CANDIDATES = 2_500;

/**
 * A sizing run (F-09): every PV size × storage size in the ranges is simulated hour by hour and costed with
 * the cost model, and the best by the objective is chosen (ties go to the cheaper system).
 */
export const SizingInput = z
  .object({
    load: DesignLoad,
    weatherFileId: Id.optional(),
    metering: MeteringModel,
    fitTrack: z.enum(["staircase", "accelerated"]).default("staircase"),
    urbanPremium: z.boolean().default(false),
    holyBackup: z.boolean().default(false),
    connectionRequestDate: z.iso.date().optional(),
    firstYear: z.number().int().min(2000).max(2100).optional(),
    pv: z.object({
      minKwp: z.number().min(0).max(100_000).default(0),
      maxKwp: z.number().positive().max(100_000),
      stepKwp: z.number().positive().max(100_000),
    }),
    storage: z
      .object({
        /** 0 = PV only. */
        maxKwh: z.number().min(0).max(100_000).default(0),
        stepKwh: z.number().positive().max(100_000).default(10),
      })
      .prefault({}),
    /**
     * Size from the catalog (F-09, DES-03): sizes in whole panels and battery modules, each priced with the
     * cheapest valid parts (with their inverters) from the price list. `costs` then adds what the parts do
     * not include, such as installation.
     */
    catalog: z
      .object({
        panelId: Id,
        /** No battery model: PV only. */
        batteryId: Id.nullable().default(null),
        /** Default: the price list in force on the day of the run. */
        priceListId: Id.nullable().default(null),
        /** DC/AC ratio for an inverter whose catalog entry has none. */
        maxDcAcRatio: z.number().min(1).max(3).default(1.3),
      })
      .optional(),
    /** Shekels before VAT. */
    costs: z.object({
      pvPerKwp: z.number().min(0).max(1_000_000),
      pvFixed: z.number().min(0).max(100_000_000).default(0),
      storagePerKwh: z.number().min(0).max(1_000_000).default(0),
      storageFixed: z.number().min(0).max(100_000_000).default(0),
      otherFixed: z.number().min(0).max(100_000_000).default(0),
    }),
    budgetExVat: z.number().positive().max(1_000_000_000).optional(),
    /** The storage floor, e.g. the Shabbat and holiday backup need (CALC-14). */
    minStorageKwh: z.number().min(0).max(100_000).optional(),
    objective: SizingObjective.default("npvAtHurdle"),
    loan: z
      .object({ fraction: Share, rate: z.number().min(0).max(0.3), years: z.number().int().min(1).max(30) })
      .nullable()
      .default(null),
  })
  .superRefine((v, ctx) => {
    if (v.pv.minKwp > v.pv.maxKwp) {
      ctx.addIssue({
        code: "custom",
        path: ["pv", "minKwp"],
        message: "The range must run from low to high.",
      });
      return;
    }
    const c = sizingCandidates(v);
    if (c.pv.length * c.storage.length > MAX_SIZING_CANDIDATES) {
      ctx.addIssue({
        code: "custom",
        path: ["pv", "stepKwp"],
        message: `At most ${MAX_SIZING_CANDIDATES} combinations; use larger steps or narrower ranges.`,
      });
    }
  });
export type SizingInput = z.input<typeof SizingInput>;
export type SizingInputParsed = z.infer<typeof SizingInput>;

const round3 = (x: number) => Math.round(x * 1000) / 1000;
function steps(from: number, to: number, step: number): number[] {
  const out: number[] = [];
  // at most a little over the limit, so a bad step cannot run away
  for (let i = 0; i <= MAX_SIZING_CANDIDATES + 1; i++) {
    const v = round3(from + i * step);
    if (v > to + 1e-9) break;
    out.push(v);
  }
  if (out.length === 0 || out[out.length - 1]! < to - 1e-9) out.push(round3(to));
  return out;
}

/**
 * The sizes a sizing run scans: PV from the minimum to the maximum in steps, the maximum included; storage
 * from 0 in steps to the maximum, with the backup floor added when it falls between steps (CALC-17).
 */
export function sizingCandidates(v: {
  pv: { minKwp?: number | undefined; maxKwp: number; stepKwp: number };
  storage?: { maxKwh?: number | undefined; stepKwh?: number | undefined } | undefined;
  minStorageKwh?: number | undefined;
}): { pv: number[]; storage: number[] } {
  const pv = steps(v.pv.minKwp ?? 0, v.pv.maxKwp, v.pv.stepKwp);
  const maxKwh = v.storage?.maxKwh ?? 0;
  const storage = maxKwh > 0 ? steps(0, maxKwh, v.storage?.stepKwh ?? 10) : [0];
  const floor = v.minStorageKwh;
  if (
    floor !== undefined &&
    floor > 0 &&
    floor <= maxKwh &&
    !storage.some((s) => Math.abs(s - floor) < 1e-9)
  ) {
    storage.push(round3(floor));
    storage.sort((a, b) => a - b);
  }
  return { pv, storage };
}

/** A sized candidate, as the result lists it. */
export interface SizingCandidate {
  kwp: number;
  storageKwh: number;
  capexExVat: { pv: number; storage: number; other: number };
  /** Investment in year 0 as the customer pays it (VAT included when not reclaimed). */
  investmentIls: number;
  npvIls: number;
  irr: number | null;
  paybackYears: number | null;
  totalProfitIls: number;
  annualPvKwh: number;
  selfConsumptionShare: number | null;
  /** First-year bill reduction and export income, in ILS (before income tax). */
  billSavingsIls: number | null;
  year1IncomeIls: number | null;
  /** The battery's charge and discharge power the engine used (kW); 0 without storage. */
  batteryKw: number;
  /** The inverter's AC size in kVA: from the catalog, or the DC/AC ratio without one. */
  inverterKva: number | null;
  /** The catalog parts priced for this size, when sizing from the catalog. */
  parts?: Combination | null;
}

export type SizingInfeasible =
  | "EMPTY"
  | "OVER_LIMIT"
  | "OVER_BUDGET"
  | "BELOW_FLOOR"
  | "NO_TARIFF"
  /** Sizing from the catalog: no parts meet the combination rules (CAT-03) for this size. */
  | "NO_COMBINATION";

/** One cell of the scan (the year-1 approximation scaled over the years; the best are re-evaluated exactly). */
export interface SizingRow {
  kwp: number;
  storageKwh: number;
  capexExVat: number;
  feasible: boolean;
  reason: SizingInfeasible | null;
  npvIls: number | null;
  irr: number | null;
  paybackYears: number | null;
  totalProfitIls: number | null;
}

export interface SizingResult {
  objective: SizingObjective;
  /** The discount rate the NPV is taken at (the company's). */
  hurdleRate: number;
  best: SizingCandidate;
  alternatives: SizingCandidate[];
  rows: SizingRow[];
  pvCandidates: number[];
  storageCandidates: number[];
  /** Why storage is in the best candidate or not. */
  rationale: { code: "PV_ONLY_BEST" | "STORAGE_IMPROVES" | "STORAGE_REQUIRED"; pvOnlyKwp: number | null };
  assumptions: { code: string; params?: Record<string, string | number> }[];
  warnings: { code: string; message: string; severity: string }[];
  estimate: boolean;
  engineVersion: string;
  regulationVersion: string;
  /** Sizing from the catalog: the models and the price list used. */
  catalog?: {
    priceList: { id: string; name: string; validFrom: string } | null;
    panel: { id: string; name: string };
    battery: { id: string; name: string } | null;
    /** Each part's name (manufacturer and model), by item id. */
    items: Record<string, string>;
  };
}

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
  /** A built-in template ("standard", "short") or one of the company's; default: the company's default. */
  templateId: TemplateId.optional(),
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
  /** The one-time code from the email, when the company asks for one (Q-08). */
  otp: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
  /** Optional drawn signature, a PNG data URL (kept as evidence). */
  signaturePng: z
    .string()
    .max(300_000)
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/)
    .optional(),
});
export type PortalSignInput = z.infer<typeof PortalSignInput>;

/** Where to send the signing code, when the customer has no email on file (Q-08). */
export const PortalOtpInput = z.object({ email: z.string().trim().email().max(200).optional() }).default({});

export const PortalDeclineInput = z.object({ reason: z.string().trim().max(1000).optional() });
