import { isolate, type MessageKey } from "@spark/i18n";
import { Alert, Button, Loading, TextField } from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { errorMessage, useApp } from "../lib/context";
import { rememberCompany } from "../lib/oidc";
import { ProviderSignIn } from "./login";

/**
 * Joining a company by an invitation link (IAM-06). The person signs in first (the company's identity
 * provider in production; a dev token here), sees what they are invited to, and joins: the server checks that
 * the signed-in, verified email is the invited one.
 */
export function InvitePage() {
  const { token = "" } = useParams();
  const { t, session, signIn, api } = useApp();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [identityToken, setIdentityToken] = useState("");
  const config = useQuery({
    queryKey: ["auth-config"],
    queryFn: api.auth.config,
    staleTime: Infinity,
    retry: 1,
  });
  const preview = useQuery({
    queryKey: ["invitation", token, session?.token],
    queryFn: () => api.invitations.preview(token),
    enabled: !!session?.token,
    retry: false,
  });
  const join = useMutation({
    mutationFn: () => api.invitations.accept(token),
    onSuccess: (r) => {
      signIn({ ...session!, tenantId: r.tenantId });
      rememberCompany(r.tenantId);
      // nothing cached for another company may show in this one
      qc.clear();
      navigate("/");
    },
  });

  function submitSignIn(e: FormEvent) {
    e.preventDefault();
    // no company yet: the invitation decides which one
    signIn({ token: identityToken.trim(), tenantId: "" });
  }

  const p = preview.data;
  return (
    <main className="app-centered">
      <div className="sp-panel sp-stack">
        <h1>{t.t("invite.title")}</h1>
        {!session?.token && config.data?.mode === "oidc" ? (
          <>
            <p>{t.t("invite.signIn")}</p>
            <ProviderSignIn config={config.data} returnTo={`/invite/${token}`} />
          </>
        ) : null}
        {!session?.token && config.data?.mode === "dev" ? (
          <form className="sp-form" onSubmit={submitSignIn} noValidate>
            <p>{t.t("invite.signIn")}</p>
            <p className="sp-muted">{t.t("login.devHelp")}</p>
            <TextField
              label={t.t("login.token")}
              value={identityToken}
              onChange={(e) => setIdentityToken(e.target.value)}
              dir="ltr"
              autoComplete="off"
              required
            />
            <div className="sp-form__actions">
              <Button type="submit" variant="primary" disabled={!identityToken.trim()}>
                {t.t("invite.signInSubmit")}
              </Button>
            </div>
          </form>
        ) : null}
        {preview.isLoading ? <Loading label={t.t("common.loading")} /> : null}
        {preview.error ? <Alert title={errorMessage(t, preview.error)} /> : null}
        {p && p.status !== "open" ? (
          <Alert tone="warn" title={t.t(`invite.status.${p.status}` as MessageKey)} />
        ) : null}
        {p && p.status === "open" ? (
          <>
            <p>
              {t.t("invite.lead", {
                company: p.company ?? "",
                roles: p.roles.map((r) => t.t(`role.${r}` as MessageKey)).join(", "),
              })}
            </p>
            {p.email && p.expiresAt ? (
              <p className="sp-muted">
                {t.t("invite.forEmail", { email: isolate(p.email), date: t.date(p.expiresAt) })}
              </p>
            ) : null}
            {join.error ? <Alert title={errorMessage(t, join.error)} /> : null}
            <div className="sp-form__actions">
              <Button variant="primary" busy={join.isPending} onClick={() => join.mutate()}>
                {t.t("invite.join")}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </main>
  );
}
