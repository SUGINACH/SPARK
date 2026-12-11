import { Alert, Button, Dialog, Section, TextField, useToast } from "@spark/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { safeFileName, saveBlob } from "../components/document-frame";
import { errorMessage, useApp } from "../lib/context";

/**
 * Privacy (H-04): a customer's personal data, exported on an access request or erased on request; and, for
 * the company, its retention policy and the export of everything it holds.
 */

/** On the customer's page, for those who manage privacy. */
export function CustomerPrivacy({ customer }: { customer: { id: string; name: string } }) {
  const { api, t } = useApp();
  const [erasing, setErasing] = useState(false);
  const exported = useMutation({
    mutationFn: async () =>
      saveBlob(
        await api.privacy.personalData(customer.id),
        safeFileName(`${customer.name} - מידע אישי`, "json"),
      ),
  });
  return (
    <Section title={t.t("privacy.title")}>
      <p className="sp-muted">{t.t("privacy.lead")}</p>
      <div className="sp-cluster" style={{ marginBlockStart: "var(--sp-space-4)" }}>
        <Button variant="secondary" busy={exported.isPending} onClick={() => exported.mutate()}>
          {t.t("privacy.export")}
        </Button>
        <Button variant="danger" onClick={() => setErasing(true)}>
          {t.t("privacy.erase")}
        </Button>
      </div>
      {exported.error ? <Alert title={errorMessage(t, exported.error)} /> : null}
      <Dialog open={erasing} title={t.t("privacy.eraseTitle")} onClose={() => setErasing(false)}>
        {erasing ? <EraseForm customer={customer} onClose={() => setErasing(false)} /> : null}
      </Dialog>
    </Section>
  );
}

/** Erasing is final, so the name is typed to confirm it, and the dialog says what stays. */
function EraseForm({ customer, onClose }: { customer: { id: string; name: string }; onClose: () => void }) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | undefined>();
  const erase = useMutation({
    mutationFn: () => api.privacy.erase(customer.id),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: ["customers"] });
      onClose();
      toast.show(r.signedKept > 0 ? t.t("privacy.erasedKept", { n: r.signedKept }) : t.t("privacy.erased"));
      void navigate("/customers");
    },
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    if (typed.trim() !== customer.name.trim()) {
      setError(t.t("privacy.nameMismatch"));
      return;
    }
    setError(undefined);
    erase.mutate();
  }
  return (
    <form className="sp-form" onSubmit={submit} noValidate>
      <p>{t.t("privacy.eraseWhat")}</p>
      <p>{t.t("privacy.eraseKeeps")}</p>
      <TextField
        label={t.t("privacy.typeName", { name: customer.name })}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        error={error}
        autoComplete="off"
      />
      {erase.error ? <Alert title={errorMessage(t, erase.error)} /> : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="danger" busy={erase.isPending}>
          {t.t("privacy.eraseConfirm")}
        </Button>
        <Button variant="quiet" onClick={onClose}>
          {t.t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

/** In settings: apply the retention policy now, and export everything the company holds. */
export function CompanyPrivacySection({ canManage, canExport }: { canManage: boolean; canExport: boolean }) {
  const { api, t } = useApp();
  const toast = useToast();
  const sweep = useMutation({
    mutationFn: () => api.privacy.runRetention(),
    onSuccess: (r) =>
      toast.show(r.months === null ? t.t("privacy.noRetention") : t.t("privacy.swept", { n: r.removed })),
  });
  const exported = useMutation({
    mutationFn: async () => saveBlob(await api.privacy.companyExport(), "company-export.zip"),
  });
  if (!canManage && !canExport) return null;
  return (
    <Section title={t.t("privacy.companyTitle")}>
      <p className="sp-muted">{t.t("privacy.companyLead")}</p>
      <div className="sp-cluster" style={{ marginBlockStart: "var(--sp-space-4)" }}>
        {canManage ? (
          <Button variant="secondary" busy={sweep.isPending} onClick={() => sweep.mutate()}>
            {t.t("privacy.runRetention")}
          </Button>
        ) : null}
        {canExport ? (
          <Button variant="secondary" busy={exported.isPending} onClick={() => exported.mutate()}>
            {t.t("privacy.companyExport")}
          </Button>
        ) : null}
      </div>
      {sweep.error ? <Alert title={errorMessage(t, sweep.error)} /> : null}
      {exported.error ? <Alert title={errorMessage(t, exported.error)} /> : null}
    </Section>
  );
}
