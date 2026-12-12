import type { SheetConnection, SheetSyncSummary } from "@spark/api-client";
import { ApiError } from "@spark/api-client";
import type { MessageKey } from "@spark/i18n";
import { Alert, Button, Checkbox, Loading, Section, SelectField, TextField, useToast } from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { errorMessage, useApp } from "../lib/context";

/**
 * The company's Google Sheet (apps/sheet-script): connect with the sheet's user, sync both ways, and a
 * sample project to see the way through. The password signs in once; the server keeps a device token.
 */

const SHEET_URL = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;
const TABLES = ["customers", "projects", "designs", "proposals", "activities", "items", "settings"] as const;
type Translator = ReturnType<typeof useApp>["t"];

/** "2 לקוחות, 3 פרויקטים" from the counts that are not zero. */
function counts(t: Translator, by: Record<string, { created: number; updated: number; deleted?: number }>) {
  return TABLES.flatMap((table) => {
    const c = by[table];
    const n = c ? c.created + c.updated + (c.deleted ?? 0) : 0;
    return n > 0 ? [`${t.t(`sheets.table.${table}` as MessageKey)}: ${t.number(n)}`] : [];
  }).join(", ");
}

function skipText(t: Translator, s: SheetSyncSummary["skipped"][number]): string {
  const k = `sheets.skip.${s.code}` as MessageKey;
  const text = t.t(k, { detail: s.detail ?? "" });
  return text === k ? t.t("sheets.skip.other", { code: s.code }) : text;
}

