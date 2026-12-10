import { CompanySettings } from "@spark/domain";
import type { MessageKey } from "@spark/i18n";
import { Alert, Button, Loading, Section, TextField, useToast } from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { errorMessage, useApp } from "../lib/context";

type SettingsSection = keyof CompanySettings;
interface FieldDef {
  section: SettingsSection;
  key: string;
  label: MessageKey;
  /** Stored as a share (0.035), shown as a percentage (3.5). */
  pct?: boolean;
}

const GROUPS: { title: MessageKey; note?: MessageKey; fields: FieldDef[] }[] = [
  {
    title: "company.production",
    fields: [
      { section: "production", key: "yieldKwhPerKwp", label: "company.yield" },
      { section: "production", key: "pvDegradationAnnual", label: "company.pvDegradation", pct: true },
      { section: "production", key: "shapeExponent", label: "company.shape" },
      { section: "production", key: "m2PerKwp", label: "company.m2PerKwp" },
    ],
  },
  {
    title: "company.battery",
    fields: [
      { section: "battery", key: "depthOfDischarge", label: "company.dod", pct: true },
      { section: "battery", key: "chargeEfficiency", label: "company.chargeEff", pct: true },
      { section: "battery", key: "dischargeEfficiency", label: "company.dischargeEff", pct: true },
      { section: "battery", key: "cRate", label: "company.cRate" },
      { section: "battery", key: "degradationAnnual", label: "company.batteryDegradation", pct: true },
    ],
  },
  {
    title: "company.finance",
    fields: [
      { section: "finance", key: "horizonYears", label: "company.horizon" },
      { section: "finance", key: "discountRate", label: "company.discountRate", pct: true },
      { section: "finance", key: "cpiEscalation", label: "company.cpi", pct: true },
      { section: "finance", key: "retailEscalation", label: "company.retailEscalation", pct: true },
      { section: "finance", key: "opexPvPerKwp", label: "company.opexPv" },
      { section: "finance", key: "opexStoragePerKwh", label: "company.opexStorage" },
      { section: "finance", key: "opexFixed", label: "company.opexFixed" },
      { section: "finance", key: "insurance", label: "company.insurance" },
      { section: "finance", key: "inverterReplacementYear", label: "company.inverterYear" },
      { section: "finance", key: "inverterReplacementShare", label: "company.inverterShare", pct: true },
      { section: "finance", key: "batteryReplacementYear", label: "company.batteryYear" },
      { section: "finance", key: "batteryReplacementShare", label: "company.batteryShare", pct: true },
    ],
  },
  {
    title: "company.location",
    fields: [
      { section: "defaultLocation", key: "lat", label: "company.lat" },
      { section: "defaultLocation", key: "lon", label: "company.lon" },
    ],
  },
  {
    title: "company.holy",
    note: "company.holyNote",
    fields: [
      { section: "holy", key: "entryOffsetMinutes", label: "company.entry" },
      { section: "holy", key: "exitOffsetMinutes", label: "company.exit" },
    ],
  },
  {
    title: "company.proposals",
    fields: [
      { section: "proposals", key: "validityDays", label: "company.validity" },
      {
        section: "proposals",
        key: "discountApprovalThreshold",
        label: "company.discountThreshold",
        pct: true,
      },
    ],
  },
];

const id = (f: FieldDef) => `${f.section}.${f.key}`;
const show = (v: number, pct?: boolean) => String(pct ? Math.round(v * 100 * 1e6) / 1e6 : v);

function toDraft(s: CompanySettings): Record<string, string> {
  const out: Record<string, string> = {};
  for (const g of GROUPS)
    for (const f of g.fields) out[id(f)] = show((s[f.section] as Record<string, number>)[f.key]!, f.pct);
  return out;
}

/** The company's assumptions (D-14). Everyone can read them; owners and admins can change them. */
export function CompanySettingsSection({ canEdit }: { canEdit: boolean }) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ["company-settings"], queryFn: api.settings.company });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (settings.data) setDraft(toDraft(settings.data));
  }, [settings.data]);
  const save = useMutation({
    mutationFn: (s: CompanySettings) => api.settings.saveCompany(s),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["company-settings"] });
      toast.show(t.t("company.saved"));
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    const out: Record<string, Record<string, number>> = {};
    for (const g of GROUPS)
      for (const f of g.fields) {
        const raw = (draft[id(f)] ?? "").replace(/[,\s]/g, "");
        const n = raw === "" ? Number.NaN : Number(raw);
        (out[f.section] ??= {})[f.key] = f.pct ? n / 100 : n;
      }
    const parsed = CompanySettings.safeParse(out);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[i.path.join(".")] = t.t("errors.invalid");
      setErrors(next);
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  return (
    <Section title={t.t("company.title")}>
      <p className="sp-muted" style={{ marginBlockEnd: "var(--sp-space-4)" }}>
        {t.t("company.help")} {canEdit ? null : t.t("company.readOnly")}
      </p>
      {settings.isLoading ? <Loading label={t.t("common.loading")} /> : null}
      {settings.error ? <Alert title={errorMessage(t, settings.error)} /> : null}
      {settings.data ? (
        <form className="sp-form" onSubmit={submit} noValidate>
          {GROUPS.map((g) => (
            <fieldset key={g.title} className="settings-group" disabled={!canEdit}>
              <legend>{t.t(g.title)}</legend>
              {g.note ? <p className="sp-muted">{t.t(g.note)}</p> : null}
              <div className="settings-grid">
                {g.fields.map((f) => (
                  <TextField
                    key={id(f)}
                    label={t.t(f.label)}
                    value={draft[id(f)] ?? ""}
                    onChange={(e) => setDraft((d) => ({ ...d, [id(f)]: e.target.value }))}
                    error={errors[id(f)]}
                    inputMode="decimal"
                    dir="ltr"
                  />
                ))}
              </div>
            </fieldset>
          ))}
          {save.error ? <Alert title={errorMessage(t, save.error)} /> : null}
          {canEdit ? (
            <div className="sp-form__actions">
              <Button type="submit" variant="primary" busy={save.isPending}>
                {t.t("common.save")}
              </Button>
            </div>
          ) : null}
        </form>
      ) : null}
    </Section>
  );
}
