import { DesignInput, type CompanySettings, type DesignInputParsed, type DesignSummary } from "@spark/domain";
import { desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { audit } from "../../audit/audit";
import type { Tx } from "../../db/database";
import { customers, designs, loadProfiles, projects, proposalVersions, sites } from "../../db/schema";
import { HttpError, notFound } from "../../http/errors";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { todayInIsrael } from "../../util/today";
import { loadCompanySettings } from "../settings/routes";
import { evaluateProjectDesign, type DesignContext } from "./evaluate";

type DesignRow = typeof designs.$inferSelect;

function designListDto(r: DesignRow) {
  return {
    id: r.id,
    projectId: r.projectId,
    name: r.name,
    summary: r.summary as DesignSummary,
    engineVersion: r.engineVersion,
    regulationVersion: r.regulationVersion,
    createdAt: r.createdAt.toISOString(),
  };
}

export async function loadDesign(tx: Tx, id: string): Promise<DesignRow> {
  const [row] = await tx.select().from(designs).where(eq(designs.id, id));
  if (!row) throw notFound("Design");
  return row;
}

export async function loadProjectContext(tx: Tx, projectId: string) {
  const [p] = await tx.select().from(projects).where(eq(projects.id, projectId));
  if (!p) throw notFound("Project");
  const [c] = await tx.select().from(customers).where(eq(customers.id, p.customerId));
  if (!c) throw notFound("Customer");
  const [s] = p.siteId ? await tx.select().from(sites).where(eq(sites.id, p.siteId)) : [];
  return { project: p, customer: c, site: s ?? null };
}

type CustomerRow = typeof customers.$inferSelect;
type SiteRow = typeof sites.$inferSelect;

/** The evaluation context of a project's customer and site. */
export function designContext(
  customer: CustomerRow,
  site: SiteRow | null,
  settings: CompanySettings,
  today: string,
): DesignContext {
  return {
    customer: {
      kind: customer.kind as "individual" | "business" | "nonProfit",
      vatReclaim: customer.vatReclaim,
      locality: customer.locality,
      address: customer.address,
    },
    site: site
      ? {
          lat: site.lat,
          lon: site.lon,
          locality: site.locality,
          address: site.address,
          existingKwp: site.existingKwp,
          tariffPlan: site.tariffPlan,
        }
      : null,
    settings,
    today,
  };
}

/** The saved meter file a design's load refers to (it must belong to the same project). */
export async function meterFor(
  tx: Tx,
  input: DesignInputParsed,
  projectId: string,
): Promise<DesignContext["meter"] | undefined> {
  if (input.load.kind !== "meter") return undefined;
  const [p] = await tx.select().from(loadProfiles).where(eq(loadProfiles.id, input.load.profileId));
  if (!p || p.projectId !== projectId) {
    throw new HttpError(400, "INVALID_LOAD_PROFILE", "The meter file does not belong to this project.");
  }
  return { name: p.name, startHour: p.startHour, hourly: p.hourly as (number | null)[] };
}

/** Designs of a project (F-08, F-10): each is evaluated by the server engine when it is created. */
export function registerDesignRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "POST",
      url: "/v1/projects/:id/designs",
      summary: "Create and evaluate a design (typical profile for the property type; an estimate)",
      tag: "Designs",
      permission: "projects:write",
      params: IdParams,
      body: DesignInput,
      successStatus: 201,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        const { project, customer, site } = await loadProjectContext(t, params.id);
        const settings: CompanySettings = await loadCompanySettings(t, principal.tenantId);
        const meter = await meterFor(t, body, project.id);
        const evaluated = evaluateProjectDesign(body, {
          ...designContext(customer, site, settings, todayInIsrael()),
          ...(meter ? { meter } : {}),
        });
        const [row] = await t
          .insert(designs)
          .values({
            tenantId: principal.tenantId,
            projectId: project.id,
            name: body.name,
            input: body,
            summary: evaluated.summary,
            result: evaluated.result,
            engineVersion: evaluated.result.engineVersion,
            regulationVersion: evaluated.result.regulationPack.version,
            createdBy: principal.userId,
          })
          .returning();
        await audit(t, principal, req.id, "create", "design", row!.id, {
          projectId: { from: null, to: project.id },
          name: { from: null, to: body.name },
          kwp: { from: null, to: body.system.kwp },
          batteryKwh: { from: null, to: body.system.batteryKwh },
        });
        return designListDto(row!);
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/projects/:id/designs",
      summary: "Designs of a project, newest first (summaries only)",
      tag: "Designs",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, tx }) =>
      tx(async (t) => {
        await loadProjectContext(t, params.id);
        const rows = await t
          .select()
          .from(designs)
          .where(eq(designs.projectId, params.id))
          .orderBy(desc(designs.createdAt));
        return { items: rows.map(designListDto) };
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/designs/:id",
      summary: "A design with its input, the engine's full result and the assumptions made",
      tag: "Designs",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, tx }) =>
      tx(async (t) => {
        const d = await loadDesign(t, params.id);
        const { project, customer } = await loadProjectContext(t, d.projectId);
        return {
          ...designListDto(d),
          input: d.input,
          result: d.result,
          projectTitle: project.title,
          customerName: customer.name,
          customerKind: customer.kind,
          vatReclaim: customer.vatReclaim,
        };
      }),
  );

  route(
    {
      method: "DELETE",
      url: "/v1/designs/:id",
      summary: "Delete a design",
      tag: "Designs",
      permission: "projects:write",
      params: IdParams,
      successStatus: 204,
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        const d = await loadDesign(t, params.id);
        const [used] = await t
          .select({ id: proposalVersions.id })
          .from(proposalVersions)
          .where(eq(proposalVersions.designId, d.id))
          .limit(1);
        if (used)
          throw new HttpError(409, "DESIGN_IN_USE", "A proposal was made from this design, so it is kept.");
        await t.delete(designs).where(eq(designs.id, d.id));
        await audit(t, principal, req.id, "delete", "design", d.id, { name: { from: d.name, to: null } });
        return undefined;
      }),
  );
}
