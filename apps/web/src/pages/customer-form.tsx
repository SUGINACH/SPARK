import { CustomerInput, CustomerKind } from "@spark/domain";
import type { MessageKey } from "@spark/i18n";
import { Alert, Button, Checkbox, SelectField, TextAreaField, TextField } from "@spark/ui";
import { useState, type FormEvent } from "react";
import { errorMessage, fieldErrors, fieldMessage, useApp } from "../lib/context";

type Draft = {
  kind: "individual" | "business" | "nonProfit";
  name: string;
  phone: string;
  email: string;
  address: string;
  locality: string;
  taxId: string;
  vatReclaim: boolean;
  notes: string;
};

const empty: Draft = {
  kind: "business",
  name: "",
  phone: "",
  email: "",
  address: "",
  locality: "",
  taxId: "",
  vatReclaim: true,
  notes: "",
};

/** Customer form, shared by "new" and "edit". Validates with the same schema as the server. */
export function CustomerForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: Partial<Draft>;
  submitLabel: string;
  onSubmit: (input: CustomerInput) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useApp();
  const [d, setD] = useState<Draft>({ ...empty, ...initial });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const input = {
      kind: d.kind,
      name: d.name,
      vatReclaim: d.vatReclaim,
      phone: d.phone || null,
      email: d.email || null,
      address: d.address || null,
      locality: d.locality || null,
      taxId: d.taxId || null,
      notes: d.notes || null,
    };
    const parsed = CustomerInput.safeParse(input);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues)
        next[String(i.path[0])] = fieldMessage(
          t,
          String(i.path[0]),
          i.path[0] === "name" ? "too_small" : i.code,
        );
      setErrors(next);
      return;
    }
    setErrors({});
    setBusy(true);
    setFailure(null);
    try {
      await onSubmit(parsed.data);
    } catch (err) {
      setErrors(fieldErrors(err, t));
      setFailure(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="sp-form" onSubmit={submit} noValidate>
      <TextField
        label={t.t("customers.field.name")}
        value={d.name}
        onChange={(e) => set("name", e.target.value)}
        error={errors.name}
        autoFocus
      />
      <SelectField
        label={t.t("customers.field.kind")}
        value={d.kind}
        onChange={(e) => {
          const kind = e.target.value as Draft["kind"];
          // a business usually reclaims VAT; individuals and non-profits do not (V-05, V-37)
          setD((x) => ({ ...x, kind, vatReclaim: kind === "business" }));
        }}
        options={CustomerKind.options.map((k) => ({
          value: k,
          label: t.t(`customers.kind.${k}` as MessageKey),
        }))}
      />
      <Checkbox
        label={t.t("customers.field.vatReclaim")}
        hint={t.t("customers.field.vatReclaimHelp")}
        checked={d.vatReclaim}
        onChange={(e) => set("vatReclaim", e.target.checked)}
      />
      <div className="sp-form__row">
        <TextField
          label={t.t("customers.field.phone")}
          optionalLabel={t.t("common.optional")}
          value={d.phone}
          onChange={(e) => set("phone", e.target.value)}
          error={errors.phone}
          inputMode="tel"
          dir="ltr"
        />
        <TextField
          label={t.t("customers.field.email")}
          optionalLabel={t.t("common.optional")}
          value={d.email}
          onChange={(e) => set("email", e.target.value)}
          error={errors.email}
          inputMode="email"
          dir="ltr"
        />
      </div>
      <div className="sp-form__row">
        <TextField
          label={t.t("customers.field.address")}
          optionalLabel={t.t("common.optional")}
          value={d.address}
          onChange={(e) => set("address", e.target.value)}
        />
        <TextField
          label={t.t("customers.field.locality")}
          optionalLabel={t.t("common.optional")}
          value={d.locality}
          onChange={(e) => set("locality", e.target.value)}
        />
      </div>
      <TextField
        label={t.t("customers.field.taxId")}
        optionalLabel={t.t("common.optional")}
        value={d.taxId}
        onChange={(e) => set("taxId", e.target.value)}
        dir="ltr"
      />
      <TextAreaField
        label={t.t("customers.field.notes")}
        optionalLabel={t.t("common.optional")}
        value={d.notes}
        onChange={(e) => set("notes", e.target.value)}
      />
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
