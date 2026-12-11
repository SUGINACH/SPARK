import {
  buildHourContext,
  dayNamesHe,
  daysFromIso,
  formatHebrewDate,
  hebrewFromDays,
  isoFromDays,
  localRangeGrid,
  SEASON_IDS,
  TimeZone,
} from "@spark/engine";
import { israelLocalities, RegulationPack } from "@spark/regulation";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { loadCompanySettings } from "../settings/routes";
import { CompanySettings } from "@spark/domain";
import { eq } from "drizzle-orm";
import { audit } from "../../audit/audit";
import { tenants } from "../../db/schema";
import { checkOverrides, regulationFor } from "../../util/regulation";

/**
 * Regulation data (REG-01, B-08): the platform pack, with the company's own overrides in place (F-11).
 * Clients sync a snapshot of it for the offline quick estimate.
 */
const OverridesInput = z.object({ overrides: CompanySettings.shape.regulationOverrides });

/** The pack as a company sees it: its own values in place, and its version marked with them. */
const CompanyPackView = RegulationPack.extend({
  version: z
    .string()
    .regex(/^\d+\.\d+\.\d+(\+t[0-9a-f]{8})?$/)
    .describe("The platform pack's version; with +t and a hash of the company's own values when it has any"),
});

export function registerRegulationRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "GET",
      url: "/v1/regulation/packs/IL",
      summary: "The Israel regulation pack (values, validity, sources, confidence)",
      tag: "Regulation",
      response: CompanyPackView,
    },
    async ({ principal, tx }) =>
      // the company's view: its overrides in place, marked with confidence "tenant"
      tx(async (t) => regulationFor(await loadCompanySettings(t, principal.tenantId)).pack),
  );

  route(
    {
      method: "PUT",
      url: "/v1/regulation/overrides",
      summary:
        "Replace the company's own regulation values (each checked against the pack; they win for their dates)",
      tag: "Regulation",
      permission: "settings:write",
      body: OverridesInput,
    },
    async ({ body, principal, req, tx }) =>
      tx(async (t) => {
        const before = await loadCompanySettings(t, principal.tenantId);
        const next = { ...before, regulationOverrides: body.overrides };
        const view = checkOverrides(next);
        const [row] = await t
          .select({ settings: tenants.settings })
          .from(tenants)
          .where(eq(tenants.id, principal.tenantId));
        const current = (row?.settings ?? {}) as Record<string, unknown>;
        await t
          .update(tenants)
          .set({ settings: { ...current, company: next } })
          .where(eq(tenants.id, principal.tenantId));
        await audit(t, principal, req.id, "update", "regulation_overrides", principal.tenantId, {
          families: {
            from: before.regulationOverrides.map((o) => o.family),
            to: body.overrides.map((o) => o.family),
          },
        });
        return { overrides: body.overrides, version: view.pack.version };
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/regulation/tou-day",
      summary: "Time-of-use classification of one local day (season, day type, peak hours, special days)",
      tag: "Regulation",
      query: z.object({ date: z.iso.date().optional() }),
    },
    async ({ query, principal, tx }) => {
      const reg = regulationFor(await tx((t) => loadCompanySettings(t, principal.tenantId)));
      const tz = TimeZone.of(reg.timezone);
      const day = query.date ? daysFromIso(query.date) : tz.toLocal(Date.now()).dayNumber;
      const ctx = buildHourContext(localRangeGrid(tz, day, day + 1), tz, reg, { assumeNearest: true });
      const peakHours: number[] = [];
      for (let i = 0; i < ctx.grid.length; i++)
        if (ctx.peak[i] && !peakHours.includes(ctx.hour[i]!)) peakHours.push(ctx.hour[i]!);
      return {
        date: isoFromDays(day),
        hebrewDate: formatHebrewDate(hebrewFromDays(day)),
        currentHour: query.date ? null : tz.toLocal(Date.now()).hour,
        season: SEASON_IDS[ctx.season[0]!],
        dayType: (["weekday", "friday", "restDay"] as const)[ctx.dayType[0]!],
        peakHours,
        specialDays: dayNamesHe(day),
        provenance: ctx.provenance,
      };
    },
  );

  route(
    {
      method: "GET",
      url: "/v1/regulation/localities",
      summary: "Find localities by name or address",
      tag: "Regulation",
      query: z.object({ q: z.string().trim().max(200).optional() }),
    },
    async ({ query }) => {
      const idx = israelLocalities();
      if (!query.q) return { items: idx.all.map((l) => ({ name: l.name, lat: l.lat, lon: l.lon })) };
      const byName = idx.byName(query.q);
      const byAddress = byName ?? idx.matchAddress(query.q);
      return { items: byAddress ? [byAddress] : [] };
    },
  );
}
