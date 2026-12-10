import type { LoadProfileDto } from "@spark/api-client";
import { DesignInput, MeteringModel, PropertyType } from "@spark/domain";
import type { MessageKey } from "@spark/i18n";
import { Alert, Button, Checkbox, SelectField, TextField } from "@spark/ui";
import { useState, type FormEvent } from "react";
import { errorMessage, fieldErrors, useApp } from "../lib/context";

type Draft = {
  name: string;
  /** "annual", or the id of a saved meter file */
  source: string;
  annualKwh: string;
  propertyType: string;
  kwp: string;
  batteryKwh: string;
  metering: string;
  fitTrack: "staircase" | "accelerated";
  urbanPremium: boolean;
  holyBackup: boolean;
  capexPv: string;
  capexStorage: string;
  capexOther: string;
  loan: boolean;
  loanFraction: string;
  loanRate: string;
  loanYears: string;
};

const str = (v: number | undefined | null) => (v === undefined || v === null ? "" : String(v));
/** Accepts "1,250.5" and "1250.5"; empty → undefined. */
const num = (v: string): number | undefined => {
  const t = v.replace(/[,\s₪]/g, "");
  if (t === "") return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : Number.NaN;
};

function draftFrom(initial: DesignInput | undefined, name: string, profiles: LoadProfileDto[]): Draft {
  const load = initial?.load;
  return {
    name,
    source: load?.kind === "meter" ? load.profileId : !initial && profiles[0] ? profiles[0].id : "annual",
    annualKwh: load?.kind === "annual" ? str(load.annualKwh) : "",
    propertyType: load?.propertyType ?? "",
    kwp: str(initial?.system.kwp),
    batteryKwh: str(initial?.system.batteryKwh ?? 0),
    metering: initial?.metering ?? "selfConsumptionSurplus",
    fitTrack: initial?.fitTrack ?? "staircase",
    urbanPremium: initial?.urbanPremium ?? false,
    holyBackup: initial?.holyBackup ?? false,
    capexPv: str(initial?.capexExVat.pv),
    capexStorage: str(initial?.capexExVat.storage ?? 0),
    capexOther: str(initial?.capexExVat.other ?? 0),
    loan: !!initial?.loan,
    loanFraction: initial?.loan ? str(initial.loan.fraction * 100) : "",
    loanRate: initial?.loan ? str(initial.loan.rate * 100) : "",
    loanYears: initial?.loan ? str(initial.loan.years) : "",
  };
}

