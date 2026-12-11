import {
  DesignInput,
  DesignRequest,
  type CompanySettings,
  type DesignInputParsed,
  type DesignSummary,
  LoadEstimateData,
} from "@spark/domain";
import { designSensitivity, ENGINE_VERSION, type SensitivityMetrics, parseEpw } from "@spark/engine";
import { desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { audit } from "../../audit/audit";
import type { Tx } from "../../db/database";
import {
  customers,
  files,
  designs,
  loadEstimates,
  loadProfiles,
  projects,
  proposalVersions,
  sites,
} from "../../db/schema";
import { HttpError, notFound } from "../../http/errors";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { todayInIsrael } from "../../util/today";
import { canSeeCost } from "../catalog/routes";
import { loadCompanySettings } from "../settings/routes";
import { bomDto, componentsFromBom, inputDto, resolveBom, type StoredBom } from "./bom";
import {
  evaluateProjectDesign,
  prepareProjectDesign,
  type DesignContext,
  type WeatherContext,
  type StoredDesignResult,
} from "./evaluate";
import { regulationFor } from "../../util/regulation";

const metricsDto = (m: SensitivityMetrics) => ({
  npvIls: m.npvEquity,
  irr: m.irrEquity,
  paybackYears: m.paybackYears,
});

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
          pvTiltDeg: site.pvTiltDeg,
          pvAzimuthDeg: site.pvAzimuthDeg,
          connectionAmps: site.connectionAmps,
          connectionPhases: site.connectionPhases,
          tariffPlan: site.tariffPlan,
        }
      : null,
    settings,
    today,
  };
}

/** What a design's load refers to: a saved meter file or a consumption estimate of the same project. */
export async function loadContextFor(
  tx: Tx,
  input: Pick<DesignInputParsed, "load"> & { weatherFileId?: string | undefined },
  projectId: string,
): Promise<Pick<DesignContext, "meter" | "estimate" | "weather">> {
  const weather = input.weatherFileId ? await weatherFor(tx, input.weatherFileId, projectId) : undefined;
  const load = await loadOnlyFor(tx, input, projectId);
  return weather ? { ...load, weather } : load;
}

/** A typical year from an EPW file of the project (E-09), as plain arrays. */
export async function weatherFor(tx: Tx, fileId: string, projectId: string): Promise<WeatherContext> {
  const [f] = await tx.select().from(files).where(eq(files.id, fileId));
  if (!f || f.projectId !== projectId) {
    throw new HttpError(400, "INVALID_WEATHER_FILE", "The weather file does not belong to this project.");
  }
  let w;
  try {
    w = parseEpw(new TextDecoder("utf-8").decode(new Uint8Array(f.data)));
  } catch (e) {
    throw new HttpError(400, "INVALID_WEATHER_FILE", e instanceof Error ? e.message : "Not an EPW file.");
  }
  const round = (a: Float32Array) => Array.from(a, (v) => Math.round(v * 10) / 10);
  return {
    name: f.name,
    place: w.place,
    lat: w.lat,
    lon: w.lon,
    tzHours: w.tzHours,
    ghi: round(w.ghi),
    dni: round(w.dni),
    dhi: round(w.dhi),
    tempC: round(w.tempC),
  };
}

async function loadOnlyFor(
  tx: Tx,
  input: Pick<DesignInputParsed, "load">,
  projectId: string,
): Promise<Pick<DesignContext, "meter" | "estimate">> {
  if (input.load.kind === "estimate") {
    const [e] = await tx.select().from(loadEstimates).where(eq(loadEstimates.id, input.load.estimateId));
    const data = e ? LoadEstimateData.safeParse(e.data) : null;
    if (!e || e.projectId !== projectId || !data?.success) {
      throw new HttpError(
        400,
        "INVALID_LOAD_ESTIMATE",
        "The consumption estimate does not belong to this project.",
      );
    }
    return { estimate: { name: e.name, data: data.data } };
  }
  const meter = await meterFor(tx, input, projectId);
  return meter ? { meter } : {};
}

