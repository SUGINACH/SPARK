import { eq } from "drizzle-orm";
import type { Tx } from "../db/database";
import { tenants } from "../db/schema";
import { loadCompanySettings } from "../modules/settings/routes";

/** How a company appears in its emails: its legal name (or account name), reply-to address and colour. */
export async function companyForMail(t: Tx, tenantId: string) {
  const settings = await loadCompanySettings(t, tenantId);
  const [row] = await t.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, tenantId));
  return {
    name: settings.profile.legalName || row?.name || "",
    replyTo: settings.profile.email ?? null,
    accent: settings.branding.accent,
    logoDataUrl: settings.branding.logoDataUrl ?? null,
  };
}