/** Design inputs. The server evaluates the design; the form only checks the shape (same schema as the API). */
export function DesignForm({
  initial,
  defaultName,
  profiles = [],
  onSubmit,
  onCancel,
}: {
  initial?: DesignInput;
  defaultName: string;
  /** Meter files saved on the project. */
  profiles?: LoadProfileDto[];
  onSubmit: (input: DesignInput) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useApp();
  const [d, setD] = useState<Draft>(() => draftFrom(initial, defaultName, profiles));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const pct = (v: string) => {
      const n = num(v);
      return n === undefined ? undefined : n / 100;
    };
    // without a battery the storage fields are hidden, and what they still hold must not be sent
    const battery = num(d.batteryKwh) ?? 0;
    const candidate = {
      name: d.name,
      load:
        d.source === "annual"
          ? { kind: "annual", annualKwh: num(d.annualKwh), propertyType: d.propertyType || undefined }
          : { kind: "meter", profileId: d.source, propertyType: d.propertyType || undefined },
      system: { kwp: num(d.kwp), batteryKwh: battery },
      metering: d.metering,
      fitTrack: d.fitTrack,
      urbanPremium: d.urbanPremium,
      holyBackup: d.holyBackup && battery > 0,
      capexExVat: {
        pv: num(d.capexPv),
        storage: battery > 0 ? (num(d.capexStorage) ?? 0) : 0,
        other: num(d.capexOther) ?? 0,
      },
      loan: d.loan ? { fraction: pct(d.loanFraction), rate: pct(d.loanRate), years: num(d.loanYears) } : null,
    };
    const parsed = DesignInput.safeParse(candidate);
    const next: Record<string, string> = {};
    if (!parsed.success) {
      for (const i of parsed.error.issues) {
        const key = i.path.join(".");
        next[key] =
          i.code === "invalid_type" || i.code === "invalid_value"
            ? t.t("errors.required")
            : t.t("errors.invalid");
      }
    } else if (
      (parsed.data.system.kwp > 0 && parsed.data.capexExVat.pv <= 0) ||
      parsed.data.system.kwp + parsed.data.system.batteryKwh <= 0
    ) {
      next["capexExVat.pv"] = t.t("errors.required");
    }
    setErrors(next);
    if (!parsed.success || Object.keys(next).length > 0) return;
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

  const hasBattery = (num(d.batteryKwh) ?? 0) > 0;
  return (
    <form className="sp-form" onSubmit={submit} noValidate>
      <TextField
        label={t.t("designs.name")}
        value={d.name}
        onChange={(e) => set("name", e.target.value)}
        error={errors.name}
      />
      {profiles.length > 0 ? (
        <SelectField
          label={t.t("designs.loadSource")}
          value={d.source}
          onChange={(e) => set("source", e.target.value)}
          options={[
            ...profiles.map((p) => ({
              value: p.id,
              label: t.t("designs.loadSource.meter", { name: p.name }),
            })),
            { value: "annual", label: t.t("designs.loadSource.annual") },
          ]}
        />
      ) : null}
      <div className="sp-form__row">
        {d.source === "annual" ? (
          <TextField
            label={t.t("designs.annualKwh")}
            value={d.annualKwh}
            onChange={(e) => set("annualKwh", e.target.value)}
            error={errors["load.annualKwh"]}
            inputMode="decimal"
            dir="ltr"
          />
        ) : null}
        <SelectField
          label={d.source === "annual" ? t.t("designs.propertyType") : t.t("designs.propertyTypeGaps")}
          value={d.propertyType}
          onChange={(e) => set("propertyType", e.target.value)}
          error={errors["load.propertyType"]}
          options={[
            { value: "", label: "—" },
            ...PropertyType.options.map((p) => ({ value: p, label: t.t(`propertyType.${p}` as MessageKey) })),
          ]}
        />
      </div>
      <div className="sp-form__row">
        <TextField
          label={t.t("designs.kwp")}
          value={d.kwp}
          onChange={(e) => set("kwp", e.target.value)}
          error={errors["system.kwp"]}
          inputMode="decimal"
          dir="ltr"
        />
        <TextField
          label={t.t("designs.batteryKwh")}
          hint={t.t("designs.batteryHint")}
          value={d.batteryKwh}
          onChange={(e) => set("batteryKwh", e.target.value)}
          error={errors["system.batteryKwh"]}
          inputMode="decimal"
          dir="ltr"
        />
      </div>
      <div className="sp-form__row">
        <SelectField
          label={t.t("designs.metering")}
          value={d.metering}
          onChange={(e) => set("metering", e.target.value)}
          options={MeteringModel.options.map((m) => ({
            value: m,
            label: t.t(`metering.${m}` as MessageKey),
          }))}
        />
        <SelectField
          label={t.t("designs.fitTrack")}
          value={d.fitTrack}
          onChange={(e) => set("fitTrack", e.target.value as Draft["fitTrack"])}
          options={(["staircase", "accelerated"] as const).map((k) => ({
            value: k,
            label: t.t(`designs.fitTrack.${k}`),
          }))}
        />
      </div>
      <Checkbox
        label={t.t("designs.urbanPremium")}
        checked={d.urbanPremium}
        onChange={(e) => set("urbanPremium", e.target.checked)}
      />
      {hasBattery ? (
        <Checkbox
          label={t.t("designs.holyBackup")}
          hint={t.t("designs.holyBackupHint")}
          checked={d.holyBackup}
          onChange={(e) => set("holyBackup", e.target.checked)}
        />
      ) : null}
      <div className="sp-form__row">
        <TextField
          label={t.t("designs.capexPv")}
          value={d.capexPv}
          onChange={(e) => set("capexPv", e.target.value)}
          error={errors["capexExVat.pv"]}
          inputMode="decimal"
          dir="ltr"
        />
        {hasBattery ? (
          <TextField
            label={t.t("designs.capexStorage")}
            value={d.capexStorage}
            onChange={(e) => set("capexStorage", e.target.value)}
            error={errors["capexExVat.storage"]}
            inputMode="decimal"
            dir="ltr"
          />
        ) : null}
      </div>
      <TextField
        label={t.t("designs.capexOther")}
        optionalLabel={t.t("common.optional")}
        value={d.capexOther}
        onChange={(e) => set("capexOther", e.target.value)}
        error={errors["capexExVat.other"]}
        inputMode="decimal"
        dir="ltr"
      />
      <Checkbox
        label={t.t("designs.loan")}
        checked={d.loan}
        onChange={(e) => set("loan", e.target.checked)}
      />
      {d.loan ? (
        <div className="sp-form__row">
          <TextField
            label={t.t("designs.loanFraction")}
            value={d.loanFraction}
            onChange={(e) => set("loanFraction", e.target.value)}
            error={errors["loan.fraction"]}
            inputMode="decimal"
            dir="ltr"
          />
          <TextField
            label={t.t("designs.loanRate")}
            value={d.loanRate}
            onChange={(e) => set("loanRate", e.target.value)}
            error={errors["loan.rate"]}
            inputMode="decimal"
            dir="ltr"
          />
          <TextField
            label={t.t("designs.loanYears")}
            value={d.loanYears}
            onChange={(e) => set("loanYears", e.target.value)}
            error={errors["loan.years"]}
            inputMode="numeric"
            dir="ltr"
          />
        </div>
      ) : null}
      {failure ? <Alert title={failure} /> : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="primary" busy={busy}>
          {busy ? t.t("designs.evaluating") : t.t("designs.evaluate")}
        </Button>
        <Button variant="quiet" onClick={onCancel}>
          {t.t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
