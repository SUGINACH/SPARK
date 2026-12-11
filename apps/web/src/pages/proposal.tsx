import { ApiError, type ProposalDetail } from "@spark/api-client";
import type { MessageKey } from "@spark/i18n";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  Figures,
  Loading,
  PageHeader,
  Section,
  TextAreaField,
  TextField,
  useToast,
  type BadgeTone,
} from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { DocumentFrame, saveBlob } from "../components/document-frame";
import { errorMessage, useApp } from "../lib/context";
import { ProposalForm } from "./proposal-form";

export const STATUS_TONE: Record<string, BadgeTone> = {
  draft: "neutral",
  pendingApproval: "warn",
  approved: "neutral",
  sent: "neutral",
  viewed: "neutral",
  signed: "ok",
  declined: "peak",
  superseded: "neutral",
};

export function ProposalPage() {
  const { id = "" } = useParams();
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const proposal = useQuery({ queryKey: ["proposal", id], queryFn: () => api.proposals.get(id) });
  const [revising, setRevising] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["proposal", id] });
    await qc.invalidateQueries({ queryKey: ["proposals"] });
  };
  const submit = useMutation({
    mutationFn: () => api.proposals.submit(id),
    onSuccess: async () => {
      await refresh();
      toast.show(t.t("proposals.submitted"));
    },
  });
  const approve = useMutation({
    mutationFn: () => api.proposals.approve(id),
    onSuccess: async () => {
      await refresh();
      toast.show(t.t("proposals.approved"));
    },
  });
  const share = useMutation({
    mutationFn: () => api.proposals.createLink(id),
    onSuccess: async (r) => {
      setLink(`${window.location.origin}${r.path}`);
      await refresh();
    },
  });
  const mail = useQuery({ queryKey: ["email-status"], queryFn: api.email.status, staleTime: 300_000 });
  const [emailing, setEmailing] = useState(false);
  const revoke = useMutation({
    mutationFn: (linkId: string) => api.proposals.revokeLink(id, linkId),
    onSuccess: async () => {
      await refresh();
      toast.show(t.t("proposals.revoked"));
    },
  });
  const pdf = useMutation({
    mutationFn: async (p: ProposalDetail) => {
      const blob = await api.proposals.pdf(p.id, p.current.id);
      saveBlob(blob, `proposal-${p.number}-v${p.current.version}.pdf`);
    },
  });

  if (proposal.isLoading) return <Loading label={t.t("common.loading")} />;
  if (proposal.error || !proposal.data) return <Alert title={errorMessage(t, proposal.error)} />;
  const p = proposal.data;
  const v = p.current;
  const can = (perm: string) => !!me.data?.permissions.includes(perm as never);
  const status = t.t(`proposals.status.${v.status}` as MessageKey);
  const pdfError =
    pdf.error instanceof ApiError && pdf.error.code === "PDF_UNAVAILABLE"
      ? t.t("proposals.pdfUnavailable")
      : pdf.error
        ? errorMessage(t, pdf.error)
        : null;

  return (
    <>
      <PageHeader
        title={t.t("proposals.heading", { number: p.number })}
        lead={t.t("proposals.forProject", { project: p.projectTitle ?? "", customer: p.customerName ?? "" })}
        action={
          <Button variant="secondary" busy={pdf.isPending} onClick={() => pdf.mutate(p)}>
            {t.t("proposals.pdf")}
          </Button>
        }
      />
      <p className="sp-cluster" style={{ marginBlockEnd: "var(--sp-space-5)" }}>
        <Link to={`/projects/${p.projectId}?tab=proposals`}>{p.projectTitle}</Link>
        <Badge tone={STATUS_TONE[v.status] ?? "neutral"}>{status}</Badge>
        <span className="sp-muted">{t.t("proposals.version", { n: String(v.version) })}</span>
        {v.expired ? <Badge tone="warn">{t.t("proposals.expired")}</Badge> : null}
      </p>
      {pdfError ? <Alert title={pdfError} /> : null}

      <Section title={t.t("proposals.status")}>
        <Figures
          items={[
            { label: t.t("proposals.total"), value: t.ils(v.pricing.totalInclVat) },
            ...(v.pricing.discountPct > 0
              ? [{ label: t.t("proposals.discount"), value: t.percent(v.pricing.discountPct, 1) }]
              : []),
            // with a bill of quantities, its own discounts count too
            ...(v.effectiveDiscountPct !== null && v.effectiveDiscountPct > v.pricing.discountPct + 1e-9
              ? [{ label: t.t("proposals.effectiveDiscount"), value: t.percent(v.effectiveDiscountPct, 1) }]
              : []),
            { label: t.t("proposals.validUntil"), value: t.date(`${v.validUntil}T12:00:00Z`) },
            { label: t.t("designs.npv"), value: t.ils(v.summary.npvIls) },
            {
              label: t.t("designs.payback"),
              value:
                v.summary.paybackYears === null
                  ? t.t("designs.none")
                  : t.t("designs.years", { n: t.number(v.summary.paybackYears, 1) }),
            },
          ]}
        />
        <Actions
          p={p}
          can={can}
          onSubmit={() => submit.mutate()}
          onApprove={() => approve.mutate()}
          onShare={() => share.mutate()}
          onEmail={mail.data?.enabled ? () => setEmailing(true) : undefined}
          onRevise={() => setRevising(true)}
          busy={{ submit: submit.isPending, approve: approve.isPending, share: share.isPending }}
        />
        {[submit.error, approve.error, share.error, revoke.error].map((e, i) =>
          e ? <Alert key={i} title={errorMessage(t, e)} /> : null,
        )}
        {link ? <ShareBox url={link} number={p.number} /> : null}
        <Dialog open={emailing} title={t.t("proposals.emailTitle")} onClose={() => setEmailing(false)}>
          {emailing ? (
            <EmailForm
              proposalId={p.id}
              initialEmail={p.customerEmail ?? ""}
              onSent={async (to, path) => {
                setEmailing(false);
                setLink(`${window.location.origin}${path}`);
                await refresh();
                toast.show(t.t("proposals.emailed", { email: to }));
              }}
              onClose={() => setEmailing(false)}
            />
          ) : null}
        </Dialog>
      </Section>

      <Section title={t.t("proposals.preview")}>
        <Preview proposalId={p.id} versionId={v.id} />
      </Section>

      <div className="split">
        <Section title={t.t("proposals.links")}>
          {p.links.length === 0 ? (
            <p className="sp-muted">—</p>
          ) : (
            <ul className="plain-list">
              {p.links.map((l) => (
                <li key={l.id} className="sp-cluster">
                  <span>{t.dateTime(l.createdAt)}</span>
                  <span className="sp-muted">
                    {l.revokedAt
                      ? t.t("proposals.linkRevoked")
                      : l.active
                        ? t.t("proposals.linkActive", { date: t.date(l.expiresAt) })
                        : t.t("proposals.linkExpired")}
                  </span>
                  {l.active && can("proposals:write") ? (
                    <Button
                      variant="quiet"
                      busy={revoke.isPending && revoke.variables === l.id}
                      onClick={() => revoke.mutate(l.id)}
                    >
                      {t.t("proposals.revoke")}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title={t.t("proposals.versions")}>
          <ul className="plain-list">
            {p.versions.map((x) => (
              <li key={x.id} className="sp-cluster">
                <span>{t.t("proposals.version", { n: String(x.version) })}</span>
                <Badge tone={STATUS_TONE[x.status] ?? "neutral"}>
                  {t.t(`proposals.status.${x.status}` as MessageKey)}
                </Badge>
                <span className="sp-muted">{t.ils(x.pricing.totalInclVat)}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <Section title={t.t("proposals.evidence")}>
        <p className="sp-muted">{t.t("proposals.evidenceHint")}</p>
        <ul className="timeline">
          {p.events.map((e) => (
            <li key={e.id}>
              <span className="sp-muted">{t.dateTime(e.occurredAt)}</span>
              <span>
                {t.t(`proposals.event.${e.kind}` as MessageKey)}
                {e.kind === "approved" && e.details.automatic ? ` (${t.t("proposals.event.automatic")})` : ""}
                {e.kind === "signed" && typeof e.details.name === "string" ? `: ${e.details.name}` : ""}
                {e.kind === "declined" && typeof e.details.reason === "string" ? `: ${e.details.reason}` : ""}
              </span>
              {e.ip || e.documentSha256 ? (
                <span className="sp-muted evidence">
                  {e.ip ? <bdi dir="ltr">{e.ip}</bdi> : null}
                  {e.userAgent ? <bdi dir="ltr">{e.userAgent.slice(0, 60)}</bdi> : null}
                  {e.documentSha256 ? (
                    <span>
                      {t.t("proposals.fingerprint")}: <bdi dir="ltr">{e.documentSha256.slice(0, 16)}</bdi>
                    </span>
                  ) : null}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </Section>

      <Dialog open={revising} title={t.t("proposals.newVersion")} onClose={() => setRevising(false)}>
        <p className="sp-muted">{t.t("proposals.newVersionHint")}</p>
        <RevisionForm
          p={p}
          onDone={async () => {
            setRevising(false);
            setLink(null);
            await refresh();
          }}
          onCancel={() => setRevising(false)}
        />
      </Dialog>
    </>
  );
}

function Actions({
  p,
  can,
  onSubmit,
  onApprove,
  onShare,
  onEmail,
  onRevise,
  busy,
}: {
  p: ProposalDetail;
  can: (perm: string) => boolean;
  onSubmit: () => void;
  onApprove: () => void;
  onShare: () => void;
  /** Present when the deployment sends email. */
  onEmail?: (() => void) | undefined;
  onRevise: () => void;
  busy: { submit: boolean; approve: boolean; share: boolean };
}) {
  const { t } = useApp();
  const s = p.current.status;
  const write = can("proposals:write");
  return (
    <div className="sp-stack" style={{ marginBlockStart: "var(--sp-space-4)" }}>
      {s === "pendingApproval" && !can("proposals:approve") ? (
        <p className="sp-muted">{t.t("proposals.waiting")}</p>
      ) : null}
      {s === "draft" && write ? <p className="sp-muted">{t.t("proposals.submitHint")}</p> : null}
      <div className="sp-cluster">
        {s === "draft" && write ? (
          <Button variant="primary" busy={busy.submit} onClick={onSubmit}>
            {t.t("proposals.submit")}
          </Button>
        ) : null}
        {s === "pendingApproval" && can("proposals:approve") ? (
          <Button variant="primary" busy={busy.approve} onClick={onApprove}>
            {t.t("proposals.approve")}
          </Button>
        ) : null}
        {["approved", "sent", "viewed"].includes(s) && write && !p.current.expired ? (
          <Button variant="primary" busy={busy.share} onClick={onShare}>
            {t.t("proposals.createLink")}
          </Button>
        ) : null}
        {["approved", "sent", "viewed"].includes(s) && write && !p.current.expired && onEmail ? (
          <Button variant="secondary" onClick={onEmail}>
            {t.t("proposals.email")}
          </Button>
        ) : null}
        {s !== "signed" && write ? (
          <Button variant="secondary" onClick={onRevise}>
            {t.t("proposals.newVersion")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** Emails a new share link to the customer, with an optional note (B-10). */
export function EmailForm({
  proposalId,
  initialEmail,
  onSent,
  onClose,
}: {
  proposalId: string;
  initialEmail: string;
  onSent: (to: string, path: string) => Promise<void>;
  onClose: () => void;
}) {
  const { api, t } = useApp();
  const [email, setEmail] = useState(initialEmail);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | undefined>();
  const send = useMutation({
    mutationFn: () =>
      api.proposals.createLink(proposalId, {
        email: email.trim(),
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    onSuccess: (r) => onSent(email.trim(), r.path),
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError(t.t("errors.email"));
      return;
    }
    setError(undefined);
    send.mutate();
  }
  return (
    <form className="sp-form" onSubmit={submit} noValidate>
      <p className="sp-muted">{t.t("proposals.emailLead")}</p>
      <TextField
        label={t.t("proposals.emailTo")}
        type="email"
        dir="ltr"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        error={error}
        autoComplete="off"
      />
      <TextAreaField
        label={t.t("proposals.emailNote")}
        optionalLabel={t.t("common.optional")}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={1000}
        rows={3}
      />
      {send.error ? <Alert title={errorMessage(t, send.error)} /> : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="primary" busy={send.isPending}>
          {t.t("proposals.emailSend")}
        </Button>
        <Button variant="quiet" onClick={onClose}>
          {t.t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

function ShareBox({ url, number }: { url: string; number: string }) {
  const { t } = useApp();
  const toast = useToast();
  const text = t.t("proposals.whatsappText", { number, url });
  return (
    <div className="share-box" role="status">
      <p>{t.t("proposals.linkReady")}</p>
      <div className="sp-cluster">
        <bdi dir="ltr" className="share-url">
          {url}
        </bdi>
        <Button
          variant="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              toast.show(t.t("proposals.copied"));
            } catch {
              /* clipboard unavailable: the link stays on screen to copy by hand */
            }
          }}
        >
          {t.t("proposals.copy")}
        </Button>
        <a
          className="sp-button sp-button--secondary"
          href={`https://wa.me/?text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t.t("proposals.whatsapp")}
        </a>
      </div>
    </div>
  );
}

function Preview({ proposalId, versionId }: { proposalId: string; versionId: string }) {
  const { api, t } = useApp();
  const doc = useQuery({
    queryKey: ["proposal-document", proposalId, versionId],
    queryFn: () => api.proposals.document(proposalId, versionId),
  });
  if (doc.isLoading) return <Loading label={t.t("common.loading")} />;
  if (doc.error || !doc.data) return <Alert title={errorMessage(t, doc.error)} />;
  return (
    <>
      <DocumentFrame html={doc.data.html} title={t.t("proposals.previewTitle")} />
      <p className="sp-muted" style={{ fontSize: "var(--sp-step--1)" }}>
        {t.t("proposals.fingerprint")}: <bdi dir="ltr">{doc.data.sha256.slice(0, 16)}</bdi>
      </p>
    </>
  );
}

function RevisionForm({
  p,
  onDone,
  onCancel,
}: {
  p: ProposalDetail;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const { api, t } = useApp();
  const toast = useToast();
  const designs = useQuery({
    queryKey: ["designs", p.projectId],
    queryFn: () => api.designs.list(p.projectId),
  });
  if (designs.isLoading) return <Loading label={t.t("common.loading")} />;
  if (designs.error || !designs.data) return <Alert title={errorMessage(t, designs.error)} />;
  return (
    <ProposalForm
      designs={designs.data.items}
      initial={p.current.input}
      submitLabel={t.t("proposals.newVersion")}
      onCancel={onCancel}
      onSubmit={async (input) => {
        const r = await api.proposals.newVersion(p.id, input);
        toast.show(t.t("proposals.versionCreated", { n: String(r.current.version) }));
        await onDone();
      }}
    />
  );
}
