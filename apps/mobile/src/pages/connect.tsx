import { Alert, Button, Checkbox, TextField } from "@spark/ui";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { problem, useField } from "../field";
import { SHEET_URL } from "../sheet";

/** Signing the phone in to the company's sheet. The password goes to the sheet only, once. */
export function ConnectPage() {
  const { t, connect, saved } = useField();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    url: saved?.url ?? "",
    username: saved?.username ?? "",
    password: "",
    deviceName: t.t("field.connect.deviceDefault"),
    remember: true,
  });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const urlOk = SHEET_URL.test(form.url.trim());

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!urlOk || !form.username.trim() || !form.password) return;
    setBusy(true);
    setFailure(null);
    try {
      await connect(form);
      navigate("/", { replace: true });
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="fa-main fa-connect">
      <img className="fa-logo" src="./icon-192.png" alt="" width={96} height={96} />
      <h1>{t.t("field.connect.title")}</h1>
      <p className="sp-muted">{t.t("field.connect.lead")}</p>
      <form className="sp-form" onSubmit={submit} noValidate>
        <TextField
          label={t.t("field.connect.url")}
          hint={t.t("field.connect.urlHint")}
          value={form.url}
          onChange={(e) => setForm({ ...form, url: e.target.value })}
          error={tried && !urlOk ? t.t("field.connect.urlInvalid") : undefined}
          dir="ltr"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="off"
        />
        <TextField
          label={t.t("field.connect.username")}
          value={form.username}
          onChange={(e) => setForm({ ...form, username: e.target.value })}
          error={tried && !form.username.trim() ? t.t("errors.required") : undefined}
          autoComplete="username"
          autoCapitalize="off"
        />
        <TextField
          label={t.t("field.connect.password")}
          type="password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          error={tried && !form.password ? t.t("errors.required") : undefined}
          autoComplete="current-password"
        />
        <Checkbox
          label={t.t("field.connect.remember")}
          hint={t.t("field.connect.rememberHint")}
          checked={form.remember}
          onChange={(e) => setForm({ ...form, remember: e.target.checked })}
        />
        {form.remember ? (
          <TextField
            label={t.t("field.connect.deviceName")}
            hint={t.t("field.connect.deviceNameHint")}
            value={form.deviceName}
            onChange={(e) => setForm({ ...form, deviceName: e.target.value })}
            maxLength={100}
          />
        ) : null}
        {failure ? <Alert title={problem(t, failure)} /> : null}
        <Button type="submit" variant="primary" busy={busy}>
          {t.t("field.connect.submit")}
        </Button>
      </form>
    </main>
  );
}
