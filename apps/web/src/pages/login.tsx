import { ApiError } from "@spark/api-client";
import { Alert, Button, Loading, TextField } from "@spark/ui";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { errorMessage, useApp } from "../lib/context";
import { beginSignIn, rememberCompany, safeReturnTo, type OidcConfig } from "../lib/oidc";

/**
 * Sign-in. Through the company's identity provider (OIDC with PKCE, F-02) when the server is set up for one;
 * in development, with a company id and a dev token from `seed:dev`.
 */
export function LoginPage() {
  const { t, api } = useApp();
  const location = useLocation();
  const returnTo = safeReturnTo((location.state as { from?: string } | null)?.from);
  const config = useQuery({
    queryKey: ["auth-config"],
    queryFn: api.auth.config,
    staleTime: Infinity,
    retry: 1,
  });

  return (
    <main className="app-centered">
      <div className="sp-panel sp-stack">
        <h1>{t.t("login.title")}</h1>
        {config.isLoading ? <Loading label={t.t("common.loading")} /> : null}
        {config.error ? (
          <>
            <Alert title={authError(t, config.error)} />
            <div className="sp-form__actions">
              <Button onClick={() => void config.refetch()}>{t.t("common.retry")}</Button>
            </div>
          </>
        ) : null}
        {config.data?.mode === "oidc" ? <ProviderSignIn config={config.data} returnTo={returnTo} /> : null}
        {config.data?.mode === "dev" ? <DevSignIn returnTo={returnTo} /> : null}
      </div>
    </main>
  );
}

/** One button: the provider's own page asks for the password and any second factor. */
export function ProviderSignIn({ config, returnTo }: { config: OidcConfig; returnTo: string }) {
  const { t } = useApp();
  const [busy, setBusy] = useState(false);
  return (
    <div className="sp-stack">
      <p>{t.t("login.oidcLead")}</p>
      <div className="sp-form__actions">
        <Button
          variant="primary"
          busy={busy}
          onClick={() => {
            setBusy(true);
            void beginSignIn(config, returnTo);
          }}
        >
          {t.t("login.oidc")}
        </Button>
      </div>
    </div>
  );
}

function DevSignIn({ returnTo }: { returnTo: string }) {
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
      rememberCompany(tenantId.trim());
      navigate(returnTo);
    } catch (err) {
      setError(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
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
  );
}

/** The sign-in's own failures in words; anything else as usual. */
export function authError(t: ReturnType<typeof useApp>["t"], error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "IDP_UNAVAILABLE") return t.t("auth.idpUnavailable");
    if (error.code === "SIGN_IN_FAILED" || error.code === "NO_ID_TOKEN") return t.t("auth.startAgain");
  }
  return errorMessage(t, error);
}
