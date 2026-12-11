import { desc } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { emailOutbox } from "../../db/schema";
import { routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";

/** Outgoing email (B-10): whether the deployment sends it, and what the company's outbox holds. */
export function registerEmailRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "GET",
      url: "/v1/email/status",
      summary: "Whether this deployment sends email (the screens offer sending, or copying a link)",
      tag: "Email",
      permission: "projects:read",
    },
    async () => ({ enabled: deps.mailer !== null }),
  );

  route(
    {
      method: "GET",
      url: "/v1/email/outbox",
      summary: "The company's latest outgoing emails and their delivery status (no message bodies)",
      tag: "Email",
      permission: "settings:write",
    },
    async ({ tx }) =>
      tx(async (t) => {
        const rows = await t
          .select({
            id: emailOutbox.id,
            kind: emailOutbox.kind,
            to: emailOutbox.toAddress,
            subject: emailOutbox.subject,
            status: emailOutbox.status,
            attempts: emailOutbox.attempts,
            lastError: emailOutbox.lastError,
            createdAt: emailOutbox.createdAt,
            sentAt: emailOutbox.sentAt,
          })
          .from(emailOutbox)
          .orderBy(desc(emailOutbox.createdAt))
          .limit(50);
        return {
          items: rows.map((r) => ({
            ...r,
            createdAt: r.createdAt.toISOString(),
            sentAt: r.sentAt?.toISOString() ?? null,
          })),
        };
      }),
  );
}
