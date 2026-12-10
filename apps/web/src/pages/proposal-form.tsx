import type { DesignDto } from "@spark/api-client";
import type { ProposalInput } from "@spark/domain";
import { Alert, Button, SelectField, TextField } from "@spark/ui";
import { useState, type FormEvent } from "react";
import { errorMessage, useApp } from "../lib/context";

/** Proposal inputs: the design (its investment sets the prices), the template, a discount and the validity. */
export function ProposalForm({
  designs,
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  designs: DesignDto[];
  initial?: ProposalInput;
  submitLabel: string;
  onSubmit: (input: ProposalInput) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useApp();
  const [designId, setDesignId] = useState(initial?.designId ?? designs[0]?.id ?? "");
  const [templateId, setTemplateId] = useState<"standard" | "short">(initial?.templateId ?? "standard");
  const [discount, setDiscount] = useState(
    initial?.discountPct ? String(Math.round(initial.discountPct * 1000) / 10) : "",
  );
  const [validity, setValidity] = useState(initial?.validityDays ? String(initial.validityDays) : "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    const d = discount.trim() === "" ? 0 : Number(discount.replace(",", "."));
    if (!Number.isFinite(d) || d < 0 || d > 50) next.discount = t.t("errors.invalid");
    const v = validity.trim() === "" ? undefined : Number(validity);
    if (v !== undefined && (!Number.isInteger(v) || v < 1 || v > 365)) next.validity = t.t("errors.invalid");
    if (!designId) next.design = t.t("errors.required");
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    setFailure(null);
    try {
      await onSubmit({
        designId,
        templateId,
        discountPct: d / 100,
        ...(v !== undefined ? { validityDays: v } : {}),
      });
    } catch (err) {
      setFailure(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="sp-form" onSubmit={submit} noValidate>
      <SelectField
        label={t.t("proposals.design")}
        value={designId}
        onChange={(e) => setDesignId(e.target.value)}
        error={errors.design}
        options={designs.map((d) => ({
          value: d.id,
          label: `${d.name}: ${t.number(d.summary.kwp, 1)} קוו"ט${d.summary.batteryKwh > 0 ? `, ${t.number(d.summary.batteryKwh, 0)} קוט"ש` : ""}`,
        }))}
      />
      <SelectField
        label={t.t("proposals.template")}
        value={templateId}
        onChange={(e) => setTemplateId(e.target.value as "standard" | "short")}
        options={(["standard", "short"] as const).map((k) => ({
          value: k,
          label: t.t(`proposals.template.${k}`),
        }))}
      />
      <div className="sp-form__row">
        <TextField
          label={t.t("proposals.discount")}
          hint={t.t("proposals.discountHint")}
          value={discount}
          onChange={(e) => setDiscount(e.target.value)}
          error={errors.discount}
          inputMode="decimal"
          dir="ltr"
        />
        <TextField
          label={t.t("proposals.validity")}
          hint={t.t("proposals.validityHint")}
          value={validity}
          onChange={(e) => setValidity(e.target.value)}
          error={errors.validity}
          inputMode="numeric"
          dir="ltr"
        />
      </div>
      {failure ? <Alert title={failure} /> : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="primary" busy={busy}>
          {submitLabel}
        </Button>
        <Button variant="quiet" onClick={onCancel}>
          {t.t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
