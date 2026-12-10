import { mintDevToken } from "../auth/tokens";
import type { Database } from "../db/database";

/** The fictional company every local and end-to-end environment starts with. */
export const DEMO_COMPANY = "חברת הדגמה (בדויה)";

/**
 * Creates (or reuses) the fictional demo company and its owner, and mints a dev token for that owner.
 * Development and end-to-end tests only: production identities come from the company's OIDC provider.
 */
export async function seedDemo(
  database: Database,
  secret: string,
): Promise<{ tenantId: string; token: string }> {
  const existing = await database.queryRaw<{ id: string }>("select id from tenants where name = $1", [
    DEMO_COMPANY,
  ]);
  const tenantId =
    existing[0]?.id ??
    (
      await database.queryRaw<{ id: string }>("insert into tenants (name) values ($1) returning id", [
        DEMO_COMPANY,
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
  return { tenantId, token };
}
