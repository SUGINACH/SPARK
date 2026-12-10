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
};

export function hasPermission(roles: readonly Role[], permission: Permission): boolean {
  return roles.some((r) => ROLE_PERMISSIONS[permission].includes(r));
}

const optionalText = (max: number) => z.string().trim().max(max).optional().nullable();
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
