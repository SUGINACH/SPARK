import { israelLocalities, israelPack } from "@spark/regulation";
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
