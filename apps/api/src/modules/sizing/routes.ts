import { SizingInput, type SizingResult } from "@spark/domain";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { audit } from "../../audit/audit";
import { jobs } from "../../db/schema";
import { HttpError, notFound } from "../../http/errors";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import type { JobRunner } from "../../jobs/runner";
import { todayInIsrael } from "../../util/today";
import { designContext, loadProjectContext, meterFor } from "../designs/routes";
import { loadCompanySettings } from "../settings/routes";

type JobRow = typeof jobs.$inferSelect;

/** A job still open after this long, and not in this process's queue, stopped with its process. */
const STALE_MS = 10 * 60_000;
/** Open jobs a company may have at once: a sizing run takes a CPU for seconds. */
const OPEN_JOBS_PER_COMPANY = 2;

function isStale(r: JobRow, runner: JobRunner): boolean {
  return (
    (r.status === "queued" || r.status === "running") &&
    !runner.has(r.id) &&
    Date.now() - r.createdAt.getTime() > STALE_MS
  );
}

export function jobDto(r: JobRow, runner: JobRunner) {
  const stale = isStale(r, runner);
  return {
    id: r.id,
    kind: r.kind as "sizing",
    projectId: r.projectId,
    status: (stale ? "failed" : r.status) as "queued" | "running" | "done" | "failed",
    progress: r.progress,
    input: r.input,
    result: (r.result as SizingResult | null) ?? null,
    error: stale
      ? { code: "INTERRUPTED", message: "The job stopped before it finished." }
      : ((r.error as { code: string; message: string } | null) ?? null),
    createdAt: r.createdAt.toISOString(),
    startedAt: r.startedAt?.toISOString() ?? null,
    finishedAt: r.finishedAt?.toISOString() ?? null,
  };
}

/** Sizing (F-09): a background job finds the best PV × storage size for a project; jobs are read by id. */
export function registerSizingRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "POST",
      url: "/v1/projects/:id/sizing",
      summary:
        "Start a sizing run: every PV × storage size in the ranges, best by the objective (background job)",
      tag: "Sizing",
      permission: "analysis:run",
      params: IdParams,
      body: SizingInput,
      successStatus: 202,
    },
    async ({ params, body, principal, req, tx }) => {
      const { row, message } = await tx(async (t) => {
        const { project, customer, site } = await loadProjectContext(t, params.id);
        const [open] = await t
          .select({ n: sql<number>`count(*)::int` })
          .from(jobs)
          .where(
            and(
              inArray(jobs.status, ["queued", "running"]),
              gt(jobs.createdAt, new Date(Date.now() - STALE_MS)),
            ),
          );
        if ((open?.n ?? 0) >= OPEN_JOBS_PER_COMPANY) {
          throw new HttpError(429, "TOO_MANY_JOBS", "Wait for a running calculation to finish.");
        }
        const settings = await loadCompanySettings(t, principal.tenantId);
        const meter = await meterFor(t, body, project.id);
        const context = {
          ...designContext(customer, site, settings, todayInIsrael()),
          ...(meter ? { meter } : {}),
        };
        const [row] = await t
          .insert(jobs)
          .values({
            tenantId: principal.tenantId,
            projectId: project.id,
            kind: "sizing",
            input: body,
            createdBy: principal.userId,
          })
          .returning();
        await audit(t, principal, req.id, "create", "job", row!.id, {
          kind: { from: null, to: "sizing" },
          projectId: { from: null, to: project.id },
        });
        return { row: row!, message: { kind: "sizing" as const, input: body, context } };
      });
      // queued once the row is committed, so the worker's updates find it
      deps.jobs.submit({ id: row.id, tenantId: principal.tenantId, message });
      return jobDto(row, deps.jobs);
    },
  );

  route(
    {
      method: "GET",
      url: "/v1/projects/:id/sizing",
      summary: "Recent sizing runs of a project, newest first (the best size only)",
      tag: "Sizing",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, tx }) =>
      tx(async (t) => {
        await loadProjectContext(t, params.id);
        const rows = await t
          .select()
          .from(jobs)
          .where(and(eq(jobs.projectId, params.id), eq(jobs.kind, "sizing")))
          .orderBy(desc(jobs.createdAt))
          .limit(10);
        return {
          items: rows.map((r) => {
            const d = jobDto(r, deps.jobs);
            return { ...d, input: undefined, result: undefined, best: d.result?.best ?? null };
          }),
        };
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/jobs/:id",
      summary: "A background job: status, progress, and its result or error",
      tag: "Sizing",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, tx }) =>
      tx(async (t) => {
        const [r] = await t.select().from(jobs).where(eq(jobs.id, params.id));
        if (!r) throw notFound("Job");
        return jobDto(r, deps.jobs);
      }),
  );
}
