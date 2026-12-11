import { randomBytes } from "node:crypto";
import { INVITATION_DAYS, InvitationInput } from "@spark/domain";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "../db/database";
import { auditLog, invitations, tenants } from "../db/schema";
import { sha256 } from "../util/hash";

const CompanyName = z.string().trim().min(1).max(200);

export interface NewCompany {
  tenantId: string;
  ownerEmail: string;
  /** The invitation's secret: shown once, stored only as its hash. */
  token: string;
  expiresAt: Date;
}

/**
 * A new company and an invitation for its first owner (onboarding, H-07). The person signs in with the
 * company's identity provider using that email, opens the link and accepts, and is the owner from then on:
 * they invite the rest of the team themselves. Run by the operator as the owner role (the one migrations run
 * as), never by a request. Everything happens in one transaction; the audit log records it.
 */
export async function createCompany(
  database: Database,
  input: { name: string; ownerEmail: string },
): Promise<NewCompany> {
  const name = CompanyName.parse(input.name);
  const ownerEmail = InvitationInput.shape.email.parse(input.ownerEmail);
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + INVITATION_DAYS * 24 * 3600 * 1000);
  return database.db.transaction(async (tx) => {
    const [tenant] = await tx.insert(tenants).values({ name, settings: {} }).returning({ id: tenants.id });
    const tenantId = tenant!.id;
    // the rest is the company's own data, under its row-level security like any request
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
    if (database.assumeRole) await tx.execute(sql`set local role app_user`);
    const [invitation] = await tx
      .insert(invitations)
      .values({ tenantId, email: ownerEmail, roles: ["owner"], tokenSha256: sha256(token), expiresAt })
      .returning({ id: invitations.id });
    await tx.insert(auditLog).values({
      tenantId,
      action: "create",
      entity: "tenant",
      entityId: tenantId,
      changes: { name: { from: null, to: name }, ownerInvitation: { from: null, to: invitation!.id } },
    });
    return { tenantId, ownerEmail, token, expiresAt };
  });
}
