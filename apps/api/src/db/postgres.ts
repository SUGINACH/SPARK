import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { Database, Db } from "./database";
import { schema } from "./schema";

/** Production connection (node-postgres pool). Connect as a role without BYPASSRLS (ADR-0006). */
export function openPostgres(
  connectionString: string,
  options: { assumeRole: boolean; max?: number; onError?: (err: Error) => void },
): Database {
  const pool = new pg.Pool({ connectionString, max: options.max ?? 10 });
  // An idle connection can fail (server restart, failover). Without a listener node-postgres would crash the
  // process; the pool replaces the connection on the next query.
  pool.on("error", (err) => {
    options.onError?.(err);
  });
  const db = drizzle({ client: pool, schema }) as unknown as Db;
  return {
    db,
    assumeRole: options.assumeRole,
    async execRaw(text) {
      await pool.query(text);
    },
    async queryRaw<T>(text: string, params: unknown[] = []) {
      return (await pool.query(text, params)).rows as T[];
    },
    close: () => pool.end(),
  };
}
