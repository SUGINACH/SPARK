import { and, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { auditLog } from "../../db/schema";
import { routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";

const AuditQuery = z.object({
  entity: z.string().max(50).optional(),
  entityId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

export function registerAuditRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);
  route(
    {
      method: "GET",
      url: "/v1/audit",
      summary: "Read the audit log",
      tag: "Administration",
      permission: "audit:read",
      query: AuditQuery,
    },
    async ({ query, tx }) =>
      tx(async (t) => {
        const conds = [];
        if (query.entity) conds.push(eq(auditLog.entity, query.entity));
        if (query.entityId) conds.push(eq(auditLog.entityId, query.entityId));
        const rows = await t
          .select()
          .from(auditLog)
          .where(conds.length ? and(...conds) : undefined)
          .orderBy(desc(auditLog.id))
          .limit(query.limit);
        return {
          items: rows.map((r) => ({
            id: r.id,
            occurredAt: r.occurredAt.toISOString(),
            actorUserId: r.actorUserId,
            requestId: r.requestId,
            action: r.action,
            entity: r.entity,
            entityId: r.entityId,
            changes: r.changes,
          })),
        };
      }),
  );
}
