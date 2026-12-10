import {
  ActivityInput,
  ListQuery,
  ProjectInput,
  ProjectPatch,
  ProjectStage,
  STAGE_TRANSITIONS,
} from "@spark/domain";
import { and, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit, diff } from "../../audit/audit";
import type { Tx } from "../../db/database";
import { activities, customers, projects, sites } from "../../db/schema";
import { HttpError, notFound } from "../../http/errors";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { loadCustomer } from "../customers/routes";
import { isActiveMember } from "../team/routes";

type ProjectRow = typeof projects.$inferSelect;
type ActivityRow = typeof activities.$inferSelect;

function projectDto(r: ProjectRow) {
  return {
    id: r.id,
    customerId: r.customerId,
    siteId: r.siteId,
    title: r.title,
    stage: r.stage,
    ownerUserId: r.ownerUserId,
    expectedValueIls: r.expectedValueIls,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function activityDto(r: ActivityRow) {
  return {
    id: r.id,
    projectId: r.projectId,
    kind: r.kind,
    text: r.text,
    dueAt: r.dueAt?.toISOString() ?? null,
    doneAt: r.doneAt?.toISOString() ?? null,
    createdBy: r.createdBy,
    createdAt: r.createdAt.toISOString(),
  };
}

async function loadProject(tx: Tx, id: string): Promise<ProjectRow> {
  const [row] = await tx.select().from(projects).where(eq(projects.id, id));
  if (!row) throw notFound("Project");
  return row;
}

async function checkSite(tx: Tx, siteId: string | null | undefined, customerId: string): Promise<void> {
  if (!siteId) return;
  const [s] = await tx
    .select()
    .from(sites)
    .where(and(eq(sites.id, siteId), eq(sites.customerId, customerId)));
  if (!s) throw new HttpError(400, "INVALID_SITE", "The site does not belong to this customer.");
}

/** A project's owner must be an active member of the company. */
async function checkOwner(t: Tx, ownerUserId: string | null | undefined): Promise<void> {
  if (!ownerUserId) return;
  if (!(await isActiveMember(t, ownerUserId))) {
    throw new HttpError(400, "NOT_ACTIVE_MEMBER", "The project owner must be an active member.");
  }
}

const ProjectListQuery = ListQuery.extend({
  stage: ProjectStage.optional(),
  customerId: z.uuid().optional(),
});
const StageChange = z.object({ stage: ProjectStage, note: z.string().trim().max(2000).optional() });

export function registerProjectRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "GET",
      url: "/v1/projects",
      summary: "List projects (pipeline)",
      tag: "Projects",
      permission: "projects:read",
      query: ProjectListQuery,
    },
    async ({ query, tx }) =>
      tx(async (t) => {
        const conds = [];
        if (query.stage) conds.push(eq(projects.stage, query.stage));
        if (query.customerId) conds.push(eq(projects.customerId, query.customerId));
        const rows = await t
          .select({ project: projects, customerName: customers.name })
          .from(projects)
          .innerJoin(customers, eq(customers.id, projects.customerId))
          .where(conds.length ? and(...conds) : undefined)
          .orderBy(desc(projects.updatedAt))
          .limit(query.limit)
          .offset(query.offset);
        return {
          items: rows.map((r) => ({ ...projectDto(r.project), customerName: r.customerName })),
          limit: query.limit,
          offset: query.offset,
        };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/projects",
      summary: "Create a project",
      tag: "Projects",
      permission: "projects:write",
      body: ProjectInput,
      successStatus: 201,
    },
    async ({ body, principal, req, tx }) =>
      tx(async (t) => {
        await loadCustomer(t, body.customerId);
        await checkSite(t, body.siteId, body.customerId);
        // the person who opens a project is responsible for it until someone else is named (CRM-03)
        const ownerUserId = body.ownerUserId ?? principal.userId;
        await checkOwner(t, ownerUserId);
        const [row] = await t
          .insert(projects)
          .values({ ...body, ownerUserId, tenantId: principal.tenantId, stage: "lead" })
          .returning();
        await audit(t, principal, req.id, "create", "project", row!.id, diff(null, projectDto(row!)));
        return projectDto(row!);
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/projects/:id",
      summary: "Get a project with its activities",
      tag: "Projects",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, tx }) =>
      tx(async (t) => {
        const p = await loadProject(t, params.id);
        const acts = await t
          .select()
          .from(activities)
          .where(eq(activities.projectId, p.id))
          .orderBy(desc(activities.createdAt));
        const [c] = await t
          .select({ name: customers.name })
          .from(customers)
          .where(eq(customers.id, p.customerId));
        return {
          ...projectDto(p),
          customerName: c?.name ?? null,
          activities: acts.map(activityDto),
          nextStages: STAGE_TRANSITIONS[p.stage as ProjectStage],
        };
      }),
  );

  route(
    {
      method: "PATCH",
      url: "/v1/projects/:id",
      summary: "Update a project",
      tag: "Projects",
      permission: "projects:write",
      params: IdParams,
      body: ProjectPatch,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        const before = await loadProject(t, params.id);
        await checkSite(t, body.siteId, before.customerId);
        await checkOwner(t, body.ownerUserId);
        const [after] = await t.update(projects).set(body).where(eq(projects.id, params.id)).returning();
        await audit(
          t,
          principal,
          req.id,
          "update",
          "project",
          params.id,
          diff(projectDto(before), projectDto(after!)),
        );
        return projectDto(after!);
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/projects/:id/stage",
      summary: "Move a project to another stage",
      tag: "Projects",
      permission: "projects:write",
      params: IdParams,
      body: StageChange,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        const p = await loadProject(t, params.id);
        const from = p.stage as ProjectStage;
        if (!STAGE_TRANSITIONS[from].includes(body.stage)) {
          throw new HttpError(
            409,
            "INVALID_STAGE_TRANSITION",
            `A project cannot move from '${from}' to '${body.stage}'.`,
            {
              allowed: STAGE_TRANSITIONS[from],
            },
          );
        }
        const [after] = await t
          .update(projects)
          .set({ stage: body.stage })
          .where(eq(projects.id, p.id))
          .returning();
        await t.insert(activities).values({
          tenantId: principal.tenantId,
          projectId: p.id,
          kind: "stageChange",
          text: body.note ? `${from} → ${body.stage}: ${body.note}` : `${from} → ${body.stage}`,
          createdBy: principal.userId,
        });
        await audit(t, principal, req.id, "stage", "project", p.id, { stage: { from, to: body.stage } });
        return projectDto(after!);
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/projects/:id/activities",
      summary: "Add a note, call, meeting or task",
      tag: "Projects",
      permission: "projects:write",
      params: IdParams,
      body: ActivityInput,
      successStatus: 201,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        await loadProject(t, params.id);
        const [row] = await t
          .insert(activities)
          .values({
            tenantId: principal.tenantId,
            projectId: params.id,
            kind: body.kind,
            text: body.text,
            dueAt: body.dueAt ? new Date(body.dueAt) : null,
            createdBy: principal.userId,
          })
          .returning();
        await audit(t, principal, req.id, "create", "activity", row!.id, {
          projectId: params.id,
          kind: body.kind,
        });
        return activityDto(row!);
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/activities/:id/done",
      summary: "Mark a task as done",
      tag: "Projects",
      permission: "projects:write",
      params: IdParams,
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        const [row] = await t
          .update(activities)
          .set({ doneAt: new Date() })
          .where(eq(activities.id, params.id))
          .returning();
        if (!row) throw notFound("Activity");
        await audit(t, principal, req.id, "done", "activity", row.id, null);
        return activityDto(row);
      }),
  );
}
