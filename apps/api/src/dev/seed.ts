import { mintDevToken } from "../auth/tokens";
import { migrate } from "../db/database";
import { openPglite } from "../db/pglite";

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
const existing = await database.queryRaw<{ id: string }>("select id from tenants where name = $1", [
  "חברת הדגמה (בדויה)",
]);
const tenantId =
  existing[0]?.id ??
  (
    await database.queryRaw<{ id: string }>("insert into tenants (name) values ($1) returning id", [
      "חברת הדגמה (בדויה)",
    ])
  )[0]!.id;
const user = await database.queryRaw<{ id: string }>(
  "insert into users (external_id, email, display_name) values ('dev-owner', 'owner@example.test', 'משתמש הדגמה') on conflict (external_id) do update set email = excluded.email returning id",
);
await database.queryRaw(
  "insert into memberships (tenant_id, user_id, roles) values ($1, $2, '{owner}') on conflict (tenant_id, user_id) do nothing",
  [tenantId, user[0]!.id],
);
const token = await mintDevToken(secret, { subject: "dev-owner", name: "משתמש הדגמה" }, "30d");
console.warn(`VITE_DEV_TENANT_ID=${tenantId}\nVITE_DEV_TOKEN=${token}`);
await database.close();
