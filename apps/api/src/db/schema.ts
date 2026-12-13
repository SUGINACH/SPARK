import {
  bigserial,
  boolean,
  date,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uuid,
  customType,
  smallint,
} from "drizzle-orm/pg-core";

/** Typed mirror of the SQL migrations (src/db/migrations.ts is the source of truth). */

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const tenants = pgTable("tenants", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  settings: jsonb("settings").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  externalId: text("external_id").notNull(),
  email: text("email").notNull(),
  displayName: text("display_name"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const memberships = pgTable("memberships", {
  tenantId: uuid("tenant_id").notNull(),
  userId: uuid("user_id").notNull(),
  roles: text("roles").array().notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
  disabledAt: ts("disabled_at"),
  disabledBy: uuid("disabled_by"),
});

export const invitations = pgTable("invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  email: text("email").notNull(),
  roles: text("roles").array().notNull(),
  tokenSha256: text("token_sha256").notNull(),
  invitedBy: uuid("invited_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
  expiresAt: ts("expires_at").notNull(),
  acceptedAt: ts("accepted_at"),
  acceptedBy: uuid("accepted_by"),
  revokedAt: ts("revoked_at"),
});

export const customers = pgTable("customers", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  taxId: text("tax_id"),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  locality: text("locality"),
  vatReclaim: boolean("vat_reclaim").notNull(),
  notes: text("notes"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  deletedAt: ts("deleted_at"),
  /** When the customer's personal data was erased on request (H-04). */
  erasedAt: ts("erased_at"),
});

export const contacts = pgTable("contacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  customerId: uuid("customer_id").notNull(),
  name: text("name").notNull(),
  role: text("role"),
  phone: text("phone"),
  email: text("email"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const sites = pgTable("sites", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  customerId: uuid("customer_id").notNull(),
  name: text("name").notNull(),
  address: text("address"),
  locality: text("locality"),
  lat: doublePrecision("lat"),
  lon: doublePrecision("lon"),
  roofAreaM2: doublePrecision("roof_area_m2"),
  pvTiltDeg: doublePrecision("pv_tilt_deg"),
  pvAzimuthDeg: doublePrecision("pv_azimuth_deg"),
  connectionAmps: integer("connection_amps"),
  connectionPhases: smallint("connection_phases"),
  existingKwp: doublePrecision("existing_kwp").notNull(),
  tariffPlan: jsonb("tariff_plan"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  customerId: uuid("customer_id").notNull(),
  siteId: uuid("site_id"),
  title: text("title").notNull(),
  stage: text("stage").notNull(),
  ownerUserId: uuid("owner_user_id"),
  expectedValueIls: doublePrecision("expected_value_ils"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const activities = pgTable("activities", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  projectId: uuid("project_id").notNull(),
  kind: text("kind").notNull(),
  text: text("text").notNull(),
  dueAt: ts("due_at"),
  doneAt: ts("done_at"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const auditLog = pgTable("audit_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  tenantId: uuid("tenant_id").notNull(),
  occurredAt: ts("occurred_at").notNull().defaultNow(),
  actorUserId: uuid("actor_user_id"),
  requestId: text("request_id"),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: uuid("entity_id"),
  changes: jsonb("changes"),
});

export const designs = pgTable("designs", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  projectId: uuid("project_id").notNull(),
  name: text("name").notNull(),
  input: jsonb("input").notNull(),
  summary: jsonb("summary").notNull(),
  result: jsonb("result").notNull(),
  /** The bill of quantities as priced when the design was made (`StoredBom`), or null. */
  bom: jsonb("bom"),
  engineVersion: text("engine_version").notNull(),
  regulationVersion: text("regulation_version").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const proposals = pgTable("proposals", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  projectId: uuid("project_id").notNull(),
  number: text("number").notNull(),
  currentVersionId: uuid("current_version_id"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const proposalVersions = pgTable("proposal_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  proposalId: uuid("proposal_id").notNull(),
  version: integer("version").notNull(),
  designId: uuid("design_id").notNull(),
  templateId: text("template_id").notNull(),
  input: jsonb("input").notNull(),
  snapshot: jsonb("snapshot").notNull(),
  html: text("html").notNull(),
  htmlSha256: text("html_sha256").notNull(),
  status: text("status").notNull(),
  validUntil: date("valid_until", { mode: "string" }).notNull(),
  approvedBy: uuid("approved_by"),
  approvedAt: ts("approved_at"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const proposalLinks = pgTable("proposal_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  proposalId: uuid("proposal_id").notNull(),
  tokenSha256: text("token_sha256").notNull(),
  expiresAt: ts("expires_at").notNull(),
  revokedAt: ts("revoked_at"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const proposalEvents = pgTable("proposal_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  tenantId: uuid("tenant_id").notNull(),
  proposalId: uuid("proposal_id").notNull(),
  versionId: uuid("version_id"),
  kind: text("kind").notNull(),
  occurredAt: ts("occurred_at").notNull().defaultNow(),
  actorUserId: uuid("actor_user_id"),
  ip: text("ip"),
  userAgent: text("user_agent"),
  documentSha256: text("document_sha256"),
  details: jsonb("details"),
});

export const loadProfiles = pgTable("load_profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  projectId: uuid("project_id").notNull(),
  name: text("name").notNull(),
  startHour: integer("start_hour").notNull(),
  hourly: jsonb("hourly").notNull(),
  totalKwh: doublePrecision("total_kwh").notNull(),
  coverage: doublePrecision("coverage").notNull(),
  fromDate: date("from_date", { mode: "string" }).notNull(),
  toDate: date("to_date", { mode: "string" }).notNull(),
  quality: jsonb("quality").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const loadEstimates = pgTable("load_estimates", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  projectId: uuid("project_id").notNull(),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  data: jsonb("data").notNull(),
  origin: text("origin").notNull().default("staff"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/** Binary content: PostgreSQL returns a Buffer, PGlite a Uint8Array. */
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({ dataType: () => "bytea" });

export const intakeLinks = pgTable("intake_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  projectId: uuid("project_id").notNull(),
  tokenSha256: text("token_sha256").notNull(),
  draft: jsonb("draft").notNull().default({}),
  submission: jsonb("submission"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
  expiresAt: ts("expires_at").notNull(),
  revokedAt: ts("revoked_at"),
  submittedAt: ts("submitted_at"),
  consentAt: ts("consent_at"),
  consentIp: text("consent_ip"),
});

export const files = pgTable("files", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  projectId: uuid("project_id").notNull(),
  name: text("name").notNull(),
  contentType: text("content_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  sha256: text("sha256").notNull(),
  data: bytea("data").notNull(),
  origin: text("origin").notNull().default("staff"),
  intakeLinkId: uuid("intake_link_id"),
  /** B-06: a preview of an image (at most 64 KB), made by the uploading browser. */
  thumbnail: bytea("thumbnail"),
  thumbnailType: text("thumbnail_type"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const signatureOtps = pgTable("signature_otps", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  versionId: uuid("version_id").notNull(),
  email: text("email").notNull(),
  codeSha256: text("code_sha256").notNull(),
  attempts: integer("attempts").notNull().default(0),
  createdAt: ts("created_at").notNull().defaultNow(),
  expiresAt: ts("expires_at").notNull(),
  verifiedAt: ts("verified_at"),
});

export const catalogItems = pgTable("catalog_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  category: text("category").notNull(),
  manufacturer: text("manufacturer").notNull(),
  model: text("model").notNull(),
  sku: text("sku"),
  unit: text("unit").notNull().default("unit"),
  capexGroup: text("capex_group").notNull(),
  specs: jsonb("specs").notNull(),
  rules: jsonb("rules").notNull(),
  active: boolean("active").notNull().default(true),
  /** CAT-06: the item's picture in the company's library. */
  imageId: uuid("image_id"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/** CAT-06: the company's picture library: products and its own photos, for the catalog and proposals. */
export const companyImages = pgTable("company_images", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  name: text("name").notNull(),
  contentType: text("content_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  sha256: text("sha256").notNull(),
  data: bytea("data").notNull(),
  thumbnail: bytea("thumbnail"),
  thumbnailType: text("thumbnail_type"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const priceLists = pgTable("price_lists", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  name: text("name").notNull(),
  validFrom: date("valid_from", { mode: "string" }).notNull(),
  currency: text("currency").notNull().default("ILS"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const prices = pgTable("prices", {
  tenantId: uuid("tenant_id").notNull(),
  priceListId: uuid("price_list_id").notNull(),
  itemId: uuid("item_id").notNull(),
  saleIls: doublePrecision("sale_ils").notNull(),
  costIls: doublePrecision("cost_ils"),
  supplier: text("supplier"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/** Background jobs (B-07). `input` is what the user asked for; `result` and `error` what came of it. */
export const jobs = pgTable("jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  projectId: uuid("project_id"),
  kind: text("kind").notNull(),
  status: text("status").notNull().default("queued"),
  progress: real("progress").notNull().default(0),
  input: jsonb("input").notNull(),
  result: jsonb("result"),
  error: jsonb("error"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
  startedAt: ts("started_at"),
  finishedAt: ts("finished_at"),
  payload: jsonb("payload"),
  worker: text("worker"),
  heartbeatAt: ts("heartbeat_at"),
  attempts: integer("attempts").notNull().default(0),
});

/** A company's own proposal template (Q-03): `template` is a `Template` of @spark/templates. */
export const proposalTemplates = pgTable("proposal_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  name: text("name").notNull(),
  template: jsonb("template").notNull(),
  archivedAt: ts("archived_at"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const emailOutbox = pgTable("email_outbox", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull(),
  kind: text("kind").notNull(),
  toAddress: text("to_address").notNull(),
  replyTo: text("reply_to"),
  subject: text("subject").notNull(),
  html: text("html").notNull(),
  textBody: text("text_body").notNull(),
  status: text("status").notNull(),
  attempts: integer("attempts").notNull(),
  lastError: text("last_error"),
  nextAttemptAt: ts("next_attempt_at").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
  sentAt: ts("sent_at"),
});

/**
 * The sizing wizard (W-01): one saved set of answers per project, and the last job it started. The answers are
 * the wizard's versioned schema; the API recomputes the assumptions and confidence from them.
 */
export const sizingWizards = pgTable(
  "sizing_wizards",
  {
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    answers: jsonb("answers").notNull(),
    lastJobId: uuid("last_job_id"),
    createdBy: uuid("created_by"),
    updatedBy: uuid("updated_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.projectId] })],
);

export const schema = {
  tenants,
  users,
  memberships,
  invitations,
  catalogItems,
  priceLists,
  prices,
  customers,
  contacts,
  sites,
  projects,
  activities,
  auditLog,
  designs,
  proposals,
  proposalVersions,
  proposalLinks,
  proposalEvents,
  loadProfiles,
  signatureOtps,
  loadEstimates,
  intakeLinks,
  files,
  jobs,
  proposalTemplates,
  emailOutbox,
  sizingWizards,
};

/** A company's link to its Google Sheet (migration 0022). The device token is sealed; never sent out. */
export const sheetConnections = pgTable("sheet_connections", {
  tenantId: uuid("tenant_id").primaryKey(),
  url: text("url").notNull(),
  username: text("username").notNull(),
  deviceTokenSealed: text("device_token_sealed").notNull(),
  defaultCustomerKind: text("default_customer_kind").notNull(),
  defaultVatReclaim: boolean("default_vat_reclaim").notNull(),
  lastPullAt: text("last_pull_at"),
  lastSync: jsonb("last_sync"),
  syncStartedAt: ts("sync_started_at"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/** Per synced row: the sheet's version and a hash of the fields both sides last agreed on. */
export const sheetSyncState = pgTable(
  "sheet_sync_state",
  {
    tenantId: uuid("tenant_id").notNull(),
    tbl: text("tbl").notNull(),
    id: text("id").notNull(),
    sheetVersion: integer("sheet_version").notNull(),
    hash: text("hash").notNull(),
    /** Fields only the sheet keeps (a project's notes, its yearly consumption), to note a change once. */
    extraHash: text("extra_hash"),
    syncedAt: ts("synced_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.tbl, t.id] })],
);
