import { and, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { customers, projects, proposals, proposalVersions } from "../../db/schema";
import { routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";

const SearchQuery = z.object({ q: z.string().trim().min(2).max(100) });
const LIMIT = 8;

const likeArg = (q: string) => `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
/** Phone numbers and tax ids are compared by their digits, so 050-123 finds 050123… */
const digitsLike = (column: AnyPgColumn, digits: string) =>
  sql`regexp_replace(coalesce(${column}, ''), '[^0-9]', '', 'g') like ${`%${digits}%`}`;

/** One search over customers, projects and proposals (F-02), within the company. */
export function registerSearchRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "GET",
      url: "/v1/search",
      summary: "Search customers (name, phone, email, tax id, locality), projects and proposals by number",
      tag: "CRM",
      permission: "customers:read",
      query: SearchQuery,
    },
    async ({ query, tx }) =>
      tx(async (t) => {
        const p = likeArg(query.q);
        const digits = query.q.replace(/\D/g, "");
        const byDigits = digits.length >= 3;
        const customerMatch = or(
          ilike(customers.name, p),
          ilike(customers.email, p),
          ilike(customers.locality, p),
          ...(byDigits ? [digitsLike(customers.phone, digits), digitsLike(customers.taxId, digits)] : []),
        );
        const found = await t
          .select({
            id: customers.id,
            name: customers.name,
            phone: customers.phone,
            email: customers.email,
            locality: customers.locality,
          })
          .from(customers)
          .where(and(isNull(customers.deletedAt), customerMatch))
          .orderBy(desc(customers.updatedAt))
          .limit(LIMIT);
        const projectRows = await t
          .select({
            id: projects.id,
            title: projects.title,
            stage: projects.stage,
            customerName: customers.name,
          })
          .from(projects)
          .innerJoin(customers, eq(customers.id, projects.customerId))
          .where(and(isNull(customers.deletedAt), or(ilike(projects.title, p), ilike(customers.name, p))))
          .orderBy(desc(projects.updatedAt))
          .limit(LIMIT);
        const proposalRows = await t
          .select({
            id: proposals.id,
            number: proposals.number,
            status: proposalVersions.status,
            customerName: customers.name,
          })
          .from(proposals)
          .innerJoin(projects, eq(projects.id, proposals.projectId))
          .innerJoin(customers, eq(customers.id, projects.customerId))
          .leftJoin(proposalVersions, eq(proposalVersions.id, proposals.currentVersionId))
          .where(and(isNull(customers.deletedAt), or(ilike(proposals.number, p), ilike(customers.name, p))))
          .orderBy(desc(proposals.updatedAt))
          .limit(LIMIT);
        return {
          q: query.q,
          customers: found,
          projects: projectRows,
          proposals: proposalRows.map((r) => ({ ...r, status: r.status ?? null })),
        };
      }),
  );
}
