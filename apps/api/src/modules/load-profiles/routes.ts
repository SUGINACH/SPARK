import { LoadProfileInput } from "@spark/domain";
import { ingestCsv, isoFromDays, MS_PER_HOUR, sumFinite, TimeZone } from "@spark/engine";
import { israelRegulation } from "@spark/regulation";
import { desc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { audit } from "../../audit/audit";
import type { Tx } from "../../db/database";
import { designs, loadProfiles } from "../../db/schema";
import { HttpError, notFound } from "../../http/errors";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { loadProjectContext } from "../designs/routes";

type ProfileRow = typeof loadProfiles.$inferSelect;

export interface ProfileQuality {
  resolutionMinutes: number;
  meters: { code: string; role: string; readings: number }[];
  warnings: { code: string; message: string; severity: string }[];
}

function profileDto(r: ProfileRow) {
  return {
    id: r.id,
    projectId: r.projectId,
    name: r.name,
    from: r.fromDate,
    to: r.toDate,
    totalKwh: r.totalKwh,
    coverage: r.coverage,
    quality: r.quality as ProfileQuality,
    createdAt: r.createdAt.toISOString(),
  };
}

export async function loadProfile(t: Tx, id: string): Promise<ProfileRow> {
  const [row] = await t.select().from(loadProfiles).where(eq(loadProfiles.id, id));
  if (!row) throw notFound("Load profile");
  return row;
}

/** Meter files saved on a project (F-05). The hourly series is kept for designs; the file itself is not. */
export function registerLoadProfileRoutes(
  app: FastifyInstance,
  deps: AppDeps,
  registry: RouteRegistry,
): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "POST",
      url: "/v1/projects/:id/load-profiles",
      summary: "Read an IEC meter file and save its hourly consumption on the project",
      tag: "Load profiles",
      permission: "projects:write",
      params: IdParams,
      body: LoadProfileInput,
      bodyLimit: 25 * 1024 * 1024,
      successStatus: 201,
    },
    async ({ params, body, principal, req, tx }) => {
      const reg = israelRegulation();
      const tz = TimeZone.of(reg.timezone);
      const ingested = ingestCsv(body.csv, {
        tz,
        ...(body.decimalFormat ? { decimalFormat: body.decimalFormat } : {}),
        ...(body.productionWithoutExport ? { productionWithoutExport: body.productionWithoutExport } : {}),
      });
      const load = ingested.load;
      let first = -1;
      let last = -1;
      for (let i = 0; i < load.length; i++) {
        if (Number.isFinite(load.values[i]!)) {
          if (first < 0) first = i;
          last = i;
        }
      }
      if (first < 0) throw new HttpError(422, "NO_DATA", "The file has no consumption readings.");
      const day = (i: number) => isoFromDays(tz.toLocal((load.startHour + i) * MS_PER_HOUR).dayNumber);
      const hourly = Array.from(load.values, (v) =>
        Number.isFinite(v) ? Math.round(v * 10_000) / 10_000 : null,
      );
      const quality: ProfileQuality = {
        resolutionMinutes: ingested.quality.resolutionMinutes,
        meters: ingested.quality.meters,
        warnings: ingested.quality.warnings,
      };
      return tx(async (t) => {
        await loadProjectContext(t, params.id);
        const [row] = await t
          .insert(loadProfiles)
          .values({
            tenantId: principal.tenantId,
            projectId: params.id,
            name: body.name,
            startHour: load.startHour,
            hourly,
            totalKwh: sumFinite(load.values),
            coverage: ingested.quality.coverage.ratio,
            fromDate: day(first),
            toDate: day(last),
            quality,
            createdBy: principal.userId,
          })
          .returning();
        await audit(t, principal, req.id, "create", "load_profile", row!.id, {
          name: { from: null, to: body.name },
          period: { from: null, to: `${row!.fromDate}..${row!.toDate}` },
        });
        return profileDto(row!);
      });
    },
  );

  route(
    {
      method: "GET",
      url: "/v1/projects/:id/load-profiles",
      summary: "Meter files saved on a project (without the hourly series)",
      tag: "Load profiles",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, tx }) =>
      tx(async (t) => {
        await loadProjectContext(t, params.id);
        const rows = await t
          .select()
          .from(loadProfiles)
          .where(eq(loadProfiles.projectId, params.id))
          .orderBy(desc(loadProfiles.createdAt));
        return { items: rows.map(profileDto) };
      }),
  );

  route(
    {
      method: "DELETE",
      url: "/v1/load-profiles/:id",
      summary: "Delete a saved meter file (refused while a design uses it)",
      tag: "Load profiles",
      permission: "projects:write",
      params: IdParams,
      successStatus: 204,
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        const p = await loadProfile(t, params.id);
        const [used] = await t
          .select({ id: designs.id })
          .from(designs)
          .where(sql`${designs.input} -> 'load' ->> 'profileId' = ${p.id}`)
          .limit(1);
        if (used) throw new HttpError(409, "PROFILE_IN_USE", "A design uses this meter file, so it is kept.");
        await t.delete(loadProfiles).where(eq(loadProfiles.id, p.id));
        await audit(t, principal, req.id, "delete", "load_profile", p.id, {
          name: { from: p.name, to: null },
        });
        return undefined;
      }),
  );
}
