import { PGlite } from "@electric-sql/pglite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import type { Database, Db } from "./database";
import { schema } from "./schema";

/**
 * In-process PostgreSQL (WASM) for tests and local development. The connection is a superuser, so each
 * tenant transaction switches to app_user to make row-level security apply (assumeRole).
 */
export async function openPglite(dataDir?: string): Promise<Database> {
  if (dataDir) mkdirSync(dirname(dataDir), { recursive: true });
  const client = dataDir ? new PGlite(dataDir) : new PGlite();
  await client.waitReady;
  const db = drizzle({ client, schema }) as unknown as Db;
  return {
    db,
    assumeRole: true,
    async execRaw(text) {
      await client.exec(text);
    },
    async queryRaw<T>(text: string, params: unknown[] = []) {
      return (await client.query<T>(text, params)).rows;
    },
    close: () => client.close(),
  };
}
