import { migrate } from "../db/database";
import { openPglite } from "../db/pglite";
import { seedDemo } from "./demo";

/**
 * Local development only: creates a fictional company and an owner in the local PGlite database and prints
 * the values the web app needs (company id and a dev token). Never used in production.
 */
const secret = process.env.DEV_AUTH_SECRET;
if (!secret || secret.length < 32) {
  console.error("Set DEV_AUTH_SECRET (32+ characters), the same value the API runs with.");
  process.exit(1);
}
const database = await openPglite(".data/pglite");
await migrate(database);
const { tenantId, token } = await seedDemo(database, secret);
console.warn(`VITE_DEV_TENANT_ID=${tenantId}\nVITE_DEV_TOKEN=${token}`);
await database.close();
