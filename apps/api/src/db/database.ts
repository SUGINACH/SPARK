import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { MIGRATIONS } from "./migrations";
import type { schema } from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** A database handle that works with node-postgres (production) and PGlite (tests, local dev). */
export interface Database {
  db: Db;
  /** Switch to app_user inside each transaction (when the connection itself is privileged, e.g. tests). */
  assumeRole: boolean;
  /** Multi-statement SQL without parameters (migrations). */
  execRaw(text: string): Promise<void>;
  queryRaw<T>(text: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

/**
 * Runs `fn` in a transaction bound to one tenant: app.tenant_id is set for the transaction only, and the
 * row-level-security policies of every tenant table apply (ADR-0006). The tenant id comes from the
 * authenticated principal, never from request data.
 */
export async function withTenant<T>(
  database: Database,
  tenantId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return database.db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
    if (database.assumeRole) await tx.execute(sql`set local role app_user`);
    return fn(tx);
  });
}

export async function migrate(database: Database): Promise<string[]> {
  await database.execRaw(
    "create table if not exists schema_migrations (id text primary key, applied_at timestamptz not null default now())",
  );
  const applied = new Set(
    (await database.queryRaw<{ id: string }>("select id from schema_migrations")).map((r) => r.id),
  );
  const ran: string[] = [];
  for (const m of MIGRATIONS) {
    if (applied.has(m.id)) continue;
    await database.execRaw(
      `begin;\n${m.sql}\ninsert into schema_migrations (id) values ('${m.id}');\ncommit;`,
    );
    ran.push(m.id);
  }
  return ran;
}