/** The saved meter file a design's load refers to (it must belong to the same project). */
export async function meterFor(
  tx: Tx,
  input: Pick<DesignInputParsed, "load">,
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
      body: DesignRequest,
      successStatus: 201,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        const { project, customer, site } = await loadProjectContext(t, params.id);
        const today = todayInIsrael();
        // a bill of quantities sets the investment, and its panels and batteries set the system's size
        let bom: StoredBom | null = null;
        let input: DesignInputParsed;
        if (body.bom) {
          const resolved = await resolveBom(
            t,
            body.bom,
            { kwp: body.system.kwp, batteryKwh: body.system.batteryKwh },
            { roofAreaM2: site?.roofAreaM2 ?? null },
            { canSeeCost: canSeeCost(principal), today },
          );
          bom = resolved.stored;
          const { system, byGroup } = bom.priced;
          input = {
            ...body,
            system: { ...body.system, kwp: system.kwp, batteryKwh: system.batteryKwh },
            capexExVat: { ...byGroup },
            bom: resolved.input,
          };
        } else {
          input = { ...body, capexExVat: body.capexExVat!, bom: null };
        }
        if (input.system.batteryKwh === 0 && input.capexExVat.storage > 0) {
          throw new HttpError(
            400,
            "STORAGE_COST_WITHOUT_BATTERY",
            "A design without storage cannot carry a storage cost.",
          );
        }
        const settings: CompanySettings = await loadCompanySettings(t, principal.tenantId);
        const loadCtx = await loadContextFor(t, input, project.id);
        const evaluated = evaluateProjectDesign(input, {
          ...designContext(customer, site, settings, today),
          ...loadCtx,
          components: componentsFromBom(bom),
        });
        const [row] = await t
          .insert(designs)
          .values({
            tenantId: principal.tenantId,
            projectId: project.id,
            name: input.name,
            input,
            summary: evaluated.summary,
            result: evaluated.result,
            bom,
            engineVersion: evaluated.result.engineVersion,
            regulationVersion: evaluated.result.regulationPack.version,
            createdBy: principal.userId,
          })
          .returning();
        await audit(t, principal, req.id, "create", "design", row!.id, {
          projectId: { from: null, to: project.id },
          name: { from: null, to: input.name },
          kwp: { from: null, to: input.system.kwp },
          batteryKwh: { from: null, to: input.system.batteryKwh },
          ...(bom ? { bomNetIls: { from: null, to: bom.priced.netIls } } : {}),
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
    async ({ params, principal, tx }) =>
      tx(async (t) => {
        const d = await loadDesign(t, params.id);
        const { project, customer } = await loadProjectContext(t, d.projectId);
        const cost = canSeeCost(principal);
        return {
          ...designListDto(d),
          input: inputDto(DesignInput.parse(d.input), cost),
          result: d.result,
          bom: d.bom ? bomDto(d.bom as StoredBom, cost) : null,
          projectTitle: project.title,
          customerName: customer.name,
          customerKind: customer.kind,
          vatReclaim: customer.vatReclaim,
        };
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/designs/:id/sensitivity",
      summary: "Sensitivity of a design: each assumption moved down and up while the others stay (SIZ-10)",
      tag: "Designs",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, principal, tx }) =>
      tx(async (t) => {
        const d = await loadDesign(t, params.id);
        const { customer, site } = await loadProjectContext(t, d.projectId);
        const input = DesignInput.parse(d.input);
        const stored = d.result as StoredDesignResult;
        // the design's own assumptions and date, so the base case is the design as it was evaluated
        const settings = stored.settings ?? (await loadCompanySettings(t, principal.tenantId));
        const loadCtx = await loadContextFor(t, input, d.projectId);
        const prepared = prepareProjectDesign(input, {
          ...designContext(customer, site, settings, todayInIsrael(d.createdAt)),
          ...loadCtx,
          components: componentsFromBom(d.bom as StoredBom | null),
        });
        const r = designSensitivity(prepared.engine);
        const summary = d.summary as DesignSummary;
        return {
          designId: d.id,
          base: metricsDto(r.base),
          // when the engine or the regulation values changed since the design was saved, the base case is
          // evaluated with the current ones and may differ from the saved result
          current:
            d.engineVersion === ENGINE_VERSION &&
            d.regulationVersion === regulationFor(settings).pack.version,
          saved: { npvIls: summary.npvIls, irr: summary.irr, paybackYears: summary.paybackYears },
          horizonYears: settings.finance.horizonYears,
          rows: r.rows.map((row) => ({
            variable: row.variable,
            kind: row.kind,
            step: row.step,
            base: row.base,
            low: row.low,
            high: row.high,
            atLow: metricsDto(row.atLow),
            atHigh: metricsDto(row.atHigh),
          })),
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
