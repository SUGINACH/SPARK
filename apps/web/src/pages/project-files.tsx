import { type FileDto, type IntakeLinkDto } from "@spark/api-client";
import { MAX_FILE_BYTES } from "@spark/domain";
import type { MessageKey } from "@spark/i18n";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Loading,
  Section,
  TableScroll,
  TextField,
  useToast,
  type BadgeTone,
} from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { saveBlob } from "../components/document-frame";
import { errorMessage, useApp } from "../lib/context";
import { MeterQuestions, meterQuestion, type MeterAnswers } from "../components/meter-questions";
import { makeThumbnail, toBase64 } from "../lib/files";

/** Accepted by the server: PDF, photos, and IEC meter exports. */
export const FILE_ACCEPT = ".pdf,.csv,.xlsx,.txt,image/jpeg,image/png,image/webp,image/heic,.heic";
/** The team may also add an EPW weather file of a typical year (E-09). */
const STAFF_FILE_ACCEPT = `${FILE_ACCEPT},.epw`;

export const sizeLabel = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export async function readUpload(file: File) {
  const [bytes, thumbnail] = await Promise.all([file.arrayBuffer(), makeThumbnail(file)]);
  return {
    name: file.name,
    base64: toBase64(new Uint8Array(bytes)),
    ...(thumbnail ? { thumbnail } : {}),
  };
}

const isMeterExport = (f: FileDto) => f.contentType === "text/csv" || f.name.toLowerCase().endsWith(".xlsx");

