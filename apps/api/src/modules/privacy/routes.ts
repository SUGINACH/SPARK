import { asc, eq, inArray, lt, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import type { FastifyInstance } from "fastify";
import { strToU8, zipSync } from "fflate";
import { z } from "zod";
import { audit } from "../../audit/audit";
import { withTenant, type Database, type Tx } from "../../db/database";
import { TENANT_TABLES } from "../../db/migrations";
import {
  activities,
  companyImages,
  contacts,
  customers,
  files,
  files as filesTable,
  intakeLinks,
  loadEstimates,
  loadProfiles,
  projects,
  proposalEvents,
  proposals,
  proposalVersions,
  sites,
} from "../../db/schema";
import { attachment } from "../../export/xlsx";
import { HttpError, notFound } from "../../http/errors";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { loadCompanySettings } from "../settings/routes";

/**
 * Privacy (H-04): what the company holds about one customer, erasing it on request, the retention policy for
 * meter data, and everything the company holds in one file (PLT-04). docs/privacy/data-map.md lists the data.
 */

async function loadAnyCustomer(t: Tx, id: string) {
  // a customer that was deleted (hidden from lists) still holds personal data
  const [c] = await t.select().from(customers).where(eq(customers.id, id));
  if (!c) throw notFound("customer");
  return c;
}

/** Everything the system holds about a customer, as the customer could receive it (an access request). */
export async function personalData(t: Tx, id: string) {
  const c = await loadAnyCustomer(t, id);
  const projectRows = await t
    .select({ id: projects.id, title: projects.title, stage: projects.stage, createdAt: projects.createdAt })
    .from(projects)
    .where(eq(projects.customerId, id))
    .orderBy(asc(projects.createdAt));
  const projectIds = projectRows.map((p) => p.id);
  const inProjects = (col: PgColumn) => (projectIds.length ? inArray(col, projectIds) : sql`false`);
  const proposalRows = await t
    .select({ id: proposals.id, number: proposals.number, projectId: proposals.projectId })
    .from(proposals)
    .where(inProjects(proposals.projectId));
  const proposalIds = proposalRows.map((p) => p.id);
  const inProposals = (col: PgColumn) => (proposalIds.length ? inArray(col, proposalIds) : sql`false`);
  const versions = await t
    .select({
      proposalId: proposalVersions.proposalId,
      version: proposalVersions.version,
      status: proposalVersions.status,
      validUntil: proposalVersions.validUntil,
      createdAt: proposalVersions.createdAt,
      document: proposalVersions.html,
    })
    .from(proposalVersions)
    .where(inProposals(proposalVersions.proposalId))
    .orderBy(asc(proposalVersions.version));
  return {
    exportedAt: new Date().toISOString(),
    customer: {
      id: c.id,
      kind: c.kind,
      name: c.name,
      taxId: c.taxId,
      phone: c.phone,
      email: c.email,
      address: c.address,
      locality: c.locality,
      notes: c.notes,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      erasedAt: c.erasedAt,
    },
    contacts: await t
      .select({ name: contacts.name, role: contacts.role, phone: contacts.phone, email: contacts.email })
      .from(contacts)
      .where(eq(contacts.customerId, id)),
    sites: await t
      .select({
        name: sites.name,
        address: sites.address,
        locality: sites.locality,
        lat: sites.lat,
        lon: sites.lon,
        roofAreaM2: sites.roofAreaM2,
        connectionAmps: sites.connectionAmps,
      })
      .from(sites)
      .where(eq(sites.customerId, id)),
    projects: projectRows,
    activities: await t
      .select({
        projectId: activities.projectId,
        kind: activities.kind,
        text: activities.text,
        createdAt: activities.createdAt,
      })
      .from(activities)
      .where(inProjects(activities.projectId)),
    meterData: await t
      .select({
        name: loadProfiles.name,
        from: loadProfiles.fromDate,
        to: loadProfiles.toDate,
        totalKwh: loadProfiles.totalKwh,
        startHour: loadProfiles.startHour,
        hourlyKwh: loadProfiles.hourly,
        uploadedAt: loadProfiles.createdAt,
      })
      .from(loadProfiles)
      .where(inProjects(loadProfiles.projectId)),
    dataForms: await t
      .select({
        createdAt: intakeLinks.createdAt,
        expiresAt: intakeLinks.expiresAt,
        submittedAt: intakeLinks.submittedAt,
        consentAt: intakeLinks.consentAt,
        consentIp: intakeLinks.consentIp,
        draft: intakeLinks.draft,
        submission: intakeLinks.submission,
      })
      .from(intakeLinks)
      .where(inProjects(intakeLinks.projectId)),
    // the files themselves are downloaded one by one from the project, or with the company export
    files: await t
      .select({
        name: files.name,
        contentType: files.contentType,
        sizeBytes: files.sizeBytes,
        sha256: files.sha256,
        origin: files.origin,
        createdAt: files.createdAt,
      })
      .from(files)
      .where(inProjects(files.projectId)),
    consumptionEstimates: await t
      .select({
        name: loadEstimates.name,
        kind: loadEstimates.kind,
        origin: loadEstimates.origin,
        data: loadEstimates.data,
        createdAt: loadEstimates.createdAt,
      })
      .from(loadEstimates)
      .where(inProjects(loadEstimates.projectId)),
    proposals: proposalRows.map((p) => ({
      number: p.number,
      versions: versions.filter((v) => v.proposalId === p.id).map(({ proposalId: _drop, ...v }) => v),
    })),
    proposalEvents: await t
      .select({
        kind: proposalEvents.kind,
        occurredAt: proposalEvents.occurredAt,
        ip: proposalEvents.ip,
        userAgent: proposalEvents.userAgent,
      })
      .from(proposalEvents)
      .where(inProposals(proposalEvents.proposalId)),
  };
}

const EraseBody = z.object({ confirm: z.literal(true) });
const EraseResult = z.object({
  loadProfiles: z.number(),
  activities: z.number(),
  contacts: z.number(),
  links: z.number(),
  files: z.number(),
  versionsRemoved: z.number(),
  proposalsRemoved: z.number(),
  signedKept: z.number(),
});

/** Meter data older than the company's limit, removed for the tenant of the transaction. */
export async function sweepRetention(t: Tx, months: number | null): Promise<number> {
  if (months === null) return 0;
  const removed = await t
    .delete(loadProfiles)
    .where(lt(loadProfiles.createdAt, sql`now() - make_interval(months => ${months})`))
    .returning({ id: loadProfiles.id });
  return removed.length;
}

/** Rows of a raw query, from node-postgres or PGlite. */
function rowsOf<T>(result: unknown): T[] {
  return (result as { rows?: T[] }).rows ?? (result as T[]);
}

/** The retention sweep over every company with a limit (run daily by the server, not by requests). */
export async function sweepAllTenants(database: Database): Promise<{ tenants: number; removed: number }> {
  // no tenant is set: the definer function lists the companies, and nothing else is read here
  const ids = await database.db.transaction(async (t) => {
    if (database.assumeRole) await t.execute(sql`set local role app_user`);
    return rowsOf<{ id: string }>(await t.execute(sql`select app_retention_tenants() as id`));
  });
  let removed = 0;
  for (const { id } of ids) {
    removed += await withTenant(database, id, async (t) => {
      const settings = await loadCompanySettings(t, id);
      const n = await sweepRetention(t, settings.privacy.loadProfileMonths);
      if (n > 0) {
        await t.execute(
          sql`insert into audit_log (tenant_id, action, entity, changes) values (${id}, 'retention', 'load_profile', ${JSON.stringify({ removed: n })}::jsonb)`,
        );
      }
      return n;
    });
  }
  return { tenants: ids.length, removed };
}

export function registerPrivacyRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "GET",
      url: "/v1/customers/:id/personal-data",
      summary: "Everything held about a customer, as a JSON file (a data subject's access request)",
      tag: "Privacy",
      permission: "privacy:manage",
      params: IdParams,
    },
    async ({ params, principal, req, reply, tx }) =>
      tx(async (t) => {
        const data = await personalData(t, params.id);
        await audit(t, principal, req.id, "export", "customer", params.id, { personalData: true });
        reply
          .type("application/json; charset=utf-8")
          .header("content-disposition", attachment(`personal-data-${params.id}.json`));
        return JSON.stringify(data, null, 2);
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/customers/:id/erase",
      summary:
        "Erase a customer's personal data on request: meter data, contacts, notes, portal links and unsigned proposals go; signed proposals stay as records",
      tag: "Privacy",
      permission: "privacy:manage",
      params: IdParams,
      body: EraseBody,
      response: EraseResult,
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        const c = await loadAnyCustomer(t, params.id);
        if (c.erasedAt)
          throw new HttpError(409, "ALREADY_ERASED", "This customer's data was already erased.");
        const [row] = rowsOf<{ r: unknown }>(
          await t.execute(sql`select app_erase_customer(${params.id}::uuid) as r`),
        );
        const r = typeof row?.r === "string" ? JSON.parse(row.r) : row?.r;
        const result = EraseResult.parse(r);
        // the audit keeps the counts, never the erased values
        await audit(t, principal, req.id, "erase", "customer", params.id, result);
        return result;
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/privacy/retention",
      summary: "Apply the company's retention policy now: remove meter data older than its limit",
      tag: "Privacy",
      permission: "privacy:manage",
    },
    async ({ principal, req, tx }) =>
      tx(async (t) => {
        const settings = await loadCompanySettings(t, principal.tenantId);
        const removed = await sweepRetention(t, settings.privacy.loadProfileMonths);
        await audit(t, principal, req.id, "retention", "load_profile", null, { removed });
        return { months: settings.privacy.loadProfileMonths, removed };
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/company/export",
      summary: "Everything the company holds, one JSON file per table in a zip (end of contract, PLT-04)",
      tag: "Privacy",
      permission: "company:export",
    },
    async ({ principal, req, reply, tx }) =>
      tx(async (t) => {
        const zipFiles: Record<string, Uint8Array> = {};
        const all = async (query: ReturnType<typeof sql>) => rowsOf<unknown>(await t.execute(query));
        // row-level security keeps every query to this company
        for (const table of TENANT_TABLES) {
          // file and picture contents go into the archive as files, not as numbers inside JSON
          const query =
            table === "files"
              ? "select id, project_id, name, content_type, size_bytes, sha256, origin, intake_link_id, created_by, created_at from files"
              : table === "company_images"
                ? "select id, name, content_type, size_bytes, sha256, created_by, created_at from company_images"
                : table === "sheet_connections"
                  ? // the sealed device token stays out of the export
                    "select url, username, default_customer_kind, default_vat_reclaim, last_pull_at, last_sync, created_at, updated_at from sheet_connections"
                  : `select * from ${table}`;
          zipFiles[`${table}.json`] = strToU8(JSON.stringify(await all(sql.raw(query)), null, 1));
        }
        for (const f of await t
          .select({ id: filesTable.id, name: filesTable.name, data: filesTable.data })
          .from(filesTable)) {
          zipFiles[`files/${f.id}-${f.name.replace(/[\\/:*?"<>|]/g, "_")}`] = new Uint8Array(f.data);
        }
        for (const i of await t
          .select({ id: companyImages.id, name: companyImages.name, data: companyImages.data })
          .from(companyImages)) {
          zipFiles[`images/${i.id}-${i.name.replace(/[\\/:*?"<>|]/g, "_")}`] = new Uint8Array(i.data);
        }
        zipFiles["company.json"] = strToU8(
          JSON.stringify(await all(sql`select id, name, settings from tenants`), null, 1),
        );
        zipFiles["team.json"] = strToU8(
          JSON.stringify(
            await all(
              sql`select u.display_name as name, u.email, m.roles, m.disabled_at from memberships m join users u on u.id = m.user_id`,
            ),
            null,
            1,
          ),
        );
        await audit(t, principal, req.id, "export", "company", null, {
          tables: Object.keys(zipFiles).length,
        });
        reply.type("application/zip").header("content-disposition", attachment("company-export.zip"));
        return Buffer.from(zipSync(zipFiles, { level: 6 }));
      }),
  );
}
