import { SizingInput, type SizingInputParsed, type SizingResult } from "@spark/domain";
import { and, desc, eq, gt, inArray, or, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { audit } from "../../audit/audit";
import type { Tx } from "../../db/database";
import { catalogItems, jobs, priceLists, prices } from "../../db/schema";
import { HttpError, notFound } from "../../http/errors";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { HEARTBEAT_STALE_MS, QUEUED_STALE_MS } from "../../jobs/runner";
import { todayInIsrael } from "../../util/today";
import { priceListOn } from "../catalog/routes";
import { itemFactsFrom } from "../designs/bom";
import type { DesignContext } from "../designs/evaluate";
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
        const today = todayInIsrael();
        const context = {
          ...designContext(customer, site, settings, today),
          ...loadCtx,
          ...(body.catalog ? { catalog: await sizingCatalog(t, body.catalog, today) } : {}),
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

/**
 * The parts a catalog sizing run may use (F-09): the panel and battery models chosen and every active
 * inverter, with their prices in the price list (the one given, or the one in force). Refused with what is
 * missing, so the form can say which choice to fix.
 */
export async function sizingCatalog(
  t: Tx,
  c: NonNullable<SizingInputParsed["catalog"]>,
  today: string,
): Promise<NonNullable<DesignContext["catalog"]>> {
  const missing = (what: string, message: string) =>
    new HttpError(400, "SIZING_CATALOG", message, { missing: what });
  const list = c.priceListId
    ? ((await t.select().from(priceLists).where(eq(priceLists.id, c.priceListId)))[0] ?? null)
    : await priceListOn(t, today);
  if (!list) throw missing("priceList", "No price list is in force, or the one chosen does not exist.");
  const ids = [c.panelId, ...(c.batteryId ? [c.batteryId] : [])];
  const rows = await t
    .select()
    .from(catalogItems)
    .where(
      or(
        inArray(catalogItems.id, ids),
        and(eq(catalogItems.category, "inverter"), eq(catalogItems.active, true)),
      ),
    );
  const priceRows = rows.length
    ? await t
        .select()
        .from(prices)
        .where(
          and(
            eq(prices.priceListId, list.id),
            inArray(
              prices.itemId,
              rows.map((r) => r.id),
            ),
          ),
        )
    : [];
  const facts = itemFactsFrom(rows, priceRows);
  const usable = (id: string, category: string, spec: string) => {
    const f = facts.get(id);
    const v = f?.specs[spec];
    return f && f.category === category && f.active && f.price && typeof v === "number" && v > 0 ? f : null;
  };
  const panel = usable(c.panelId, "panel", "powerW");
  if (!panel) throw missing("panel", "The panel model is not an active panel with a power and a price.");
  const battery = c.batteryId ? usable(c.batteryId, "battery", "nominalKwh") : null;
  if (c.batteryId && !battery)
    throw missing("battery", "The battery model is not an active battery with a capacity and a price.");
  const inverters = [...facts.values()].filter(
    (f) => f.category === "inverter" && f.active && f.price && typeof f.specs.acKw === "number",
  );
  if (inverters.length === 0) throw missing("inverters", "No active inverter has a price in this list.");
  return {
    parts: { panel, battery, inverters },
    priceList: { id: list.id, name: list.name, validFrom: list.validFrom },
  };
}