export function SyncSummaryView({ summary }: { summary: SheetSyncSummary }) {
  const { t } = useApp();
  const pulled = counts(t, summary.pulled);
  const pushed = counts(t, summary.pushed);
  return (
    <div className="sheet-summary">
      <p>
        {t.t("sheets.summary.pulled")}: {pulled || t.t("sheets.summary.none")}
      </p>
      <p>
        {t.t("sheets.summary.pushed")}: {pushed || t.t("sheets.summary.none")}
      </p>
      {summary.notes > 0 ? <p>{t.t("sheets.summary.notes", { n: summary.notes })}</p> : null}
      {summary.conflicts.length > 0 ? (
        <p>{t.t("sheets.summary.conflicts", { n: summary.conflicts.length })}</p>
      ) : null}
      {summary.deletedInSheet > 0 ? (
        <p>{t.t("sheets.summary.deleted", { n: summary.deletedInSheet })}</p>
      ) : null}
      {summary.skipped.length > 0 ? (
        <details>
          <summary>{t.t("sheets.summary.skipped", { n: summary.skipped.length })}</summary>
          <ul>
            {summary.skipped.map((s, i) => (
              <li key={`${s.table}-${s.id}-${i}`}>
                {t.t(`sheets.table.${s.table}` as MessageKey)}: {skipText(t, s)}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

function ConnectForm({ onDone }: { onDone: () => void }) {
  const { api, t } = useApp();
  const qc = useQueryClient();
  const [form, setForm] = useState({
    url: "",
    username: "",
    password: "",
    kind: "business" as "individual" | "business" | "nonProfit",
    vat: false,
  });
  const [tried, setTried] = useState(false);
  const urlError =
    tried && !SHEET_URL.test(form.url.trim()) ? t.t("errors.code.SHEET_URL_INVALID") : undefined;
  const connect = useMutation({
    mutationFn: () =>
      api.sheets.connect({
        url: form.url.trim(),
        username: form.username.trim(),
        password: form.password,
        defaultCustomerKind: form.kind,
        defaultVatReclaim: form.vat,
      }),
    onSuccess: (r) => {
      qc.setQueryData(["sheets"], r);
      setForm((f) => ({ ...f, password: "" }));
      onDone();
    },
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!SHEET_URL.test(form.url.trim()) || !form.username.trim() || !form.password) return;
    connect.mutate();
  }
  return (
    <form className="sp-form" onSubmit={submit} noValidate>
      <TextField
        label={t.t("sheets.url")}
        hint={t.t("sheets.urlHint")}
        value={form.url}
        onChange={(e) => setForm({ ...form, url: e.target.value })}
        error={urlError}
        dir="ltr"
        inputMode="url"
        autoComplete="off"
      />
      <div className="sp-form__row">
        <TextField
          label={t.t("sheets.username")}
          value={form.username}
          onChange={(e) => setForm({ ...form, username: e.target.value })}
          error={tried && !form.username.trim() ? t.t("errors.required") : undefined}
          autoComplete="username"
        />
        <TextField
          label={t.t("sheets.password")}
          hint={t.t("sheets.passwordHint")}
          type="password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          error={tried && !form.password ? t.t("errors.required") : undefined}
          autoComplete="current-password"
        />
      </div>
      <div className="sp-form__row">
        <SelectField
          label={t.t("sheets.defaultKind")}
          hint={t.t("sheets.defaultKindHint")}
          value={form.kind}
          onChange={(e) => setForm({ ...form, kind: e.target.value as typeof form.kind })}
          options={(["individual", "business", "nonProfit"] as const).map((k) => ({
            value: k,
            label: t.t(`customers.kind.${k}`),
          }))}
        />
      </div>
      <Checkbox
        label={t.t("sheets.defaultVat")}
        checked={form.vat}
        onChange={(e) => setForm({ ...form, vat: e.target.checked })}
      />
      {connect.error ? <Alert title={errorMessage(t, connect.error)} /> : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="primary" busy={connect.isPending}>
          {t.t("sheets.connect")}
        </Button>
      </div>
    </form>
  );
}

/** Settings → the company's Google Sheet. Owners and admins. */
export function SheetSection({ canManage }: { canManage: boolean }) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const connection = useQuery({ queryKey: ["sheets"], queryFn: api.sheets.get, enabled: canManage });
  const [reconnecting, setReconnecting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [tested, setTested] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["sheets"] });
  const afterSync = async () => {
    await refresh();
    // what came from the sheet shows everywhere
    await Promise.all(
      ["customers", "projects", "catalog"].map((k) => qc.invalidateQueries({ queryKey: [k] })),
    );
  };
  const sync = useMutation({
    mutationFn: api.sheets.sync,
    onSuccess: async () => {
      await afterSync();
      toast.show(t.t("sheets.synced"));
    },
  });
  const sample = useMutation({
    mutationFn: api.sheets.sample,
    onSuccess: async () => {
      await afterSync();
      toast.show(t.t("sheets.sampleDone"));
    },
  });
  const test = useMutation({
    mutationFn: api.sheets.test,
    onSuccess: (r) =>
      setTested(
        t.t("sheets.testOk", {
          version: r.version,
          username: r.username,
          role: t.t(`sheets.role.${r.role}`),
        }),
      ),
  });
  const disconnect = useMutation({
    mutationFn: api.sheets.disconnect,
    onSuccess: async () => {
      setConfirming(false);
      await refresh();
      toast.show(t.t("sheets.disconnected"));
    },
  });
  if (!canManage) return null;
  const c: SheetConnection | undefined = connection.data;
  const failure = sync.error ?? sample.error ?? test.error;
  const signInAgain = failure instanceof ApiError && failure.code === "SHEET_SIGN_IN_AGAIN";
  return (
    <Section title={t.t("sheets.title")}>
      <p className="sp-muted">{t.t("sheets.lead")}</p>
      {connection.isLoading ? <Loading label={t.t("common.loading")} /> : null}
      {connection.error ? <Alert title={errorMessage(t, connection.error)} /> : null}
      {c && !c.available ? <p className="sp-muted">{t.t("errors.code.SHEETS_NOT_CONFIGURED")}</p> : null}
      {c && c.available && !c.connected ? (
        <ConnectForm onDone={() => toast.show(t.t("sheets.connectedToast"))} />
      ) : null}
      {c && c.connected ? (
        <div className="sheet-status">
          <p>
            {t.t("sheets.connected", { username: c.username })}{" "}
            <bdi dir="ltr" className="sheet-url">
              {c.url}
            </bdi>
          </p>
          <p className="sp-muted">
            {c.lastSync ? t.t("sheets.lastSync", { when: t.dateTime(c.lastSync.at) }) : t.t("sheets.never")}
          </p>
          {c.lastSync ? <SyncSummaryView summary={c.lastSync} /> : null}
          {tested ? <Alert tone="info" title={tested} /> : null}
          {failure ? <Alert title={errorMessage(t, failure)} /> : null}
          {disconnect.error ? <Alert title={errorMessage(t, disconnect.error)} /> : null}
          <div className="sp-cluster">
            <Button
              variant="primary"
              busy={sync.isPending}
              disabled={sample.isPending}
              onClick={() => sync.mutate()}
            >
              {t.t("sheets.sync")}
            </Button>
            <Button busy={test.isPending} onClick={() => test.mutate()}>
              {t.t("sheets.test")}
            </Button>
            <Button busy={sample.isPending} disabled={sync.isPending} onClick={() => sample.mutate()}>
              {t.t("sheets.sample")}
            </Button>
            <Button
              variant="quiet"
              onClick={() => setReconnecting(!reconnecting)}
              aria-expanded={reconnecting}
            >
              {t.t("sheets.reconnect")}
            </Button>
            <Button variant="quiet" onClick={() => setConfirming(true)}>
              {t.t("sheets.disconnect")}
            </Button>
          </div>
          {confirming ? (
            <div className="sp-cluster" role="group" aria-label={t.t("sheets.disconnect")}>
              <p>{t.t("sheets.confirmDisconnect")}</p>
              <Button variant="danger" busy={disconnect.isPending} onClick={() => disconnect.mutate()}>
                {t.t("sheets.disconnect")}
              </Button>
              <Button variant="quiet" onClick={() => setConfirming(false)}>
                {t.t("common.cancel")}
              </Button>
            </div>
          ) : null}
          {reconnecting || signInAgain ? (
            <ConnectForm
              onDone={() => {
                setReconnecting(false);
                sync.reset();
                sample.reset();
                toast.show(t.t("sheets.connectedToast"));
              }}
            />
          ) : null}
        </div>
      ) : null}
    </Section>
  );
}
