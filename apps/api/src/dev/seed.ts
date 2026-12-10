import { migrate, type Database } from "../db/database";
import { openPglite } from "../db/pglite";
import { openPostgres } from "../db/postgres";
import { seedDemo } from "./demo";

/**
 * Development and evaluation only: creates the fictional demo company and its owner, and prints the company id
 * and a dev token to sign in with. With DATABASE_URL (the owner role) it seeds PostgreSQL; without it, the local
 * PGlite database under .data/. Never used in production (dev sign-in is refused there).
 */
const secret = process.env.DEV_AUTH_SECRET;
if (!secret || secret.length < 32) {
  console.error("Set DEV_AUTH_SECRET (32+ characters), the same value the API runs with.");
  process.exit(1);
}
let database: Database;
if (process.env.DATABASE_URL) {
  database = openPostgres(process.env.DATABASE_URL, { assumeRole: false, max: 1 });
} else {
  database = await openPglite(".data/pglite");
  await migrate(database);
}
const { tenantId, token } = await seedDemo(database, secret);
console.warn(`Company id: ${tenantId}\nDev token: ${token}`);
console.warn(`VITE_DEV_TENANT_ID=${tenantId}\nVITE_DEV_TOKEN=${token}`);
await database.close();
