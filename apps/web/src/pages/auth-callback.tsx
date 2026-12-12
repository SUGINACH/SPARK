import { Alert, Loading } from "@spark/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useApp } from "../lib/context";
import { callbackUrl, lastCompany, rememberCompany, takePendingSignIn } from "../lib/oidc";
import { authError } from "./login";

/**
 * Back from the identity provider (F-02): checks that this browser started the sign-in, has the API exchange
 * the code, and opens the company the person worked in last (or their first). An invitation link that sent
 * them to sign in gets them back to it.
 */
export function AuthCallbackPage() {
  const { t, api, signIn } = useApp();
  const navigate = useNavigate();
  const { search } = useLocation();
  const qc = useQueryClient();
  const [problem, setProblem] = useState<string | null>(null);
  const [noCompany, setNoCompany] = useState(false);
  // the code works once: the exchange must not run twice
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(search);
    const providerError = params.get("error");
    const pending = takePendingSignIn(params.get("state"));
    const code = params.get("code");
    if (providerError) {
      setProblem(t.t("auth.providerError", { error: providerError.slice(0, 64) }));
      return;
    }
    if (!pending || !code) {
      setProblem(t.t("auth.startAgain"));
      return;
    }
    void (async () => {
      try {
        const r = await api.auth.token({
          code,
          codeVerifier: pending.verifier,
          redirectUri: callbackUrl(),
          nonce: pending.nonce,
        });
        const session = {
          token: r.idToken,
          tenantId: "",
          provider: "oidc" as const,
          refreshToken: r.refreshToken,
          expiresAt: r.expiresAt,
        };
        signIn(session);
        qc.clear();
        if (pending.returnTo.startsWith("/invite/")) {
          navigate(pending.returnTo, { replace: true });
          return;
        }
        const { items } = await api.companies();
        const chosen = items.find((c) => c.tenantId === lastCompany()) ?? items[0];
        if (!chosen) {
          setNoCompany(true);
          return;
        }
        rememberCompany(chosen.tenantId);
        signIn({ ...session, tenantId: chosen.tenantId });
        navigate(pending.returnTo, { replace: true });
      } catch (err) {
        setProblem(authError(t, err));
      }
    })();
  }, [api, navigate, qc, search, signIn, t]);

  return (
    <main className="app-centered">
      <div className="sp-panel sp-stack">
        <h1>{t.t("login.title")}</h1>
        {problem ? (
          <>
            <Alert title={problem} />
            <p>
              <Link to="/login">{t.t("auth.backToLogin")}</Link>
            </p>
          </>
        ) : noCompany ? (
          <Alert tone="info" title={t.t("auth.noCompany")} />
        ) : (
          <Loading label={t.t("auth.signingIn")} />
        )}
      </div>
    </main>
  );
}
