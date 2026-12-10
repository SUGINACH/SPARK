import { migrate } from "./database";
import { openPostgres } from "./postgres";

/**
 * Applies pending migrations to DATABASE_URL. Run it with the owner role (spark_owner), not the API's role.
 * It needs nothing but the database URL, so it runs the same way in every environment.
 */
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}
const database = openPostgres(url, { assumeRole: false, max: 1 });
try {
  const ran = await migrate(database);
  console.warn(ran.length ? `Applied: ${ran.join(", ")}` : "Nothing to apply.");
} finally {
  await database.close();
}
