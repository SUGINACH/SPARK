import { DesignInput, type DesignSummary } from "@spark/domain";
import { buildHourContext, RetailPlan, retailPrices, TimeZone } from "@spark/engine";
import { createTranslator } from "@spark/i18n";
import { israelRegulation } from "@spark/regulation";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { audit } from "../../audit/audit";
import { loadProfiles } from "../../db/schema";
import { designWorkbook, fileName } from "../../export/design-workbook";
import { meterWorkbook } from "../../export/meter-workbook";
import { attachment, buildXlsx, XLSX_TYPE } from "../../export/xlsx";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { loadDesign, loadProjectContext } from "../designs/routes";
import type { StoredDesignResult } from "../designs/evaluate";
import { holyBackupFor, loadProfile, type ProfileQuality } from "../load-profiles/routes";

const he = createTranslator("he");

/** Excel exports (F-07): a design and a saved meter file, in Hebrew, right to left. */
export function registerExportRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "GET",
      url: "/v1/designs/:id/export.xlsx",
      summary: "A design as an Excel workbook: summary, cash flow, energy and the regulation values used",
      tag: "Exports",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, principal, req, reply, tx }) => {
      const bytes = await tx(async (t) => {
        const d = await loadDesign(t, params.id);
        const { project, customer } = await loadProjectContext(t, d.projectId);
        const input = DesignInput.parse(d.input);
        let meterName: string | null = null;
        if (input.load.kind === "meter") {
          const [p] = await t
            .select({ name: loadProfiles.name })
            .from(loadProfiles)
            .where(eq(loadProfiles.id, input.load.profileId));
          meterName = p?.name ?? null;
        }
        const sheets = designWorkbook(he, {
          name: d.name,
          projectTitle: project.title,
          customerName: customer.name,
          vatReclaim: customer.vatReclaim,
          createdAt: d.createdAt,
          engineVersion: d.engineVersion,
          regulationVersion: d.regulationVersion,
          input,
          summary: d.summary as DesignSummary,
          result: d.result as StoredDesignResult,
          meterName,
        });
        await audit(t, principal, req.id, "export", "design", d.id, null);
        return { bytes: buildXlsx(sheets), name: fileName(d.name, "xlsx") };
      });
      reply.type(XLSX_TYPE).header("content-disposition", attachment(bytes.name));
      return Buffer.from(bytes.bytes);
    },
  );

  route(
    {
      method: "GET",
      url: "/v1/load-profiles/:id/export.xlsx",
      summary:
        "A saved meter file as an Excel workbook: hourly, daily and monthly data, peak days, exceptions, Shabbat and holidays, quality, tariff",
      tag: "Exports",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, principal, req, reply, tx }) => {
      const out = await tx(async (t) => {
        const p = await loadProfile(t, params.id);
        const { site } = await loadProjectContext(t, p.projectId);
        const reg = israelRegulation();
        const tz = TimeZone.of(reg.timezone);
        const hourly = p.hourly as (number | null)[];
        const grid = { startHour: p.startHour, length: hourly.length };
        const ctx = buildHourContext(grid, tz, reg, { assumeNearest: true });
        const sitePlan = RetailPlan.safeParse(site?.tariffPlan);
        const plan = sitePlan.success ? sitePlan.data : RetailPlan.parse({ kind: "tou", voltage: "LV" });
        const prices = retailPrices(ctx, plan, reg, { assumeNearest: true });
        const holy = await holyBackupFor(t, p, principal.tenantId);
        const sheets = meterWorkbook(he, {
          name: p.name,
          from: p.fromDate,
          to: p.toDate,
          coverage: p.coverage,
          quality: p.quality as ProfileQuality,
          ctx,
          load: { ...grid, values: Float64Array.from(hourly, (v) => v ?? Number.NaN) },
          prices: prices.ilsPerKwh,
          tariffFromSite: sitePlan.success,
          regulationVersion: reg.pack.version,
          holy,
        });
        await audit(t, principal, req.id, "export", "load_profile", p.id, null);
        return { bytes: buildXlsx(sheets), name: fileName(p.name, "xlsx") };
      });
      reply.type(XLSX_TYPE).header("content-disposition", attachment(out.name));
      return Buffer.from(out.bytes);
    },
  );
}
