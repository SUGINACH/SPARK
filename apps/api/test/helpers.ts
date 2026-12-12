import type { SheetsOptions } from "../src/modules/sheets/client";
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from "fastify";
import type { JobRunner } from "../src/jobs/runner";
import { buildApp } from "../src/app";
import { devVerifier, mintDevToken, type Identity, type TokenVerifier } from "../src/auth/tokens";
import { migrate, type Database } from "../src/db/database";
import { randomUUID } from "node:crypto";
import { openPglite } from "../src/db/pglite";
import { openPostgres } from "../src/db/postgres";
import type { SignInOptions } from "../src/modules/auth/routes";
import type { PdfRenderer } from "../src/modules/proposals/pdf";
import type { Mailer } from "../src/email/mailer";
import { responseContract } from "./contract";

export const SECRET = "test-only-secret-0123456789-0123456789";

export type Client = (
  method: InjectOptions["method"],
  url: string,
  payload?: unknown,
) => Promise<LightMyRequestResponse>;

export interface TestEnv {
  /** The API's database connection (in PostgreSQL mode: the spark_app role, row-level security applies). */
  database: Database;
  /** Unrestricted connection for test setup and inspection (superuser). */
  admin: Database;
  app: FastifyInstance;
  tenantA: string;
  tenantB: string;
  users: Record<string, string>;
  /** An HTTP client acting as `subject` in `tenantId`. */
  as(subject: string, tenantId: string): Promise<Client>;
  /** An HTTP client for a signed-in identity without a company header (before choosing or joining one). */
  identity(identity: Identity): Promise<Client>;
  close(): Promise<void>;
}

/** Fresh in-process PostgreSQL with two fictional companies and users in different roles. */
/**
 * The databases for a test environment. By default an in-process PGlite (a superuser connection that switches
 * to app_user in each transaction). With TEST_PG_ADMIN_URL set, a fresh database on a real PostgreSQL server
 * with the production roles (scripts/postgres-roles.sql): migrations run as spark_owner and the API connects
 * as spark_app, so row-level security is tested exactly as deployed.
 */
async function openDatabases(): Promise<{ database: Database; admin: Database; drop: () => Promise<void> }> {
  const adminUrl = process.env.TEST_PG_ADMIN_URL;
  if (!adminUrl) {
    const database = await openPglite();
    await migrate(database);
    return { database, admin: database, drop: async () => undefined };
  }
  const name = `spark_test_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const at = (user: string, db: string) => {
    const u = new URL(adminUrl);
    u.username = user;
    u.pathname = `/${db}`;
    return u.toString();
  };
  const server = openPostgres(adminUrl, { assumeRole: false, max: 1 });
  await server.execRaw(`create database ${name} owner spark_owner`);
  const owner = openPostgres(at("spark_owner", name), { assumeRole: false, max: 1 });
  await migrate(owner);
  await owner.close();
  const admin = openPostgres(at(new URL(adminUrl).username, name), { assumeRole: false, max: 2 });
  const database = openPostgres(at("spark_app", name), { assumeRole: false, max: 5 });
  return {
    database,
    admin,
    drop: async () => {
      await database.close();
      await admin.close();
      await server.execRaw(`drop database ${name} with (force)`);
      await server.close();
    },
  };
}

/** The tests' own dev tokens, and the identity provider's: the first that accepts the token wins. */
function eitherVerifier(first: TokenVerifier, second: TokenVerifier): TokenVerifier {
  return {
    async verify(token) {
      try {
        return await first.verify(token);
      } catch {
        return second.verify(token);
      }
    },
  };
}

export async function createTestEnv(
  options: {
    pdf?: PdfRenderer | null;
    mailer?: Mailer | null;
    /** The job runner of the API process; default: one that runs jobs itself (JOBS_MODE=inline). */
    jobs?: (database: Database) => JobRunner;
    /** Sign-in through an identity provider (F-02), and a verifier for its tokens next to the dev one. */
    signIn?: { options: SignInOptions; verifier: TokenVerifier };
    /** Google Sheets sync: the sealing key and the way to the sheet's script. */
    sheets?: SheetsOptions;
  } = {},
): Promise<TestEnv> {
  const { database, admin, drop } = await openDatabases();
  const one = async (sql: string, params: unknown[] = []) =>
    (await admin.queryRaw<{ id: string }>(sql, params))[0]!.id;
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
    admin.queryRaw("insert into memberships (tenant_id, user_id, roles) values ($1, $2, $3)", [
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
    verifier: options.signIn
      ? eitherVerifier(devVerifier(SECRET), options.signIn.verifier)
      : devVerifier(SECRET),
    ...(options.signIn ? { signIn: options.signIn.options } : {}),
    rateLimitPerMinute: 10_000,
    pdf: options.pdf ?? null,
    mailer: options.mailer ?? null,
    ...(options.jobs ? { jobs: options.jobs(database) } : {}),
    ...(options.sheets ? { sheets: options.sheets } : {}),
    // every JSON answer must match the API's own document (E-01)
    checkResponses: responseContract,
  });
  return {
    database,
    admin,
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
    async identity(identity) {
      const token = await mintDevToken(SECRET, identity);
      return (method, url, payload?) =>
        app.inject({
          method,
          url,
          ...(payload !== undefined ? { payload: payload as InjectOptions["payload"] } : {}),
          headers: { authorization: `Bearer ${token}` },
        });
    },
    async close() {
      await app.close();
      await drop();
    },
  };
}

export const customer = (name = "לקוח בדוי") => ({
  kind: "business",
  name,
  vatReclaim: true,
  phone: "050-0000000",
});