/** Files of a project (B-06): from the team, or sent by the customer from the data form. */
export function ProjectFiles({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [tooBig, setTooBig] = useState(false);
  const list = useQuery({ queryKey: ["files", projectId], queryFn: () => api.files.list(projectId) });
  const refresh = () => qc.invalidateQueries({ queryKey: ["files", projectId] });
  const upload = useMutation({
    mutationFn: async (file: File) => api.files.upload(projectId, await readUpload(file)),
    onSuccess: async () => {
      await refresh();
      toast.show(t.t("files.uploaded"));
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.files.remove(id),
    onSuccess: async () => {
      await refresh();
      toast.show(t.t("files.deleted"));
    },
  });
  const download = useMutation({
    mutationFn: async (f: FileDto) => saveBlob(await api.files.content(f.id), f.name),
  });
  const [choice, setChoice] = useState<{ id: string; answers: MeterAnswers } | null>(null);
  const importMeter = useMutation({
    mutationFn: (c: { id: string; answers: MeterAnswers }) => api.files.importMeter(c.id, c.answers),
    onSuccess: async () => {
      setChoice(null);
      await qc.invalidateQueries({ queryKey: ["load-profiles", projectId] });
      toast.show(t.t("files.imported"));
    },
  });
  const asking = meterQuestion(importMeter.error) !== null;
  const items = list.data?.items ?? [];

  return (
    <Section
      title={t.t("files.title")}
      action={
        canEdit ? (
          <Button variant="secondary" busy={upload.isPending} onClick={() => input.current?.click()}>
            {t.t("files.upload")}
          </Button>
        ) : undefined
      }
    >
      <input
        ref={input}
        type="file"
        accept={STAFF_FILE_ACCEPT}
        className="sp-visually-hidden"
        aria-label={t.t("files.upload")}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setTooBig(file.size > MAX_FILE_BYTES);
          if (file.size <= MAX_FILE_BYTES) upload.mutate(file);
        }}
      />
      {tooBig ? <Alert title={t.t("errors.code.FILE_TOO_LARGE")} /> : null}
      {upload.error ? <Alert title={errorMessage(t, upload.error)} /> : null}
      {remove.error ? <Alert title={errorMessage(t, remove.error)} /> : null}
      {asking && choice ? (
        <MeterQuestions
          error={importMeter.error}
          answers={choice.answers}
          onAnswer={(answers) => {
            const next = { id: choice.id, answers };
            setChoice(next);
            importMeter.mutate(next);
          }}
        />
      ) : importMeter.error ? (
        <Alert title={errorMessage(t, importMeter.error)} />
      ) : null}
      {list.isLoading ? <Loading label={t.t("common.loading")} /> : null}
      {list.data && items.length === 0 ? <EmptyState title={t.t("files.empty")} /> : null}
      {items.length > 0 ? (
        <TableScroll label={t.t("common.table", { name: t.t("files.title") })}>
          <table className="sp-table">
            <thead>
              <tr>
                <th scope="col">{t.t("files.col.name")}</th>
                <th scope="col">{t.t("files.col.size")}</th>
                <th scope="col">{t.t("files.col.added")}</th>
                <th scope="col">{t.t("common.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((f) => (
                <tr key={f.id}>
                  <td>
                    {f.hasThumbnail ? <FileThumb id={f.id} /> : null}
                    <Button variant="quiet" onClick={() => download.mutate(f)}>
                      {f.name}
                    </Button>{" "}
                    {f.origin === "portal" ? (
                      <Badge tone="estimate">{t.t("files.fromCustomer")}</Badge>
                    ) : null}
                  </td>
                  <td>
                    <bdi dir="ltr">{sizeLabel(f.sizeBytes)}</bdi>
                  </td>
                  <td>{t.date(f.createdAt)}</td>
                  <td>
                    <div className="sp-cluster">
                      {canEdit && isMeterExport(f) ? (
                        <Button
                          variant="quiet"
                          busy={importMeter.isPending && choice?.id === f.id}
                          onClick={() => {
                            const next = { id: f.id, answers: {} };
                            setChoice(next);
                            importMeter.mutate(next);
                          }}
                        >
                          {t.t("files.importMeter")}
                        </Button>
                      ) : null}
                      {canEdit ? (
                        <Button variant="quiet" onClick={() => remove.mutate(f.id)}>
                          {t.t("common.delete")}
                        </Button>
                      ) : null}
                    </div>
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

const LINK_TONE: Record<IntakeLinkDto["status"], BadgeTone> = {
  open: "neutral",
  submitted: "ok",
  expired: "warn",
  revoked: "warn",
};

/** Links to the customer's data form (Q-09): create, share, cancel, and read what came back. */
export function IntakeLinks({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const list = useQuery({
    queryKey: ["intake-links", projectId],
    queryFn: () => api.intakeLinks.list(projectId),
  });
  const mail = useQuery({ queryKey: ["email-status"], queryFn: api.email.status, staleTime: 300_000 });
  const [email, setEmail] = useState("");
  const [made, setMade] = useState<{ url: string; emailed: boolean } | null>(null);
  const create = useMutation({
    mutationFn: () => api.intakeLinks.create(projectId, email.trim() ? { email: email.trim() } : {}),
    onSuccess: async (r) => {
      setMade({ url: `${window.location.origin}${r.path}`, emailed: r.emailed });
      setEmail("");
      await qc.invalidateQueries({ queryKey: ["intake-links", projectId] });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.intakeLinks.revoke(id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["intake-links", projectId] });
      toast.show(t.t("intakeLinks.revoked"));
    },
  });
  const items = list.data?.items ?? [];

  return (
    <Section title={t.t("intakeLinks.title")}>
      <p className="sp-muted">{t.t("intakeLinks.lead")}</p>
      {canEdit ? (
        <div className="sp-form" style={{ marginBlockStart: "var(--sp-space-3)" }}>
          {mail.data?.enabled ? (
            <TextField
              label={t.t("intakeLinks.email")}
              optionalLabel={t.t("common.optional")}
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          ) : null}
          <div className="sp-cluster">
            <Button variant="secondary" busy={create.isPending} onClick={() => create.mutate()}>
              {t.t(email.trim() ? "intakeLinks.createAndSend" : "intakeLinks.create")}
            </Button>
          </div>
        </div>
      ) : null}
      {create.error ? <Alert title={errorMessage(t, create.error)} /> : null}
      {made ? (
        <div className="share-box" style={{ marginBlockStart: "var(--sp-space-3)" }}>
          <p>{t.t(made.emailed ? "intakeLinks.emailed" : "intakeLinks.ready")}</p>
          <p>
            <bdi dir="ltr" className="sp-num">
              {made.url}
            </bdi>
          </p>
          <div className="sp-cluster">
            <Button
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard?.writeText(made.url);
                toast.show(t.t("intakeLinks.copied"));
              }}
            >
              {t.t("intakeLinks.copy")}
            </Button>
            <a
              className="sp-button sp-button--secondary"
              href={`https://wa.me/?text=${encodeURIComponent(t.t("intakeLinks.whatsapp", { url: made.url }))}`}
              target="_blank"
              rel="noreferrer"
            >
              {t.t("intakeLinks.sendWhatsapp")}
            </a>
          </div>
        </div>
      ) : null}
      {revoke.error ? <Alert title={errorMessage(t, revoke.error)} /> : null}
      {items.length > 0 ? (
        <ul className="plain-list intake-links">
          {items.map((l) => (
            <li key={l.id}>
              <div className="sp-cluster">
                <Badge tone={LINK_TONE[l.status]}>
                  {t.t(`intakeLinks.status.${l.status}` as MessageKey)}
                </Badge>
                <span>
                  {t.t(l.submittedAt ? "intakeLinks.sentOn" : "intakeLinks.openUntil", {
                    date: t.date(l.submittedAt ?? l.expiresAt),
                    ref: l.reference,
                    files: l.files,
                  })}
                </span>
                {l.status === "open" && canEdit ? (
                  <Button variant="quiet" onClick={() => revoke.mutate(l.id)}>
                    {t.t("intakeLinks.revoke")}
                  </Button>
                ) : null}
              </div>
              {l.submission ? (
                <details>
                  <summary>{t.t("intakeLinks.whatWasSent")}</summary>
                  <dl className="intake-sent">
                    {l.submission.contact?.name ? (
                      <div>
                        <dt>{t.t("intake.contactName")}</dt>
                        <dd>{l.submission.contact.name}</dd>
                      </div>
                    ) : null}
                    {l.submission.contact?.phone ? (
                      <div>
                        <dt>{t.t("intake.phone")}</dt>
                        <dd>
                          <bdi dir="ltr">{l.submission.contact.phone}</bdi>
                        </dd>
                      </div>
                    ) : null}
                    {l.submission.contact?.email ? (
                      <div>
                        <dt>{t.t("intake.email")}</dt>
                        <dd>
                          <bdi dir="ltr">{l.submission.contact.email}</bdi>
                        </dd>
                      </div>
                    ) : null}
                    <div>
                      <dt>{t.t("intake.tariff")}</dt>
                      <dd>{t.t(`intake.tariff.${l.submission.tariff ?? "unknown"}` as MessageKey)}</dd>
                    </div>
                    <div>
                      <dt>{t.t("intake.meter")}</dt>
                      <dd>{t.t(`intake.meter.${l.submission.meter ?? "unknown"}` as MessageKey)}</dd>
                    </div>
                    {l.submission.notes ? (
                      <div>
                        <dt>{t.t("intake.notes")}</dt>
                        <dd>{l.submission.notes}</dd>
                      </div>
                    ) : null}
                  </dl>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  );
}

/** A photo's preview (B-06): fetched with the session, shown from memory, released when it leaves. */
function FileThumb({ id }: { id: string }) {
  const { api } = useApp();
  const blob = useQuery({
    queryKey: ["file-thumb", id],
    queryFn: () => api.files.thumbnail(id),
    staleTime: Infinity,
  });
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob.data) return;
    const u = URL.createObjectURL(blob.data);
    setUrl(u);
    return () => {
      URL.revokeObjectURL(u);
    };
  }, [blob.data]);
  return url ? <img className="file-thumb" src={url} alt="" width={48} height={48} /> : null;
}
