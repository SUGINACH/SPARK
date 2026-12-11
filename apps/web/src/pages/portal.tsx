import { ApiError } from "@spark/api-client";
import { Alert, Button, Checkbox, Dialog, Loading, TextAreaField, TextField } from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent, type PointerEvent } from "react";
import { Link, useParams } from "react-router";
import { DocumentFrame, saveBlob } from "../components/document-frame";
import { CompanyBranded } from "../components/company-brand";
import { errorMessage, useApp } from "../lib/context";

/**
 * The customer's view of a proposal (Q-09, Q-10): no sign-in; the link token is the key. The document is shown
 * as the company sent it, and the customer can sign or decline it.
 */
export function PortalPage() {
  const { token = "" } = useParams();
  const { api, t } = useApp();
  const qc = useQueryClient();
  const portal = useQuery({
    queryKey: ["portal", token],
    queryFn: () => api.portal.get(token),
    retry: false,
  });
  const [declining, setDeclining] = useState(false);
  const pdf = useMutation({
    mutationFn: async () =>
      saveBlob(await api.portal.pdf(token), `proposal-${portal.data?.number ?? ""}.pdf`),
  });

  if (portal.isLoading) {
    return (
      <main className="portal">
        <Loading label={t.t("portal.loading")} />
      </main>
    );
  }
  if (portal.error || !portal.data) {
    const notFound =
      portal.error instanceof ApiError && (portal.error.status === 404 || portal.error.status === 400);
    return (
      <main className="portal">
        <Alert title={notFound ? t.t("portal.notFound") : errorMessage(t, portal.error)} />
      </main>
    );
  }
  const d = portal.data;
  const open = (d.status === "sent" || d.status === "viewed") && !d.expired;

  return (
    <CompanyBranded
      className="portal"
      accent={d.branding?.accent}
      logoDataUrl={d.branding?.logoDataUrl}
      companyName={d.companyName}
    >
      <header className="portal__head">
        <p className="portal__company">{t.t("portal.from", { company: d.companyName })}</p>
        <h1>{t.t("portal.title", { number: d.number })}</h1>
        <Button variant="secondary" busy={pdf.isPending} onClick={() => pdf.mutate()}>
          {t.t("portal.pdf")}
        </Button>
      </header>
      {pdf.error ? <Alert title={errorMessage(t, pdf.error)} /> : null}

      <DocumentFrame html={d.html} title={t.t("proposals.previewTitle")} />

      <section className="portal__panel" aria-labelledby="portal-sign">
        <h2 id="portal-sign">{t.t("portal.signTitle")}</h2>
        {d.signed ? (
          <Alert
            tone="info"
            title={t.t("portal.signedAt", { name: d.signed.name, date: t.dateTime(d.signed.at) })}
          >
            <p className="sp-muted">{t.t("portal.fingerprint", { hash: d.documentSha256.slice(0, 16) })}</p>
          </Alert>
        ) : d.status === "declined" ? (
          <Alert tone="info" title={t.t("portal.declined")} />
        ) : d.expired ? (
          <Alert
            tone="warn"
            title={t.t("portal.expired", {
              date: t.date(`${d.validUntil}T12:00:00Z`),
              company: d.companyName,
            })}
          />
        ) : open ? (
          <>
            <SignForm
              token={token}
              otp={d.signatureOtp === "email" ? { to: d.otpTo } : null}
              onSigned={() => qc.invalidateQueries({ queryKey: ["portal", token] })}
            />
            <p className="sp-muted portal__legal">{t.t("portal.legal")}</p>
            <Button variant="quiet" onClick={() => setDeclining(true)}>
              {t.t("portal.decline")}
            </Button>
          </>
        ) : (
          <Alert tone="info" title={t.t("portal.closed")} />
        )}
      </section>

      <Dialog open={declining} title={t.t("portal.decline")} onClose={() => setDeclining(false)}>
        <DeclineForm
          token={token}
          onDone={async () => {
            setDeclining(false);
            await qc.invalidateQueries({ queryKey: ["portal", token] });
          }}
          onCancel={() => setDeclining(false)}
        />
      </Dialog>
      <footer className="portal__foot">
        <Link to={`/p/${token}/accessibility`}>{t.t("a11y.title")}</Link>
      </footer>
    </CompanyBranded>
  );
}

