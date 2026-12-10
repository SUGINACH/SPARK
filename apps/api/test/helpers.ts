import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from "fastify";
import { buildApp } from "../src/app";
import { devVerifier, mintDevToken } from "../src/auth/tokens";
import { migrate, type Database } from "../src/db/database";
import { openPglite } from "../src/db/pglite";
import type { PdfRenderer } from "../src/modules/proposals/pdf";

export const SECRET = "test-only-secret-0123456789-0123456789";

export type Client = (
  method: InjectOptions["method"],
  url: string,
  payload?: unknown,
) => Promise<LightMyRequestResponse>;

export interface TestEnv {
  database: Database;
  app: FastifyInstance;
  tenantA: string;
  tenantB: string;
  users: Record<string, string>;
  /** An HTTP client acting as `subject` in `tenantId`. */
  as(subject: string, tenantId: string): Promise<Client>;
  close(): Promise<void>;
}

/** Fresh in-process PostgreSQL with two fictional companies and users in different roles. */
export async function createTestEnv(options: { pdf?: PdfRenderer | null } = {}): Promise<TestEnv> {
  const database = await openPglite();
  await migrate(database);
  const one = async (sql: string, params: unknown[] = []) =>
    (await database.queryRaw<{ id: string }>(sql, params))[0]!.id;
  const tenantA = await one("insert into tenants (name) values ($1) returning id", ["חברה א (בדויה)"]);
  const tenantB = await one("insert into tenants (name) values ($1) returning id", ["חברה ב (בדויה)"]);
  const users: Record<string, string> = {};
  for (const sub of ["owner-a", "sales-a", "engineer-a", "viewer-a", "owner-b", "outsider"]) {
    users[sub] = await one("insert into users (external_id, email) values ($1, $2) returning id", [
      sub,
      `${sub}@example.test`,
    ]);
  }
  const member = (tenant: string, sub: string, roles: string[]) =>
    database.queryRaw("insert into memberships (tenant_id, user_id, roles) values ($1, $2, $3)", [
      tenant,
      users[sub],
      roles,
    ]);
  await member(tenantA, "owner-a", ["owner"]);
  await member(tenantA, "sales-a", ["sales"]);
  await member(tenantA, "engineer-a", ["engineer"]);
  await member(tenantA, "viewer-a", ["viewer"]);
  await member(tenantB, "owner-b", ["owner"]);

  const app = await buildApp({
    database,
    verifier: devVerifier(SECRET),
    rateLimitPerMinute: 10_000,
    pdf: options.pdf ?? null,
  });
  return {
    database,
    app,
    tenantA,
    tenantB,
    users,
    async as(subject, tenantId) {
      const token = await mintDevToken(SECRET, { subject });
      return (method, url, payload?) =>
        app.inject({
          method,
          url,
          ...(payload !== undefined ? { payload: payload as InjectOptions["payload"] } : {}),
          headers: { authorization: `Bearer ${token}`, "x-tenant-id": tenantId },
        });
    },
    async close() {
      await app.close();
      await database.close();
    },
  };
}

export const customer = (name = "לקוח בדוי") => ({
  kind: "business",
  name,
  vatReclaim: true,
  phone: "050-0000000",
});
