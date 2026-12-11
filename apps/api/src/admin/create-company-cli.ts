import { parseArgs } from "node:util";
import { openPostgres } from "../db/postgres";
import { createCompany } from "./create-company";

/**
 * Onboarding a company (H-07):
 *
 *   DATABASE_URL=postgres://spark_owner@… PUBLIC_APP_URL=https://app.example.com \
 *     node dist/create-company.mjs --name "שם החברה" --owner-email owner@example.com
 *
 * Prints the company id and the owner's invitation link (valid 7 days). Send the link to the owner yourself;
 * it is shown once and stored only as a hash.
 */
const { values } = parseArgs({
  options: { name: { type: "string" }, "owner-email": { type: "string" } },
  strict: true,
});
const url = process.env.DATABASE_URL;
if (!url || !values.name || !values["owner-email"]) {
  console.error(
    'Usage: DATABASE_URL=postgres://<owner role>@host/db [PUBLIC_APP_URL=https://app…] create-company --name "<company>" --owner-email <email>',
  );
  process.exit(2);
}
const database = openPostgres(url, { assumeRole: false, max: 1 });
try {
  const c = await createCompany(database, { name: values.name, ownerEmail: values["owner-email"] });
  const base = process.env.PUBLIC_APP_URL?.replace(/\/$/, "") ?? "";
  console.warn(`Company id: ${c.tenantId}`);
  console.warn(`Owner invitation for ${c.ownerEmail}, valid until ${c.expiresAt.toISOString()}:`);
  console.warn(`${base}/invite/${c.token}`);
} finally {
  await database.close();
}