function SignForm({
  token,
  otp,
  onSigned,
}: {
  token: string;
  /** When the company asks for a code by email (Q-08): where it goes, or null to ask for an address. */
  otp: { to: string | null } | null;
  onSigned: () => void;
}) {
  const { api, t } = useApp();
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  const [drawn, setDrawn] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ name?: string; consent?: string; code?: string }>({});
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const send = useMutation({
    mutationFn: () => api.portal.requestOtp(token, otp?.to ? undefined : email.trim()),
  });
  const sign = useMutation({
    mutationFn: () =>
      api.portal.sign(token, {
        name: name.trim(),
        consent: true,
        ...(drawn ? { signaturePng: drawn } : {}),
        ...(otp ? { otp: code.trim() } : {}),
      }),
    onSuccess: onSigned,
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    const next: typeof errors = {};
    if (name.trim().length < 2) next.name = t.t("errors.required");
    if (!consent) next.consent = t.t("errors.required");
    if (otp && !/^\d{6}$/.test(code.trim())) next.code = t.t("portal.otpCodeInvalid");
    setErrors(next);
    if (Object.keys(next).length === 0) sign.mutate();
  }
  return (
    <form className="sp-form" onSubmit={submit} noValidate>
      <TextField
        label={t.t("portal.name")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={errors.name}
        autoComplete="name"
      />
      <SignaturePad onChange={setDrawn} />
      <Checkbox
        label={t.t("portal.consent")}
        checked={consent}
        onChange={(e) => setConsent(e.target.checked)}
      />
      {errors.consent ? <p className="sp-field__error">{errors.consent}</p> : null}
      {otp ? (
        <fieldset className="estimate-days">
          <legend>{t.t("portal.otpTitle")}</legend>
          <p className="sp-muted">
            {otp.to ? t.t("portal.otpLead", { to: otp.to }) : t.t("portal.otpLeadNoEmail")}
          </p>
          {!otp.to ? (
            <TextField
              label={t.t("portal.otpEmail")}
              type="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
          ) : null}
          <div className="sp-cluster">
            <Button variant="secondary" busy={send.isPending} onClick={() => send.mutate()}>
              {t.t(send.isSuccess ? "portal.otpResend" : "portal.otpSend")}
            </Button>
          </div>
          {send.isSuccess ? <p role="status">{t.t("portal.otpSent", { to: send.data.sentTo })}</p> : null}
          {send.error ? <Alert title={errorMessage(t, send.error)} /> : null}
          <TextField
            label={t.t("portal.otpCode")}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            error={errors.code}
            inputMode="numeric"
            autoComplete="one-time-code"
            dir="ltr"
          />
        </fieldset>
      ) : null}
      {sign.error ? <Alert title={errorMessage(t, sign.error)} /> : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="primary" busy={sign.isPending}>
          {sign.isPending ? t.t("portal.signing") : t.t("portal.sign")}
        </Button>
      </div>
    </form>
  );
}

/** Optional hand-drawn signature (pointer events: finger, pen or mouse). The typed name is the signature itself. */
function SignaturePad({ onChange }: { onChange: (png: string | null) => void }) {
  const { t } = useApp();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);
  const point = (e: PointerEvent<HTMLCanvasElement>) => {
    const c = canvas.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * c.width) / r.width, y: ((e.clientY - r.top) * c.height) / r.height };
  };
  const start = (e: PointerEvent<HTMLCanvasElement>) => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    drawing.current = true;
    canvas.current!.setPointerCapture(e.pointerId);
    const p = point(e);
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#14243a";
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const p = point(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };
  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    setEmpty(false);
    onChange(canvas.current?.toDataURL("image/png") ?? null);
  };
  const clear = () => {
    const c = canvas.current;
    c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
    setEmpty(true);
    onChange(null);
  };
  return (
    <div className="sp-field">
      <span className="sp-field__label">
        {t.t("portal.signature")} <span className="sp-muted">({t.t("common.optional")})</span>
      </span>
      <span className="sp-field__hint">{t.t("portal.signatureHint")}</span>
      <canvas
        ref={canvas}
        className="signature-pad"
        width={600}
        height={180}
        role="img"
        aria-label={t.t("portal.signatureLabel")}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      />
      {!empty ? (
        <div>
          <Button variant="quiet" onClick={clear}>
            {t.t("portal.clear")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function DeclineForm({
  token,
  onDone,
  onCancel,
}: {
  token: string;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const { api, t } = useApp();
  const [reason, setReason] = useState("");
  const decline = useMutation({
    mutationFn: () => api.portal.decline(token, reason.trim() || undefined),
    onSuccess: onDone,
  });
  return (
    <form
      className="sp-form"
      onSubmit={(e) => {
        e.preventDefault();
        decline.mutate();
      }}
    >
      <TextAreaField
        label={t.t("portal.declineReason")}
        optionalLabel={t.t("common.optional")}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      {decline.error ? <Alert title={errorMessage(t, decline.error)} /> : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="danger" busy={decline.isPending}>
          {t.t("portal.declineConfirm")}
        </Button>
        <Button variant="quiet" onClick={onCancel}>
          {t.t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
