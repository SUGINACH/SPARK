import { CompanySettings } from "@spark/domain";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { audit, diff } from "../../audit/audit";
import type { Tx } from "../../db/database";
import { tenants } from "../../db/schema";
import { routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { checkOverrides } from "../../util/regulation";

/** The company's settings with every default filled in (stored values win). */
export async function loadCompanySettings(tx: Tx, tenantId: string): Promise<CompanySettings> {
  const [row] = await tx.select({ settings: tenants.settings }).from(tenants).where(eq(tenants.id, tenantId));
  const stored = (row?.settings as { company?: unknown } | undefined)?.company ?? {};
  const parsed = CompanySettings.safeParse(stored);
  // A stored value that no longer validates (e.g. after a schema change) falls back to the defaults.
  return parsed.success ? parsed.data : CompanySettings.parse({});
}

export function registerSettingsRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "GET",
      url: "/v1/settings/company",
      summary: "Company assumptions (production, storage, finance, proposals) with defaults filled in",
      tag: "Settings",
      permission: "projects:read",
    },
    async ({ principal, tx }) => tx((t) => loadCompanySettings(t, principal.tenantId)),
  );

  route(
    {
      method: "PUT",
      url: "/v1/settings/company",
      summary: "Replace the company assumptions",
      tag: "Settings",
      permission: "settings:write",
      body: CompanySettings,
    },
    async ({ body, principal, req, tx }) =>
      tx(async (t) => {
        checkOverrides(body);
        const before = await loadCompanySettings(t, principal.tenantId);
        const [row] = await t
          .select({ settings: tenants.settings })
          .from(tenants)
          .where(eq(tenants.id, principal.tenantId));
        const current = (row?.settings ?? {}) as Record<string, unknown>;
        await t
          .update(tenants)
          .set({ settings: { ...current, company: body } })
          .where(eq(tenants.id, principal.tenantId));
        await audit(
          t,
          principal,
          req.id,
          "update",
          "company_settings",
          principal.tenantId,
          diff(before, body),
        );
        return body;
      }),
  );
}
