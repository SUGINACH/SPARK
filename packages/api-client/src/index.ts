import type {
  BomCheck,
  CapexGroup,
  CatalogCategory,
  CatalogItemInput,
  CatalogUnit,
  CompanySettings,
  ContactInput,
  CustomerInput,
  DesignInput,
  DesignRequest,
  DesignSummary,
  FileUploadInput,
  ImageUploadInput,
  IntakeLinkInput,
  IntakeSubmission,
  InvitationInput,
  LoadEstimateData,
  LoadEstimateInput,
  LoadProfileInput,
  MeterRoles,
  MemberPatch,
  Permission,
  PortalSignInput,
  PricedBom,
  PricedBomLine,
  PriceInput,
  PriceListInput,
  ProjectInput,
  ProjectStage,
  ProposalInput,
  ProposalStatus,
  RegulationOverride,
  Role,
  SiteInput,
  SizingInput,
  SizingResult,
  SizingWizardAnswers,
  WizardAssumption,
  WizardConfidence,
  WizardErrorCode,
  WizardFlag,
  WizardLimits,
} from "@spark/domain";
import type { QuickEstimate, QuickEstimateInput } from "@spark/engine-lite";
import type { paths } from "./generated/paths";

/**
 * Typed client for the SPARK API (used by web, desktop and mobile). Thin by design: one function per
 * endpoint, errors as ApiError with the server's code.
 *
 * The answer types declared here are the API's response contract (E-01): apps/api/scripts/response-schemas.ts
 * turns them into the response schemas of the OpenAPI document, and the API tests check every answer against
 * them. Change a type here, then run UPDATE_OPENAPI=1 on apps/api/test/openapi-client.test.ts.
 */

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  readonly requestId: string | null;

  constructor(status: number, code: string, message: string, details: unknown, requestId: string | null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export interface Session {
  token: string;
  tenantId: string;
}

/** How the web app signs in (F-02): through the company's identity provider, or with a dev token. */
export type AuthConfig =
  | { mode: "dev" }
  | {
      mode: "oidc";
      authorizationEndpoint: string;
      endSessionEndpoint: string | null;
      clientId: string;
      scope: string;
    };

/** After the provider's code is exchanged: the ID token is the bearer token for the API. */
export interface SignedIn {
  idToken: string;
  /** null when the provider gives none: the person signs in again when the token expires. */
  refreshToken: string | null;
  expiresAt: string;
}

export interface ClientOptions {
  baseUrl: string;
  session: () => Session | null;
  fetch?: typeof fetch;
}

export interface Me {
  userId: string;
  tenantId: string;
  roles: Role[];
  permissions: Permission[];
  subject: string;
}

export interface TeamMember {
  userId: string;
  email: string;
  displayName: string | null;
  roles: Role[];
  active: boolean;
  joinedAt: string;
  disabledAt: string | null;
  /** The signed-in person. */
  self: boolean;
  /** Projects this member is responsible for. */
  projects: number;
}

export type InvitationStatus = "open" | "accepted" | "revoked" | "expired";

export interface InvitationDto {
  id: string;
  email: string;
  roles: Role[];
  status: InvitationStatus;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
}

export interface Team {
  members: TeamMember[];
  invitations: InvitationDto[];
}

/** An active member, to assign work to. */
export interface MemberOption {
  userId: string;
  email: string;
  displayName: string | null;
}

export interface CompanyChoice {
  tenantId: string;
  name: string;
  roles: Role[];
}

export interface InvitationPreview {
  status: "open" | "used" | "revoked" | "expired";
  company: string | null;
  email: string | null;
  roles: Role[];
  expiresAt: string | null;
}

export interface InvitationAccepted {
  tenantId: string;
  company: string;
  roles: Role[];
  alreadyMember: boolean;
}

/** A price in a price-list version, in shekels before VAT; cost, margin and supplier only for those allowed. */
export interface CatalogPrice {
  saleIls: number;
  costIls?: number | null;
  /** (sale − cost) / sale. */
  marginShare?: number | null;
  supplier?: string | null;
}

export interface CatalogItemDto {
  id: string;
  category: CatalogCategory;
  manufacturer: string;
  model: string;
  sku: string | null;
  unit: CatalogUnit;
  capexGroup: CapexGroup;
  specs: Record<string, unknown>;
  rules: Record<string, unknown>;
  active: boolean;
  /** Panels: roof area per panel (its area plus half the spacing it needs). */
  footprintM2?: number;
  /** A picture from the company's library (CAT-06). */
  imageId: string | null;
  createdAt: string;
  updatedAt: string;
  price: CatalogPrice | null;
}

/** A picture in the company's library (CAT-06); the bytes come from `images.content`. */
export interface ImageDto {
  id: string;
  name: string;
  contentType: "image/jpeg" | "image/png" | "image/webp";
  sizeBytes: number;
  hasThumbnail: boolean;
  createdAt: string;
}

export interface PriceListDto {
  id: string;
  name: string;
  validFrom: string;
  currency: string;
  /** The version in force today. */
  current: boolean;
  items: number;
  createdAt: string;
}

export interface CatalogPage {
  priceList: PriceListDto | null;
  costVisible: boolean;
  items: CatalogItemDto[];
}

export interface CustomerDto extends CustomerInput {
  id: string;
  createdAt: string;
  updatedAt: string;
}
export interface ContactDto extends ContactInput {
  id: string;
  customerId: string;
}
export interface SiteDto extends Omit<SiteInput, "existingKwp"> {
  id: string;
  customerId: string;
  existingKwp: number;
}
export interface CustomerDetail extends CustomerDto {
  contacts: ContactDto[];
  sites: SiteDto[];
}
export interface ProjectDto extends ProjectInput {
  id: string;
  stage: ProjectStage;
  customerName?: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface ActivityDto {
  id: string;
  projectId: string;
  kind: "note" | "call" | "meeting" | "task" | "stageChange";
  text: string;
  dueAt: string | null;
  doneAt: string | null;
  createdBy: string | null;
  createdAt: string;
}
export interface ProjectDetail extends ProjectDto {
  activities: ActivityDto[];
  nextStages: ProjectStage[];
}
export interface DesignDto {
  id: string;
  projectId: string;
  name: string;
  summary: DesignSummary;
  engineVersion: string;
  regulationVersion: string;
  createdAt: string;
}
export interface Assumption {
  code: string;
  params?: Record<string, string | number>;
}
/** A node of a design's explanation tree (CALC-21): formula, value, unit and the parameters behind it. */
export interface ExplainNode {
  id: string;
  formula: string;
  value: number | null;
  unit: string;
  children?: ExplainNode[];
  params?: Provenance[];
  confidence?: "high" | "medium" | "low" | "unverified" | "estimate" | "tenant";
  note?: string;
}
export interface EngineWarning {
  code: string;
  message: string;
  severity: string;
}
export interface Provenance {
  family: string;
  validFrom: string;
  validTo: string | null;
  confidence: "high" | "medium" | "low" | "unverified" | "tenant";
  sources: string[];
  assumedForDate?: string;
}
export interface CashFlowRow {
  year: number;
  opYear: number;
  sales: number;
  premium: number;
  savings: number;
  generator: number;
  opex: number;
  replacement: number;
  depreciation: number;
  interest: number;
  principal: number;
  tax: number;
  equityCf: number;
  projectCf: number;
  cumulativeEquity: number;
}
export interface EnergyTotals {
  pv: number;
  load: number;
  direct: number;
  pvToBattery: number;
  pvExport: number;
  curtailed: number;
  gridToBattery: number;
  batteryToLoad: number;
  gridToLoad: number;
  gridImport: number;
  batteryInWindows: number;
  loadInWindows: number;
  equivalentFullCycles: number;
  billIls: number;
}
export interface DesignDetail extends DesignDto {
  input: DesignInput;
  projectTitle: string;
  customerName: string;
  customerKind: "individual" | "business" | "nonProfit";
  vatReclaim: boolean;
  result: DesignResultDto;
  /** The bill of quantities as priced when the design was made, or null (DES-02). */
  bom: DesignBomDto | null;
}

/**
 * A lifetime evaluation from inputs given in full (POST /v1/design/evaluate): energy in year 1, the cash
 * flow, and what the numbers rest on.
 */
export interface EvaluationDto {
  year1: { project: EnergyTotals; baseline: EnergyTotals };
  finance: {
    capex0: number;
    loanAmount: number;
    vatFactor: number;
    rows: CashFlowRow[];
    chosenTrack?: string;
  };
  fitAgorotByYear: number[];
  premiumAgorotByYear: number[];
  provenance: Provenance[];
  warnings: EngineWarning[];
}

/** A saved design's evaluation: also what the server assumed, the years, the place and the settings used. */
export interface DesignResultDto extends EvaluationDto {
  assumptions: Assumption[];
  baseYear: number;
  firstYear: number;
  location: { lat: number; lon: number };
  /** The company assumptions the design was evaluated with (absent on designs saved before they were kept). */
  settings?: CompanySettings;
  /** "Why this number?" (CALC-21); absent on designs saved before it was kept. */
  explain?: ExplainNode;
}

/** A priced bill of quantities; cost and margin are null (and absent per line) without `catalog:cost`. */
export interface DesignBomDto {
  priceList: { id: string; name: string; validFrom: string } | null;
  checks: BomCheck[];
  costVisible: boolean;
  priced: Omit<PricedBom, "lines" | "linesWithoutCost"> & {
    lines: (Omit<PricedBomLine, "unitCostIls" | "costIls"> &
      Partial<Pick<PricedBomLine, "unitCostIls" | "costIls">>)[];
    linesWithoutCost: number | null;
  };
}

export type SensitivityVariable =
  | "capex"
  | "yield"
  | "tariff"
  | "retailEscalation"
  | "cpi"
  | "discountRate"
  | "loanRate"
  | "batteryDegradation";

export interface SensitivityMetrics {
  npvIls: number;
  irr: number | null;
  paybackYears: number | null;
}

/** One-at-a-time sensitivity of a design (SIZ-10). */
export interface DesignSensitivity {
  designId: string;
  base: SensitivityMetrics;
  /** False when the engine or the regulation values changed since the design was saved. */
  current: boolean;
  saved: SensitivityMetrics;
  horizonYears: number;
  rows: {
    variable: SensitivityVariable;
    /** "relative": base, low and high are factors (1 = as designed); "absolute": they are rates. */
    kind: "relative" | "absolute";
    step: number;
    base: number;
    low: number;
    high: number;
    atLow: SensitivityMetrics;
    atHigh: SensitivityMetrics;
  }[];
}

export interface LoadProfileDto {
  id: string;
  projectId: string;
  name: string;
  from: string;
  to: string;
  totalKwh: number;
  coverage: number;
  quality: {
    resolutionMinutes: number;
    meters: { code: string; role: string; readings: number }[];
    warnings: { code: string; message: string; severity: string; params?: Record<string, string> }[];
  };
  createdAt: string;
}

export interface HolyBackup {
  profile: { id: string; name: string; projectId: string; from: string; to: string };
  settings: {
    entryOffsetMinutes: number;
    exitOffsetMinutes: number;
    margin: number;
    depthOfDischarge: number;
    dischargeEfficiency: number;
  };
  location: {
    lat: number;
    lon: number;
    assumption: { code: string; params?: Record<string, string | number> };
  };
  windows: {
    start: string;
    end: string;
    hours: number;
    chainLength: number;
    label: string;
    firstDay: string;
    energyKwh: number;
  }[];
  requirements: {
    chainLength: number;
    basis: "measured" | "scaled";
    energyKwh: number;
    usableRequiredKwh: number;
    nominalRequiredKwh: number;
    generatorCostIls: number | null;
    futureOccurrences: number;
    nextOccurrences: string[];
  }[];
  warnings: { code: string; message: string; severity: string; params?: Record<string, string> }[];
}

export interface ProposalPricing {
  lines: { description: string; amountExVat: number }[];
  subtotalExVat: number;
  discountPct: number;
  discountExVat: number;
  netExVat: number;
  vatRate: number;
  vatIls: number;
  totalInclVat: number;
}
export interface ProposalVersionDto {
  id: string;
  version: number;
  status: ProposalStatus;
  designId: string;
  templateId: string;
  validUntil: string;
  expired: boolean;
  htmlSha256: string;
  approvedAt: string | null;
  createdAt: string;
  input: ProposalInput;
  pricing: ProposalPricing;
  summary: DesignSummary;
  /** The whole discount off the price list (the bill of quantities' and the proposal's); null before it was kept. */
  effectiveDiscountPct: number | null;
}
/** A consumption estimate saved on a project (DAT-05, DAT-06). */
export interface LoadEstimateDto {
  id: string;
  projectId: string;
  name: string;
  kind: LoadEstimateData["kind"];
  origin: "staff" | "portal";
  data: LoadEstimateData;
  createdAt: string;
  updatedAt: string;
}

/** The details of a company's accessibility statement (F-13). */
export interface AccessibilityStatement {
  company: string;
  contact: { name: string | null; phone: string | null; email: string | null; address: string | null };
  updated: string;
}

/** What a search found (F-02), up to eight of each. */
export interface SearchResults {
  q: string;
  customers: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    locality: string | null;
  }[];
  projects: { id: string; title: string; stage: ProjectStage; customerName: string }[];
  proposals: { id: string; number: string; status: ProposalStatus | null; customerName: string }[];
}

/** A typical year on the project's site (E-09). */
export interface WeatherSummary {
  place: string;
  lat: number;
  lon: number;
  ghiKwhPerM2: number;
  kwhPerKwp: number;
  tiltDeg: number;
  azimuthDeg: number;
  orientation: "site" | "default";
  companyYield: number;
}

/** A file of a project (B-06). */
export interface FileDto {
  id: string;
  projectId: string;
  name: string;
  contentType: string;
  sizeBytes: number;
  origin: "staff" | "portal";
  fromDataForm: boolean;
  /** B-06: a preview made by the uploading browser (images only). */
  hasThumbnail?: boolean;
  createdAt: string;
}

/** A data-form link (Q-09), with what the customer sent once the form is sent. */
export interface IntakeLinkDto {
  id: string;
  status: "open" | "submitted" | "expired" | "revoked";
  reference: string;
  createdAt: string;
  expiresAt: string;
  submittedAt: string | null;
  submission: {
    contact?: { name?: string; phone?: string; email?: string };
    propertyType?: string;
    tariff?: "flat" | "tou" | "unknown";
    meter?: "regular" | "smart" | "unknown";
    notes?: string;
    estimates?: string[];
  } | null;
  files: number;
}

export interface IntakeFile {
  id: string;
  name: string;
  sizeBytes: number;
  createdAt: string;
}

/** The data form as the customer sees it. */
export interface IntakeForm {
  status: "open" | "submitted" | "expired";
  reference: string;
  company: { name: string; accent: string | null; logoDataUrl?: string | null };
  customerName: string;
  projectTitle: string;
  expiresAt: string;
  submittedAt: string | null;
  draft: Record<string, unknown>;
  files: IntakeFile[];
  maxFiles: number;
}

/** One source in the comparison of a project's consumption sources (E-07). */
export interface LoadSource {
  id: string;
  type: "meter" | "inventory" | "bills";
  name: string;
  origin: "staff" | "portal" | null;
  annualKwh: number;
  period: { from: string; to: string } | null;
  coverage: number;
  monthlyKwh: (number | null)[];
  weekdayHourly: number[];
  saturdayHourly: number[];
  ratioToPrimary: number | null;
  disagrees: boolean;
}

export interface LoadSources {
  baseYear: number;
  threshold: number;
  primaryId: string | null;
  sources: LoadSource[];
  warnings: { source: string; code: string; message: string }[];
}

/** How a sync with the company's Google Sheet went. */
export interface SheetSyncSummary {
  at: string;
  pulled: Record<string, { created: number; updated: number }>;
  pushed: Record<string, { created: number; updated: number; deleted: number }>;
  /** Notes made in projects from what only the sheet keeps. */
  notes: number;
  conflicts: { table: string; id: string; kept: "sheet" | "here" }[];
  skipped: { table: string; id: string; code: string; detail?: string }[];
  /** Rows deleted in the sheet that are kept here. */
  deletedInSheet: number;
}

/** The company's connection to its Google Sheet (apps/sheet-script). */
export type SheetConnection =
  | { available: boolean; connected: false }
  | {
      available: boolean;
      connected: true;
      url: string;
      username: string;
      defaultCustomerKind: "individual" | "business" | "nonProfit";
      defaultVatReclaim: boolean;
      lastPullAt: string | null;
      lastSync: SheetSyncSummary | null;
      syncing: boolean;
      connectedAt: string;
      /** Given when the connection was just made. */
      role?: "editor" | "viewer";
    };

export interface SheetConnectInput {
  url: string;
  username: string;
  password: string;
  defaultCustomerKind?: "individual" | "business" | "nonProfit";
  defaultVatReclaim?: boolean;
}

/** An outgoing email and how its delivery went (B-10). */
export interface OutboxItem {
  id: string;
  kind: string;
  to: string;
  subject: string;
  status: "queued" | "sending" | "sent" | "failed";
  attempts: number;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
}

/** What erasing a customer's personal data did (H-04). */
export interface EraseResult {
  loadProfiles: number;
  activities: number;
  contacts: number;
  links: number;
  files: number;
  versionsRemoved: number;
  proposalsRemoved: number;
  signedKept: number;
}

/** Conditions a template section can depend on (a closed list, Q-01). */
export type TemplateShowIf = "hasBattery" | "hasDiscount" | "holyBackup" | "estimate" | "notEstimate";
/** A proposal template section; the server checks it against the template schema. */
export type TemplateSection = { showIf?: TemplateShowIf } & (
  | { kind: "cover"; title: string }
  | { kind: "header"; title: string }
  | { kind: "text"; heading?: string; body: string }
  | { kind: "system"; heading: string }
  | { kind: "pricing"; heading: string }
  | { kind: "assumptions"; heading: string }
  | { kind: "economics"; heading: string; detail: "full" | "summary" }
  | { kind: "signature"; heading: string; body?: string }
  | {
      kind: "image";
      /** A picture from the library, or the main components' pictures from the catalog. */
      source: "library" | "equipment";
      imageId?: string;
      caption?: string;
      size?: "full" | "half";
    }
  | { kind: "pageBreak" }
);
export interface ProposalTemplate {
  id: string;
  name: string;
  accent: string;
  sections: TemplateSection[];
}
export interface TemplateSummary {
  id: string;
  name: string;
  sections: number;
  updatedAt: string | null;
  builtIn: boolean;
  isDefault: boolean;
}
export interface TemplateList {
  items: TemplateSummary[];
  defaultId: string;
  mergeFields: string[];
  showIf: TemplateShowIf[];
}
export type TemplateBody = Pick<ProposalTemplate, "name" | "accent" | "sections">;

/** What a catalog import would do, or did (CAT-07). */
export interface CatalogImportReport {
  applied: boolean;
  created: number;
  updated: number;
  unchanged: number;
  prices: number;
  sheets: { name: string; category: string | null; rows: number }[];
  issues: {
    sheet: string;
    row: number | null;
    column: string | null;
    code: "NO_HEADER" | "REQUIRED" | "INVALID" | "DUPLICATE_IN_FILE" | "CATEGORY_MISMATCH" | "DUPLICATE_SKU";
  }[];
  ignoredColumns: string[];
  lines: { sheet: string; row: number; action: "create" | "update" | "unchanged"; name: string }[];
}

/** A background job (B-07); for now, sizing runs (F-09). */
export interface JobDto {
  id: string;
  kind: "sizing";
  projectId: string | null;
  status: "queued" | "running" | "done" | "failed";
  /** 0..1 while running. */
  progress: number;
  input: SizingInput;
  result: SizingResult | null;
  error: { code: string; message: string } | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}
export type SizingRunDto = Omit<JobDto, "input" | "result"> & { best: SizingResult["best"] | null };

/** The catalog models a wizard can size from (null when the company has no priced panel). */
export interface WizardCatalogDto {
  available: boolean;
  panelId: string | null;
  batteryId: string | null;
  priceListId: string | null;
  panelName: string | null;
  batteryName: string | null;
  priceListName: string | null;
}

/** A project's sizing wizard: saved answers, the assumptions they lead to, and the confidence. */
export interface WizardDto {
  answers: SizingWizardAnswers;
  assumptions: WizardAssumption[];
  confidence: WizardConfidence;
  flags: WizardFlag[];
  limits: WizardLimits;
  ready: boolean;
  missing: WizardErrorCode | null;
  catalog: WizardCatalogDto;
  vatRate: number;
  vatReclaim: boolean;
  lastJobId: string | null;
  profiles: { id: string; name: string }[];
}

export interface ProposalDto {
  id: string;
  projectId: string;
  number: string;
  createdAt: string;
  current: ProposalVersionDto;
}
export interface ProposalEventDto {
  id: number;
  kind: string;
  versionId: string | null;
  occurredAt: string;
  actorUserId: string | null;
  ip: string | null;
  userAgent: string | null;
  documentSha256: string | null;
  details: Record<string, unknown>;
}
export interface ProposalDetail extends ProposalDto {
  projectTitle: string | null;
  customerName: string | null;
  customerEmail: string | null;
  versions: ProposalVersionDto[];
  links: { id: string; createdAt: string; expiresAt: string; revokedAt: string | null; active: boolean }[];
  events: ProposalEventDto[];
}
export interface ProposalDocument {
  html: string;
  sha256: string;
  signed: { name: string; at: string; documentSha256: string } | null;
}
export interface PortalProposal {
  companyName: string;
  /** The company's look around the document (F-01); absent from servers before it. */
  branding?: { accent: string; logoDataUrl: string | null };
  number: string;
  version: number;
  status: ProposalStatus;
  validUntil: string;
  expired: boolean;
  html: string;
  documentSha256: string;
  signed: { name: string; at: string } | null;
  /** "email": signing needs a one-time code sent by email (Q-08). */
  signatureOtp: "off" | "email";
  /** Where the code goes, masked; null when the signer must give an address. */
  otpTo: string | null;
}

export interface Page<T> {
  items: T[];
  limit: number;
  offset: number;
}
/** Statistics of the peak days of a season (ANL-04). */
export interface PeakDaySummary {
  count: number;
  median: number | null;
  trimmedMean: number | null;
  topMean: number | null;
  bottomMean: number | null;
}

/** A meter file read and analysed (ANL-01..08), without saving it. */
export interface MeterFileAnalysis {
  engineVersion: string;
  regulationPack: { id: string; version: string };
  metadata: { customerName?: string; address?: string; meterType?: string; meterNumber?: string };
  quality: {
    resolutionMinutes: number;
    readingsUsed: number;
    meters: { code: string; label: string; role: string; readings: number; use: string }[];
    coverage: { ratio: number; expectedHours: number };
    warnings: {
      code: string;
      message: string;
      severity: string;
      details?: Record<string, string | number>;
    }[];
  };
  /** Hourly kWh from the first hour (UTC hours since the epoch); null where the file has no reading. */
  load: { startHour: number; values: (number | null)[] };
  production: { startHour: number; values: (number | null)[] } | null;
  aggregates: {
    totalKwh: number;
    totalCostIls: number;
    byMonth: { month: string; kwh: number; peakKwh: number; offPeakKwh: number }[];
    hourOfDayAverage: number[];
  };
  peakDays: { season: "winter" | "summer" | "combined"; consumption: PeakDaySummary; cost: PeakDaySummary }[];
  exceptions: {
    date: string;
    kind: "calendar" | "statistical";
    kwh: number | null;
    direction?: "high" | "low";
    reason: string;
  }[];
  yearOverYear: null | {
    previous: { from: string; to: string; kwh: number };
    current: { from: string; to: string; kwh: number };
    changeRatio: number | null;
    valid: boolean;
  };
  provenance: Provenance[];
}

/** One change in the audit log: who, when, what, and the fields before and after. */
export interface AuditEntry {
  id: number;
  occurredAt: string;
  actorUserId: string | null;
  requestId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  changes: unknown;
}

/** The body of a lifetime evaluation without saving (a load series of its own, the system and the finance). */
export type EvaluateDesignBody = NonNullable<
  paths["/v1/design/evaluate"]["post"]["requestBody"]
>["content"]["application/json"];

export interface TouDay {
  date: string;
  hebrewDate: string;
  currentHour: number | null;
  season: "winter" | "transition" | "summer";
  dayType: "weekday" | "friday" | "restDay";
  peakHours: number[];
  specialDays: string[];
}

export function createApiClient(options: ClientOptions) {
  const doFetch = options.fetch ?? fetch;

  /** A file from the API (an export); with a body, the request is a POST of JSON. */
  async function requestBlob(path: string, body?: unknown): Promise<Blob> {
    const session = options.session();
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["content-type"] = "application/json";
    if (session) {
      headers.authorization = `Bearer ${session.token}`;
      if (session.tenantId) headers["x-tenant-id"] = session.tenantId;
    }
    let res: Response;
    try {
      res = await doFetch(
        `${options.baseUrl}${path}`,
        body !== undefined ? { method: "POST", headers, body: JSON.stringify(body) } : { headers },
      );
    } catch (e) {
      throw new ApiError(0, "NETWORK", (e as Error).message, undefined, null);
    }
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as {
        error?: { code?: string; message?: string };
      } | null;
      throw new ApiError(
        res.status,
        data?.error?.code ?? "HTTP_" + res.status,
        data?.error?.message ?? res.statusText,
        undefined,
        res.headers.get("x-request-id"),
      );
    }
    return res.blob();
  }

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const session = options.session();
    const headers: Record<string, string> = { accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (session) {
      headers.authorization = `Bearer ${session.token}`;
      // empty before the person has chosen or joined a company (identity-only endpoints)
      if (session.tenantId) headers["x-tenant-id"] = session.tenantId;
    }
    let res: Response;
    try {
      res = await doFetch(`${options.baseUrl}${path}`, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch (e) {
      throw new ApiError(0, "NETWORK", (e as Error).message, undefined, null);
    }
    const requestId = res.headers.get("x-request-id");
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    const data = text ? (JSON.parse(text) as unknown) : null;
    if (!res.ok) {
      const err = (data as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
      throw new ApiError(
        res.status,
        err?.code ?? "HTTP_" + res.status,
        err?.message ?? res.statusText,
        err?.details,
        requestId,
      );
    }
    return data as T;
  }

  const qs = (params: Record<string, string | number | undefined>) => {
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
    const out = s.toString();
    return out ? `?${out}` : "";
  };

  return {
    auth: {
      config: () => request<AuthConfig>("GET", "/v1/auth/config"),
      token: (input: { code: string; codeVerifier: string; redirectUri: string; nonce: string }) =>
        request<SignedIn>("POST", "/v1/auth/token", input),
      refresh: (refreshToken: string) => request<SignedIn>("POST", "/v1/auth/refresh", { refreshToken }),
    },
    me: () => request<Me>("GET", "/v1/me"),
    /** The companies the signed-in person can work in (no company needs to be chosen yet). */
    companies: () => request<{ items: CompanyChoice[] }>("GET", "/v1/me/companies"),
    team: {
      get: () => request<Team>("GET", "/v1/team"),
      invite: (input: InvitationInput) =>
        request<{ invitation: InvitationDto; token: string; emailed: boolean }>(
          "POST",
          "/v1/invitations",
          input,
        ),
      revoke: (id: string) => request<InvitationDto>("POST", `/v1/invitations/${id}/revoke`),
      update: (userId: string, patch: MemberPatch) =>
        request<{ userId: string; roles: Role[]; active: boolean; disabledAt: string | null }>(
          "PATCH",
          `/v1/members/${userId}`,
          patch,
        ),
      transfer: (userId: string, toUserId: string) =>
        request<{ projects: number }>("POST", `/v1/members/${userId}/transfer`, { toUserId }),
    },
    members: {
      list: () => request<{ items: MemberOption[] }>("GET", "/v1/members"),
    },
    invitations: {
      preview: (token: string) => request<InvitationPreview>("POST", "/v1/invitations/preview", { token }),
      accept: (token: string) => request<InvitationAccepted>("POST", "/v1/invitations/accept", { token }),
    },
    catalog: {
      items: (q?: {
        category?: CatalogCategory;
        q?: string;
        active?: "true" | "all";
        priceListId?: string;
      }) => request<CatalogPage>("GET", `/v1/catalog/items${qs({ ...q })}`),
      create: (input: CatalogItemInput) => request<CatalogItemDto>("POST", "/v1/catalog/items", input),
      update: (id: string, input: CatalogItemInput) =>
        request<CatalogItemDto>("PUT", `/v1/catalog/items/${id}`, input),
      duplicate: (id: string) => request<CatalogItemDto>("POST", `/v1/catalog/items/${id}/duplicate`),
      priceLists: () => request<{ items: PriceListDto[] }>("GET", "/v1/catalog/price-lists"),
      createPriceList: (input: PriceListInput) =>
        request<PriceListDto>("POST", "/v1/catalog/price-lists", input),
      setPrice: (priceListId: string, itemId: string, input: PriceInput) =>
        request<CatalogPrice>("PUT", `/v1/catalog/price-lists/${priceListId}/prices/${itemId}`, input),
      removePrice: (priceListId: string, itemId: string) =>
        request<void>("DELETE", `/v1/catalog/price-lists/${priceListId}/prices/${itemId}`),
      exportXlsx: (priceListId?: string) => requestBlob(`/v1/catalog/export.xlsx${qs({ priceListId })}`),
      /** The workbook as base64; `apply: false` checks and reports only. */
      import: (body: { file: string; priceListId?: string | null; apply: boolean }) =>
        request<CatalogImportReport>("POST", "/v1/catalog/import", body),
    },
    /** The company's picture library (CAT-06). */
    images: {
      list: () => request<{ items: ImageDto[] }>("GET", "/v1/images"),
      upload: (input: ImageUploadInput) => request<ImageDto>("POST", "/v1/images", input),
      rename: (id: string, name: string) => request<ImageDto>("PATCH", `/v1/images/${id}`, { name }),
      remove: (id: string) => request<void>("DELETE", `/v1/images/${id}`),
      content: (id: string) => requestBlob(`/v1/images/${id}/content`),
      thumbnail: (id: string) => requestBlob(`/v1/images/${id}/thumbnail`),
    },
    customers: {
      list: (q?: { q?: string; limit?: number; offset?: number }) =>
        request<Page<CustomerDto>>("GET", `/v1/customers${qs({ ...q })}`),
      get: (id: string) => request<CustomerDetail>("GET", `/v1/customers/${id}`),
      create: (input: CustomerInput) => request<CustomerDto>("POST", "/v1/customers", input),
      update: (id: string, patch: Partial<CustomerInput>) =>
        request<CustomerDto>("PATCH", `/v1/customers/${id}`, patch),
      remove: (id: string) => request<void>("DELETE", `/v1/customers/${id}`),
      addContact: (id: string, input: ContactInput) =>
        request<ContactDto>("POST", `/v1/customers/${id}/contacts`, input),
      addSite: (id: string, input: Partial<SiteInput> & { name: string }) =>
        request<SiteDto>("POST", `/v1/customers/${id}/sites`, input),
      updateSite: (siteId: string, patch: Partial<SiteInput>) =>
        request<SiteDto>("PATCH", `/v1/sites/${siteId}`, patch),
    },
    projects: {
      list: (q?: { stage?: ProjectStage; customerId?: string; limit?: number; offset?: number }) =>
        request<Page<ProjectDto>>("GET", `/v1/projects${qs({ ...q })}`),
      get: (id: string) => request<ProjectDetail>("GET", `/v1/projects/${id}`),
      create: (input: ProjectInput) => request<ProjectDto>("POST", "/v1/projects", input),
      update: (id: string, patch: Partial<ProjectInput>) =>
        request<ProjectDto>("PATCH", `/v1/projects/${id}`, patch),
      moveStage: (id: string, stage: ProjectStage, note?: string) =>
        request<ProjectDto>("POST", `/v1/projects/${id}/stage`, { stage, ...(note ? { note } : {}) }),
      addActivity: (
        id: string,
        input: { kind: "note" | "call" | "meeting" | "task"; text: string; dueAt?: string | null },
      ) => request<ActivityDto>("POST", `/v1/projects/${id}/activities`, input),
      completeActivity: (activityId: string) =>
        request<ActivityDto>("POST", `/v1/activities/${activityId}/done`),
    },
    settings: {
      company: () => request<CompanySettings>("GET", "/v1/settings/company"),
      saveCompany: (settings: CompanySettings) =>
        request<CompanySettings>("PUT", "/v1/settings/company", settings),
    },
    designs: {
      list: (projectId: string) =>
        request<{ items: DesignDto[] }>("GET", `/v1/projects/${projectId}/designs`),
      create: (projectId: string, input: DesignRequest) =>
        request<DesignDto>("POST", `/v1/projects/${projectId}/designs`, input),
      get: (id: string) => request<DesignDetail>("GET", `/v1/designs/${id}`),
      sensitivity: (id: string) => request<DesignSensitivity>("GET", `/v1/designs/${id}/sensitivity`),
      exportXlsx: (id: string) => requestBlob(`/v1/designs/${id}/export.xlsx`),
      remove: (id: string) => request<void>("DELETE", `/v1/designs/${id}`),
      /** A lifetime evaluation without saving anything, for integrations. */
      evaluate: (body: EvaluateDesignBody) => request<EvaluationDto>("POST", "/v1/design/evaluate", body),
    },
    estimate: {
      /** The same quick estimate as the offline one (engine-lite), computed by the server. */
      quick: (input: QuickEstimateInput) => request<QuickEstimate>("POST", "/v1/estimate/quick", input),
    },
    audit: {
      list: (q?: { entity?: string; entityId?: string; limit?: number }) =>
        request<{ items: AuditEntry[] }>("GET", `/v1/audit${qs({ ...q })}`),
    },
    /** The company's Google Sheet: connection and sync. */
    sheets: {
      get: () => request<SheetConnection>("GET", "/v1/integrations/sheets"),
      connect: (input: SheetConnectInput) =>
        request<SheetConnection>("PUT", "/v1/integrations/sheets", input),
      test: () =>
        request<{ version: string; username: string; role: "editor" | "viewer" }>(
          "POST",
          "/v1/integrations/sheets/test",
        ),
      sync: () => request<SheetSyncSummary>("POST", "/v1/integrations/sheets/sync"),
      sample: () =>
        request<{ customerId: string; projectId: string; sync: SheetSyncSummary }>(
          "POST",
          "/v1/integrations/sheets/sample",
        ),
      disconnect: () => request<void>("DELETE", "/v1/integrations/sheets"),
    },
    email: {
      status: () => request<{ enabled: boolean }>("GET", "/v1/email/status"),
      outbox: () => request<{ items: OutboxItem[] }>("GET", "/v1/email/outbox"),
    },
    privacy: {
      /** Everything held about a customer, as a JSON file. */
      personalData: (customerId: string) => requestBlob(`/v1/customers/${customerId}/personal-data`),
      erase: (customerId: string) =>
        request<EraseResult>("POST", `/v1/customers/${customerId}/erase`, { confirm: true }),
      runRetention: () =>
        request<{ months: number | null; removed: number }>("POST", "/v1/privacy/retention"),
      /** Everything the company holds, as a zip of JSON files (owner only). */
      companyExport: () => requestBlob("/v1/company/export"),
    },
    templates: {
      list: () => request<TemplateList>("GET", "/v1/proposal-templates"),
      get: (id: string) =>
        request<{ template: ProposalTemplate; builtIn: boolean }>("GET", `/v1/proposal-templates/${id}`),
      copy: (copyFrom: string, name: string) =>
        request<{ template: ProposalTemplate; builtIn: boolean }>("POST", "/v1/proposal-templates", {
          copyFrom,
          name,
        }),
      save: (id: string, body: TemplateBody) =>
        request<{ template: ProposalTemplate; builtIn: boolean }>(
          "PUT",
          `/v1/proposal-templates/${id}`,
          body,
        ),
      remove: (id: string) => request<void>("DELETE", `/v1/proposal-templates/${id}`),
      makeDefault: (id: string) =>
        request<{ defaultId: string }>("PUT", `/v1/proposal-templates/${id}/default`),
      preview: (body: TemplateBody) =>
        request<{ html: string; unknownFields: string[] }>("POST", "/v1/proposal-templates/preview", body),
    },
    sizing: {
      start: (projectId: string, input: SizingInput) =>
        request<JobDto>("POST", `/v1/projects/${projectId}/sizing`, input),
      list: (projectId: string) =>
        request<{ items: SizingRunDto[] }>("GET", `/v1/projects/${projectId}/sizing`),
    },
    wizard: {
      get: (projectId: string) => request<WizardDto>("GET", `/v1/projects/${projectId}/sizing-wizard`),
      save: (projectId: string, answers: SizingWizardAnswers) =>
        request<WizardDto>("PUT", `/v1/projects/${projectId}/sizing-wizard`, answers),
      run: (projectId: string) => request<JobDto>("POST", `/v1/projects/${projectId}/sizing-wizard/run`),
    },
    jobs: {
      get: (id: string) => request<JobDto>("GET", `/v1/jobs/${id}`),
    },
    loadProfiles: {
      list: (projectId: string) =>
        request<{ items: LoadProfileDto[] }>("GET", `/v1/projects/${projectId}/load-profiles`),
      create: (projectId: string, input: LoadProfileInput) =>
        request<LoadProfileDto>("POST", `/v1/projects/${projectId}/load-profiles`, input),
      remove: (id: string) => request<void>("DELETE", `/v1/load-profiles/${id}`),
      holyBackup: (id: string) => request<HolyBackup>("GET", `/v1/load-profiles/${id}/holy-backup`),
      exportXlsx: (id: string) => requestBlob(`/v1/load-profiles/${id}/export.xlsx`),
    },
    accessibility: {
      mine: () => request<AccessibilityStatement>("GET", "/v1/accessibility"),
      forLink: (token: string) => request<AccessibilityStatement>("GET", `/v1/public/accessibility/${token}`),
    },
    /** Customers, projects and proposals matching a text (F-02). */
    search: (q: string) => request<SearchResults>("GET", `/v1/search?q=${encodeURIComponent(q)}`),
    regulationOverrides: {
      /** Replaces the company's own regulation values; each is checked against the pack. */
      save: (overrides: RegulationOverride[]) =>
        request<{ overrides: RegulationOverride[]; version: string }>("PUT", "/v1/regulation/overrides", {
          overrides,
        }),
    },
    loadEstimates: {
      list: (projectId: string) =>
        request<{ items: LoadEstimateDto[] }>("GET", `/v1/projects/${projectId}/load-estimates`),
      get: (id: string) => request<LoadEstimateDto>("GET", `/v1/load-estimates/${id}`),
      create: (projectId: string, input: LoadEstimateInput) =>
        request<LoadEstimateDto>("POST", `/v1/projects/${projectId}/load-estimates`, input),
      update: (id: string, input: LoadEstimateInput) =>
        request<LoadEstimateDto>("PUT", `/v1/load-estimates/${id}`, input),
      remove: (id: string) => request<void>("DELETE", `/v1/load-estimates/${id}`),
      /** Every consumption source of the project side by side (E-07). */
      compare: (projectId: string) => request<LoadSources>("GET", `/v1/projects/${projectId}/load-sources`),
    },
    proposals: {
      list: (projectId: string) =>
        request<{ items: ProposalDto[] }>("GET", `/v1/projects/${projectId}/proposals`),
      create: (projectId: string, input: ProposalInput) =>
        request<ProposalDto>("POST", `/v1/projects/${projectId}/proposals`, input),
      get: (id: string) => request<ProposalDetail>("GET", `/v1/proposals/${id}`),
      newVersion: (id: string, input: ProposalInput) =>
        request<ProposalDto>("POST", `/v1/proposals/${id}/versions`, input),
      submit: (id: string) => request<ProposalDto>("POST", `/v1/proposals/${id}/submit`),
      approve: (id: string) => request<ProposalDto>("POST", `/v1/proposals/${id}/approve`),
      /** A share link; with an address, the link is also emailed (when the deployment sends email). */
      createLink: (id: string, send?: { email: string; note?: string }) =>
        request<{ id: string; token: string; path: string; expiresAt: string; emailed: boolean }>(
          "POST",
          `/v1/proposals/${id}/links`,
          send ?? {},
        ),
      revokeLink: (id: string, linkId: string) =>
        request<{ id: string; revokedAt: string }>("POST", `/v1/proposals/${id}/links/${linkId}/revoke`),
      document: (id: string, versionId: string) =>
        request<ProposalDocument>("GET", `/v1/proposals/${id}/versions/${versionId}/document`),
      pdf: (id: string, versionId: string) => requestBlob(`/v1/proposals/${id}/versions/${versionId}/pdf`),
    },
    files: {
      list: (projectId: string) => request<{ items: FileDto[] }>("GET", `/v1/projects/${projectId}/files`),
      upload: (projectId: string, input: FileUploadInput) =>
        request<FileDto>("POST", `/v1/projects/${projectId}/files`, input),
      content: (id: string) => requestBlob(`/v1/files/${id}/content`),
      /** An image's preview (B-06). */
      thumbnail: (id: string) => requestBlob(`/v1/files/${id}/thumbnail`),
      remove: (id: string) => request<void>("DELETE", `/v1/files/${id}`),
      /** What an EPW weather file gives on the project's site (E-09). */
      weather: (id: string) => request<WeatherSummary>("GET", `/v1/files/${id}/weather`),
      /** Reads a stored CSV or XLSX meter export into a meter file of the project. */
      importMeter: (
        id: string,
        input: {
          name?: string;
          decimalFormat?: "dot" | "comma";
          productionWithoutExport?: "assumeAllExported" | "assumeAllSelfConsumed";
          meterRoles?: MeterRoles;
        } = {},
      ) => request<LoadProfileDto>("POST", `/v1/files/${id}/import-meter`, input),
    },
    intakeLinks: {
      list: (projectId: string) =>
        request<{ items: IntakeLinkDto[] }>("GET", `/v1/projects/${projectId}/intake-links`),
      create: (projectId: string, input: IntakeLinkInput = {}) =>
        request<IntakeLinkDto & { token: string; path: string; emailed: boolean }>(
          "POST",
          `/v1/projects/${projectId}/intake-links`,
          input,
        ),
      revoke: (id: string) =>
        request<{ id: string; status: "revoked" }>("POST", `/v1/intake-links/${id}/revoke`),
    },
    /** The customer's data form (Q-09): no sign-in, the token is the key. */
    intake: {
      get: (token: string) => request<IntakeForm>("GET", `/v1/intake/${token}`),
      saveDraft: (token: string, draft: Record<string, unknown>) =>
        request<{ saved: true }>("PUT", `/v1/intake/${token}/draft`, { draft }),
      upload: (token: string, input: FileUploadInput) =>
        request<IntakeFile>("POST", `/v1/intake/${token}/files`, input),
      removeFile: (token: string, fileId: string) =>
        request<void>("DELETE", `/v1/intake/${token}/files/${fileId}`),
      submit: (token: string, input: IntakeSubmission) =>
        request<{ status: "submitted"; reference: string; submittedAt: string }>(
          "POST",
          `/v1/intake/${token}/submit`,
          input,
        ),
    },
    portal: {
      get: (token: string) => request<PortalProposal>("GET", `/v1/portal/${token}`),
      sign: (token: string, input: PortalSignInput) =>
        request<{ status: "signed"; signedAt: string; documentSha256: string }>(
          "POST",
          `/v1/portal/${token}/sign`,
          input,
        ),
      decline: (token: string, reason?: string) =>
        request<{ status: "declined" }>("POST", `/v1/portal/${token}/decline`, reason ? { reason } : {}),
      pdf: (token: string) => requestBlob(`/v1/portal/${token}/pdf`),
      /** Sends a one-time signing code by email (Q-08). */
      requestOtp: (token: string, email?: string) =>
        request<{ sentTo: string; expiresAt: string }>(
          "POST",
          `/v1/portal/${token}/otp`,
          email ? { email } : {},
        ),
    },
    analysis: {
      /** A meter file: CSV text, or an .xlsx workbook in base64 (one of the two). */
      meterFile: (
        input: ({ csv: string; xlsx?: never } | { xlsx: string; csv?: never }) & {
          decimalFormat?: "dot" | "comma";
          productionWithoutExport?: "assumeAllExported" | "assumeAllSelfConsumed";
          meterRoles?: MeterRoles;
        },
      ) => request<MeterFileAnalysis>("POST", "/v1/analysis/meter-file", input),
      /** The same file as an Excel workbook, without saving it. */
      exportXlsx: (
        input: ({ csv: string; xlsx?: never } | { xlsx: string; csv?: never }) & {
          name: string;
          decimalFormat?: "dot" | "comma";
          productionWithoutExport?: "assumeAllExported" | "assumeAllSelfConsumed";
          meterRoles?: MeterRoles;
        },
      ) => requestBlob("/v1/analysis/meter-file/export.xlsx", input),
    },
    regulation: {
      pack: <T = unknown>() => request<T>("GET", "/v1/regulation/packs/IL"),
      touDay: (date?: string) => request<TouDay>("GET", `/v1/regulation/tou-day${qs({ date })}`),
      localities: (q?: string) =>
        request<{ items: { name: string; lat: number; lon: number }[] }>(
          "GET",
          `/v1/regulation/localities${qs({ q })}`,
        ),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
