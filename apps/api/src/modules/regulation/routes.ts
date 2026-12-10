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
import { israelLocalities, israelPack, israelRegulation } from "@spark/regulation";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";

/**
 * Platform regulation data (REG-01, B-08). Read-only for companies; company overrides come in a later step.
 * Clients sync a snapshot of it for the offline quick estimate.
 */
export function registerRegulationRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "GET",
      url: "/v1/regulation/packs/IL",
      summary: "The Israel regulation pack (values, validity, sources, confidence)",
      tag: "Regulation",
    },
    async () => israelPack(),
  );

  route(
    {
      method: "GET",
      url: "/v1/regulation/tou-day",
      summary: "Time-of-use classification of one local day (season, day type, peak hours, special days)",
      tag: "Regulation",
      query: z.object({ date: z.iso.date().optional() }),
    },
    async ({ query }) => {
      const reg = israelRegulation();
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
