import { Alert, Button, TextField } from "@spark/ui";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { errorMessage, useApp } from "../lib/context";

/**
 * Sign-in. Production uses the company's identity provider (OIDC, ADR-0008) once it is chosen;
 * development accepts a company id and a dev token from `seed:dev`.
 */
export function LoginPage() {
  const { t, signIn, api } = useApp();
  const navigate = useNavigate();
  const [tenantId, setTenantId] = useState("");
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    signIn({ tenantId: tenantId.trim(), token: token.trim() });
    try {
      await api.me();
      navigate("/");
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="app-centered">
      <div className="sp-panel sp-stack">
        <h1>{t.t("login.title")}</h1>
        <p className="sp-muted">{t.t("login.oidcPending")}</p>
        <form className="sp-form" onSubmit={submit} noValidate>
          <p className="sp-muted">{t.t("login.devHelp")}</p>
          <TextField
            label={t.t("login.tenant")}
            value={tenantId}
            onChange={(e) => setTenantId(e.target.value)}
            dir="ltr"
            autoComplete="off"
            required
          />
          <TextField
            label={t.t("login.token")}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            dir="ltr"
            autoComplete="off"
            required
          />
          {error ? <Alert title={error} /> : null}
          <div className="sp-form__actions">
            <Button type="submit" variant="primary" busy={busy} disabled={!tenantId || !token}>
              {t.t("login.submit")}
            </Button>
          </div>
        </form>
      </div>
    </main>
  );
}
