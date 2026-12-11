import type { OutboxItem } from "@spark/api-client";
import type { MessageKey } from "@spark/i18n";
import { Alert, Badge, Loading, Section, TableScroll, type BadgeTone } from "@spark/ui";
import { useQuery } from "@tanstack/react-query";
import { errorMessage, useApp } from "../lib/context";

const TONE: Record<OutboxItem["status"], BadgeTone> = {
  queued: "neutral",
  sending: "estimate",
  sent: "ok",
  failed: "danger",
};

/** Outgoing email (B-10): whether this deployment sends mail, and what it sent lately. */
export function MailboxSection({ canView }: { canView: boolean }) {
  const { api, t } = useApp();
  const status = useQuery({ queryKey: ["email-status"], queryFn: api.email.status, staleTime: 300_000 });
  const enabled = !!status.data?.enabled;
  const outbox = useQuery({
    queryKey: ["email-outbox"],
    queryFn: api.email.outbox,
    enabled: canView && enabled,
  });
  if (!canView) return null;
  return (
    <Section title={t.t("mailbox.title")}>
      {status.isLoading ? <Loading label={t.t("common.loading")} /> : null}
      {status.error ? <Alert title={errorMessage(t, status.error)} /> : null}
      {status.data ? <p className="sp-muted">{t.t(enabled ? "mailbox.on" : "mailbox.off")}</p> : null}
      {outbox.error ? <Alert title={errorMessage(t, outbox.error)} /> : null}
      {outbox.data && outbox.data.items.length === 0 ? (
        <p className="sp-muted">{t.t("mailbox.empty")}</p>
      ) : null}
      {outbox.data && outbox.data.items.length > 0 ? (
        <TableScroll label={t.t("common.table", { name: t.t("mailbox.title") })}>
          <table className="sp-table">
            <thead>
              <tr>
                <th scope="col">{t.t("mailbox.col.when")}</th>
                <th scope="col">{t.t("mailbox.col.to")}</th>
                <th scope="col">{t.t("mailbox.col.subject")}</th>
                <th scope="col">{t.t("mailbox.col.status")}</th>
              </tr>
            </thead>
            <tbody>
              {outbox.data.items.map((m) => (
                <tr key={m.id}>
                  <td>{t.dateTime(m.sentAt ?? m.createdAt)}</td>
                  <td>
                    <bdi dir="ltr">{m.to}</bdi>
                  </td>
                  <td>{m.subject}</td>
                  <td>
                    <Badge tone={TONE[m.status]}>{t.t(`mailbox.status.${m.status}` as MessageKey)}</Badge>
                    {m.status === "failed" && m.lastError ? (
                      <span className="sp-muted"> {m.lastError}</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : null}
    </Section>
  );
}
