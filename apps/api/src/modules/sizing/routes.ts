import { SizingInput, type SizingResult } from "@spark/domain";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { audit } from "../../audit/audit";
import { jobs } from "../../db/schema";
import { HttpError, notFound } from "../../http/errors";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { HEARTBEAT_STALE_MS, QUEUED_STALE_MS } from "../../jobs/runner";
import { todayInIsrael } from "../../util/today";
import { designContext, loadProjectContext, loadContextFor } from "../designs/routes";
import { loadCompanySettings } from "../settings/routes";

type JobRow = typeof jobs.$inferSelect;

/** Open jobs older than this no longer count towards a company's limit. */
const STALE_MS = QUEUED_STALE_MS;
/** Open jobs a company may have at once: a sizing run takes a CPU for seconds. */
const OPEN_JOBS_PER_COMPANY = 2;

/**
 * A job whose process stopped: running without a heartbeat for two minutes, or queued for ten minutes with
 * no runner to take it.
 */
function isStale(r: JobRow): boolean {
  const now = Date.now();
  if (r.status === "running")
    return now - (r.heartbeatAt ?? r.startedAt ?? r.createdAt).getTime() > HEARTBEAT_STALE_MS;
  if (r.status === "queued") return now - r.createdAt.getTime() > QUEUED_STALE_MS;
  return false;
}

export function jobDto(r: JobRow) {
  const stale = isStale(r);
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
      const row = await tx(async (t) => {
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
        const loadCtx = await loadContextFor(t, body, project.id);
        const context = {
          ...designContext(customer, site, settings, todayInIsrael()),
          ...loadCtx,
        };
        const [row] = await t
          .insert(jobs)
          .values({
            tenantId: principal.tenantId,
            projectId: project.id,
            kind: "sizing",
            input: body,
            // what a runner needs to run it, in any process: removed when the job ends
            payload: { kind: "sizing", input: body, context },
            createdBy: principal.userId,
          })
          .returning();
        await audit(t, principal, req.id, "create", "job", row!.id, {
          kind: { from: null, to: "sizing" },
          projectId: { from: null, to: project.id },
        });
        return row!;
      });
      // the row is committed: a runner in this process (or a worker process) takes it
      deps.jobs.notify();
      return jobDto(row);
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
            const d = jobDto(r);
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
        return jobDto(r);
      }),
  );
}
