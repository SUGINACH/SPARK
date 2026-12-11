import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withTenant, type Database, type Tx } from "../../db/database";
import { companyForMail } from "../../email/company";
import { HttpError } from "../../http/errors";
import { definePublicRoute, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { sha256 } from "../../util/hash";
import { loadCompanySettings } from "../settings/routes";

/** The date the statement's text last changed: shown on the page (F-13). */
export const STATEMENT_UPDATED = "2026-12-11";

const TokenParams = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
type TokenParams = z.infer<typeof TokenParams>;

/** Who operates the service, and whom to contact about accessibility: the company's own details. */
async function statementFor(t: Tx, tenantId: string) {
  const settings = await loadCompanySettings(t, tenantId);
  const company = await companyForMail(t, tenantId);
  const p = settings.profile;
  return {
    company: company.name,
    contact: {
      name: p.accessibilityContact ?? null,
      phone: p.accessibilityPhone ?? p.phone ?? null,
      email: p.accessibilityEmail ?? p.email ?? null,
      address: p.address ?? null,
    },
    updated: STATEMENT_UPDATED,
  };
}

/** A customer's link (a proposal or a data form) tells which company's statement to show. */
async function tenantOfToken(database: Database, token: string): Promise<string | null> {
  const hash = sha256(token);
  const viaProposal = await database.queryRaw<{ tenant_id: string }>(
    "select tenant_id from app_resolve_portal_link($1)",
    [hash],
  );
  if (viaProposal[0]) return viaProposal[0].tenant_id;
  const viaForm = await database.queryRaw<{ tenant_id: string }>(
    "select tenant_id from app_resolve_intake_link($1)",
    [hash],
  );
  return viaForm[0]?.tenant_id ?? null;
}

/** The accessibility statement (F-13, regulation 35ה): for the team, and for customers through their link. */
export function registerAccessibilityRoutes(
  app: FastifyInstance,
  deps: AppDeps,
  registry: RouteRegistry,
): void {
  const route = routeFactory(app, deps, registry);
  route(
    {
      method: "GET",
      url: "/v1/accessibility",
      summary: "The company's accessibility statement details",
      tag: "Accessibility",
    },
    async ({ principal, tx }) => tx((t) => statementFor(t, principal.tenantId)),
  );

  definePublicRoute<undefined, TokenParams>(
    app,
    registry,
    {
      method: "GET",
      url: "/v1/public/accessibility/:token",
      summary: "The accessibility statement of the company behind a customer's link",
      tag: "Accessibility",
      params: TokenParams,
      rateLimitPerMinute: 30,
    },
    async ({ params }) => {
      const tenantId = await tenantOfToken(deps.database, params.token);
      if (!tenantId) throw new HttpError(404, "LINK_NOT_FOUND", "This link is not valid.");
      return withTenant(deps.database, tenantId, (t) => statementFor(t, tenantId));
    },
  );
}
