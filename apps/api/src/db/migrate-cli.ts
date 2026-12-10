import { loadConfig } from "../config";
import { migrate } from "./database";
import { openPostgres } from "./postgres";

/** Applies pending migrations to DATABASE_URL (run with the owner role, not app_user). */
const config = loadConfig({
  ...process.env,
  AUTH_MODE: process.env.AUTH_MODE ?? "dev",
  DEV_AUTH_SECRET: process.env.DEV_AUTH_SECRET ?? "x".repeat(32),
});
if (!config.DATABASE_URL) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}
const database = openPostgres(config.DATABASE_URL, { assumeRole: false });
const ran = await migrate(database);
console.warn(ran.length ? `Applied: ${ran.join(", ")}` : "Nothing to apply.");
await database.close();
