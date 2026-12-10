import type { Tx } from "../db/database";
import { auditLog } from "../db/schema";
import type { Principal } from "../http/route";

/** Fields that must never be written to the audit log in clear text. */
const REDACT = new Set(["notes"]);

/** Before/after of the fields that changed (values of redacted fields are not stored). */
export function diff(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  for (const k of keys) {
    if (k === "updatedAt" || k === "createdAt" || k === "tenantId") continue;
    const a = before?.[k] ?? null;
    const b = after?.[k] ?? null;
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    out[k] = REDACT.has(k) ? { changed: true } : { from: a, to: b };
  }
  return out;
}

/** Appends an audit record in the same transaction as the change (B-03). */
export async function audit(
  tx: Tx,
  principal: Principal,
  requestId: string,
  action: string,
  entity: string,
  entityId: string | null,
  changes: Record<string, unknown> | null,
): Promise<void> {
  await tx.insert(auditLog).values({
    tenantId: principal.tenantId,
    actorUserId: principal.userId,
    requestId,
    action,
    entity,
    entityId,
    changes,
  });
}

/** An audit record for a change made without a signed-in user (e.g. a customer signing in the portal). */
export async function auditSystem(
  tx: Tx,
  tenantId: string,
  requestId: string,
  action: string,
  entity: string,
  entityId: string | null,
  changes: Record<string, unknown> | null,
): Promise<void> {
  await tx
    .insert(auditLog)
    .values({ tenantId, actorUserId: null, requestId, action, entity, entityId, changes });
}
