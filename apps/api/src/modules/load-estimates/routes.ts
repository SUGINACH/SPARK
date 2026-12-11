import { LoadEstimateData, LoadEstimateInput } from "@spark/domain";
import { buildHourContext, localYearGrid, meterBaseYear, TimeZone } from "@spark/engine";
import { asc, desc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { audit } from "../../audit/audit";
import type { Tx } from "../../db/database";
import { designs, loadEstimates, loadProfiles } from "../../db/schema";
import { HttpError, notFound } from "../../http/errors";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { todayInIsrael } from "../../util/today";
import { resolveLocation } from "../designs/evaluate";
import { designContext, loadProjectContext } from "../designs/routes";
import { loadCompanySettings } from "../settings/routes";
import { estimateSeries, sourceShape, type SourceShape } from "./series";
import { regulationFor } from "../../util/regulation";

type EstimateRow = typeof loadEstimates.$inferSelect;

export function estimateDto(r: EstimateRow) {
  return {
    id: r.id,
    projectId: r.projectId,
    name: r.name,
    kind: r.kind as LoadEstimateData["kind"],
    origin: r.origin as "staff" | "portal",
    data: r.data as LoadEstimateData,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export async function loadEstimate(t: Tx, id: string): Promise<EstimateRow> {
  const [row] = await t.select().from(loadEstimates).where(eq(loadEstimates.id, id));
  if (!row) throw notFound("Load estimate");
  return row;
}

async function refuseInUse(t: Tx, id: string): Promise<void> {
  const [used] = await t
    .select({ id: designs.id })
    .from(designs)
    .where(sql`${designs.input} -> 'load' ->> 'estimateId' = ${id}`)
    .limit(1);
  if (used) {
    throw new HttpError(
      409,
      "ESTIMATE_IN_USE",
      "A design uses this estimate, so it is kept as it is. Make a copy to change it.",
    );
  }
}

/** A source in the comparison (E-07). */
interface ComparedSource extends SourceShape {
  id: string;
  type: "meter" | "inventory" | "bills";
  name: string;
  origin: "staff" | "portal" | null;
  /** The meter's annual consumption is its sum over the latest year, divided by the coverage. */
  annualKwh: number;
  period: { from: string; to: string } | null;
  ratioToPrimary: number | null;
  disagrees: boolean;
}

/** Above this deviation from the primary source, the comparison flags a source (the engine's default, D-13). */
const DEVIATION_THRESHOLD = 0.15;
const RANK = { meter: 0, inventory: 1, bills: 2 } as const;

/** Consumption estimates of a project (DAT-05, DAT-06) and the comparison of all its sources (E-07). */
export function registerLoadEstimateRoutes(
  app: FastifyInstance,
  deps: AppDeps,
  registry: RouteRegistry,
): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "POST",
      url: "/v1/projects/:id/load-estimates",
      summary: "Save a consumption estimate on a project: a consumer inventory, or the kWh of bills",
      tag: "Load estimates",
      permission: "projects:write",
      params: IdParams,
      body: LoadEstimateInput,
      successStatus: 201,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        await loadProjectContext(t, params.id);
        const [row] = await t
          .insert(loadEstimates)
          .values({
            tenantId: principal.tenantId,
            projectId: params.id,
            name: body.name,
            kind: body.data.kind,
            data: body.data,
            origin: "staff",
            createdBy: principal.userId,
          })
          .returning();
        await audit(t, principal, req.id, "create", "load_estimate", row!.id, {
          name: { from: null, to: body.name },
          kind: { from: null, to: body.data.kind },
        });
        return estimateDto(row!);
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/projects/:id/load-estimates",
      summary: "Consumption estimates saved on a project",
      tag: "Load estimates",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, tx }) =>
      tx(async (t) => {
        await loadProjectContext(t, params.id);
        const rows = await t
          .select()
          .from(loadEstimates)
          .where(eq(loadEstimates.projectId, params.id))
          .orderBy(asc(loadEstimates.createdAt));
        return { items: rows.map(estimateDto) };
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/load-estimates/:id",
      summary: "One consumption estimate",
      tag: "Load estimates",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, tx }) => tx(async (t) => estimateDto(await loadEstimate(t, params.id))),
  );

  route(
    {
      method: "PUT",
      url: "/v1/load-estimates/:id",
      summary: "Change a consumption estimate (refused while a design uses it)",
      tag: "Load estimates",
      permission: "projects:write",
      params: IdParams,
      body: LoadEstimateInput,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        const before = await loadEstimate(t, params.id);
        await refuseInUse(t, before.id);
        const [row] = await t
          .update(loadEstimates)
          .set({ name: body.name, kind: body.data.kind, data: body.data, updatedAt: new Date() })
          .where(eq(loadEstimates.id, before.id))
          .returning();
        await audit(t, principal, req.id, "update", "load_estimate", before.id, {
          name: { from: before.name, to: body.name },
          kind: { from: before.kind, to: body.data.kind },
        });
        return estimateDto(row!);
      }),
  );

  route(
    {
      method: "DELETE",
      url: "/v1/load-estimates/:id",
      summary: "Delete a consumption estimate (refused while a design uses it)",
      tag: "Load estimates",
      permission: "projects:write",
      params: IdParams,
      successStatus: 204,
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        const row = await loadEstimate(t, params.id);
        await refuseInUse(t, row.id);
        await t.delete(loadEstimates).where(eq(loadEstimates.id, row.id));
        await audit(t, principal, req.id, "delete", "load_estimate", row.id, {
          name: { from: row.name, to: null },
        });
        return undefined;
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/projects/:id/load-sources",
      summary:
        "Every consumption source of a project side by side (E-07): annual kWh, months, the average day, and which disagree",
      tag: "Load estimates",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, principal, tx }) =>
      tx(async (t) => {
        const { customer, site } = await loadProjectContext(t, params.id);
        const settings = await loadCompanySettings(t, principal.tenantId);
        const today = todayInIsrael();
        const { location } = resolveLocation(designContext(customer, site, settings, today));
        const reg = regulationFor(settings);
        const tz = TimeZone.of(reg.timezone);
        const baseYear = Number(today.slice(0, 4));
        const yearCtx = buildHourContext(localYearGrid(tz, baseYear), tz, reg, { assumeNearest: true });

        const sources: ComparedSource[] = [];
        const meters = await t
          .select()
          .from(loadProfiles)
          .where(eq(loadProfiles.projectId, params.id))
          .orderBy(desc(loadProfiles.createdAt));
        for (const p of meters) {
          const hourly = p.hourly as (number | null)[];
          const year = meterBaseYear(
            {
              startHour: p.startHour,
              length: hourly.length,
              values: Float64Array.from(hourly, (v) => v ?? Number.NaN),
            },
            tz,
          );
          const ctx = buildHourContext(year.grid, tz, reg, { assumeNearest: true });
          const shape = sourceShape(ctx, year.series);
          sources.push({
            id: p.id,
            type: "meter",
            name: p.name,
            origin: null,
            ...shape,
            annualKwh: year.coverage > 0 ? Math.round((shape.kwh / year.coverage) * 10) / 10 : 0,
            period: { from: p.fromDate, to: p.toDate },
            ratioToPrimary: null,
            disagrees: false,
          });
        }
        const estimates = await t
          .select()
          .from(loadEstimates)
          .where(eq(loadEstimates.projectId, params.id))
          .orderBy(asc(loadEstimates.createdAt));
        const warnings: { source: string; code: string; message: string }[] = [];
        for (const e of estimates) {
          const parsed = LoadEstimateData.safeParse(e.data);
          if (!parsed.success) continue;
          const built = estimateSeries(yearCtx, parsed.data, location);
          for (const w of built.warnings) warnings.push({ source: e.id, code: w.code, message: w.message });
          const shape = sourceShape(yearCtx, built.series);
          sources.push({
            id: e.id,
            type: parsed.data.kind,
            name: e.name,
            origin: e.origin as "staff" | "portal",
            ...shape,
            annualKwh: Math.round(shape.kwh * 10) / 10,
            period: null,
            ratioToPrimary: null,
            disagrees: false,
          });
        }

        // the primary source, as the engine ranks them: a meter with at least 11 months, then an inventory,
        // then bills, then a shorter meter; among equals the fuller and the newer
        const full = (s: ComparedSource) => s.type !== "meter" || s.coverage * 12 >= 11;
        const ordered = sources
          .map((s, k) => ({ s, k }))
          .sort(
            (a, b) =>
              Number(full(b.s)) - Number(full(a.s)) ||
              RANK[a.s.type] - RANK[b.s.type] ||
              b.s.coverage - a.s.coverage ||
              a.k - b.k,
          );
        const primary = ordered[0]?.s ?? null;
        if (primary && primary.annualKwh > 0) {
          for (const s of sources) {
            s.ratioToPrimary = Math.round((s.annualKwh / primary.annualKwh) * 1000) / 1000;
            s.disagrees = Math.abs(s.ratioToPrimary - 1) > DEVIATION_THRESHOLD;
          }
        }
        return {
          baseYear,
          threshold: DEVIATION_THRESHOLD,
          primaryId: primary?.id ?? null,
          sources,
          warnings,
        };
      }),
  );
}
