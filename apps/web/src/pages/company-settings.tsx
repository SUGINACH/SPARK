import { CompanySettings, contrastOnWhite } from "@spark/domain";
import type { MessageKey } from "@spark/i18n";
import { Alert, Button, Loading, Section, SelectField, TextField, useToast } from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorMessage, useApp } from "../lib/context";

type SettingsSection = keyof CompanySettings;
interface FieldDef {
  section: SettingsSection;
  key: string;
  label: MessageKey;
  /** Stored as a share (0.035), shown as a percentage (3.5). */
  pct?: boolean;
  /** Empty means "not set" (null). */
  nullable?: boolean;
  /** A choice rather than a number: the values and their labels. */
  options?: { value: string; label: MessageKey }[];
}

const GROUPS: { title: MessageKey; note?: MessageKey; fields: FieldDef[] }[] = [
  {
    title: "company.production",
    fields: [
      { section: "production", key: "yieldKwhPerKwp", label: "company.yield" },
      { section: "production", key: "pvDegradationAnnual", label: "company.pvDegradation", pct: true },
      { section: "production", key: "shapeExponent", label: "company.shape" },
      { section: "production", key: "m2PerKwp", label: "company.m2PerKwp" },
      { section: "production", key: "systemLosses", label: "company.systemLosses", pct: true },
      { section: "production", key: "noctC", label: "company.noct" },
      { section: "production", key: "tempCoeffPerC", label: "company.tempCoeff", pct: true },
      { section: "production", key: "albedo", label: "company.albedo", pct: true },
      { section: "production", key: "defaultTiltDeg", label: "company.defaultTilt" },
      { section: "production", key: "defaultAzimuthDeg", label: "company.defaultAzimuth" },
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
      { section: "holy", key: "backupMargin", label: "company.backupMargin", pct: true },
    ],
  },
  {
    title: "company.privacy",
    note: "company.privacyNote",
    fields: [
      { section: "privacy", key: "loadProfileMonths", label: "company.retentionMonths", nullable: true },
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
      {
        section: "proposals",
        key: "signatureOtp",
        label: "company.signatureOtp",
        options: [
          { value: "off", label: "company.signatureOtp.off" },
          { value: "email", label: "company.signatureOtp.email" },
        ],
      },
    ],
  },
];

const id = (f: FieldDef) => `${f.section}.${f.key}`;
const show = (v: number, pct?: boolean) => String(pct ? Math.round(v * 100 * 1e6) / 1e6 : v);

function toDraft(s: CompanySettings): Record<string, string> {
  const out: Record<string, string> = {};
  for (const g of GROUPS)
    for (const f of g.fields) {
      const v = (s[f.section] as Record<string, number | string | null>)[f.key];
      out[id(f)] = v === null || v === undefined ? "" : typeof v === "string" ? v : show(v, f.pct);
    }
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
    if (!settings.data) return;
    // Start from what is stored: the company details and branding are edited in their own section and are
    // replaced together with the assumptions (PUT), so they must travel unchanged.
    const out = structuredClone(settings.data) as unknown as Record<string, Record<string, unknown>>;
    for (const g of GROUPS)
      for (const f of g.fields) {
        if (f.options) {
          (out[f.section] ??= {})[f.key] = draft[id(f)];
          continue;
        }
        const raw = (draft[id(f)] ?? "").replace(/[,\s]/g, "");
        const n = raw === "" ? Number.NaN : Number(raw);
        (out[f.section] ??= {})[f.key] = raw === "" && f.nullable ? null : f.pct ? n / 100 : n;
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
                {g.fields.map((f) =>
                  f.options ? (
                    <SelectField
                      key={id(f)}
                      label={t.t(f.label)}
                      value={draft[id(f)] ?? ""}
                      onChange={(e) => setDraft((d) => ({ ...d, [id(f)]: e.target.value }))}
                      error={errors[id(f)]}
                      options={f.options.map((o) => ({ value: o.value, label: t.t(o.label) }))}
                    />
                  ) : (
                    <TextField
                      key={id(f)}
                      label={t.t(f.label)}
                      value={draft[id(f)] ?? ""}
                      onChange={(e) => setDraft((d) => ({ ...d, [id(f)]: e.target.value }))}
                      error={errors[id(f)]}
                      inputMode="decimal"
                      dir="ltr"
                    />
                  ),
                )}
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

type Profile = CompanySettings["profile"];
const PROFILE_FIELDS: { key: keyof Profile; label: MessageKey; dir?: "ltr" }[] = [
  { key: "legalName", label: "brand.legalName" },
  { key: "businessId", label: "brand.businessId", dir: "ltr" },
  { key: "address", label: "brand.address" },
  { key: "phone", label: "brand.phone", dir: "ltr" },
  { key: "email", label: "brand.email", dir: "ltr" },
  { key: "website", label: "brand.website", dir: "ltr" },
  { key: "accessibilityContact", label: "brand.accessibilityContact" },
  { key: "accessibilityPhone", label: "brand.accessibilityPhone", dir: "ltr" },
  { key: "accessibilityEmail", label: "brand.accessibilityEmail", dir: "ltr" },
];
const LOGO_MAX_BYTES = 200 * 1024;

/** The company's details and brand on its proposals (any company: nothing is built in). */
export function CompanyProfileSection({ canEdit }: { canEdit: boolean }) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ["company-settings"], queryFn: api.settings.company });
  const [profile, setProfile] = useState<Record<string, string>>({});
  const [accent, setAccent] = useState("#14243a");
  const [logo, setLogo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!settings.data) return;
    const p = settings.data.profile;
    setProfile(Object.fromEntries(PROFILE_FIELDS.map((f) => [f.key, p[f.key] ?? ""])));
    setAccent(settings.data.branding.accent);
    setLogo(settings.data.branding.logoDataUrl ?? null);
  }, [settings.data]);
  const save = useMutation({
    mutationFn: (s: CompanySettings) => api.settings.saveCompany(s),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["company-settings"] });
      toast.show(t.t("brand.saved"));
    },
  });
  const tooLight = contrastOnWhite(accent) < 4.5;

  async function pickLogo(f: File) {
    setError(null);
    if (!["image/png", "image/jpeg"].includes(f.type)) return setError(t.t("brand.logoType"));
    if (f.size > LOGO_MAX_BYTES) return setError(t.t("brand.logoTooBig"));
    const data = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(f);
    });
    setLogo(data);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!settings.data || tooLight) return;
    const next = {
      ...settings.data,
      profile: Object.fromEntries(PROFILE_FIELDS.map((f) => [f.key, profile[f.key]?.trim() || null])),
      branding: { accent, logoDataUrl: logo },
    };
    const parsed = CompanySettings.safeParse(next);
    if (!parsed.success) return setError(t.t("errors.validation"));
    setError(null);
    save.mutate(parsed.data);
  }

  return (
    <Section title={t.t("brand.title")}>
      <p className="sp-muted" style={{ marginBlockEnd: "var(--sp-space-4)" }}>
        {t.t("brand.help")} {canEdit ? null : t.t("company.readOnly")}
      </p>
      {settings.data ? (
        <form className="sp-form" onSubmit={submit} noValidate>
          <fieldset className="settings-group" disabled={!canEdit}>
            <legend>{t.t("brand.title")}</legend>
            <div className="settings-grid">
              {PROFILE_FIELDS.map((f) => (
                <TextField
                  key={f.key}
                  label={t.t(f.label)}
                  optionalLabel={t.t("common.optional")}
                  value={profile[f.key] ?? ""}
                  onChange={(e) => setProfile((p) => ({ ...p, [f.key]: e.target.value }))}
                  {...(f.dir ? { dir: f.dir } : {})}
                />
              ))}
            </div>
            <div className="settings-grid">
              <div className="sp-field">
                <label className="sp-field__label" htmlFor="brand-accent">
                  {t.t("brand.accent")}
                </label>
                <span className="sp-field__hint">{t.t("brand.accentHint")}</span>
                <span className="sp-cluster">
                  <input
                    id="brand-accent"
                    type="color"
                    value={accent}
                    onChange={(e) => setAccent(e.target.value)}
                    className="color-input"
                  />
                  <bdi dir="ltr" className="sp-num">
                    {accent}
                  </bdi>
                  <span style={{ color: accent, fontWeight: 600 }}>{t.t("brand.title")}</span>
                </span>
                {tooLight ? <span className="sp-field__error">{t.t("brand.accentTooLight")}</span> : null}
              </div>
              <div className="sp-field">
                <span className="sp-field__label">{t.t("brand.logo")}</span>
                <span className="sp-field__hint">{t.t("brand.logoHint")}</span>
                {logo ? <img src={logo} alt={t.t("brand.logo")} className="logo-preview" /> : null}
                <span className="sp-cluster">
                  <Button variant="secondary" onClick={() => file.current?.click()}>
                    {t.t("brand.logoChoose")}
                  </Button>
                  {logo ? (
                    <Button variant="quiet" onClick={() => setLogo(null)}>
                      {t.t("brand.logoRemove")}
                    </Button>
                  ) : null}
                </span>
                <input
                  ref={file}
                  type="file"
                  accept="image/png,image/jpeg"
                  className="sp-visually-hidden"
                  aria-label={t.t("brand.logoChoose")}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void pickLogo(f);
                  }}
                />
              </div>
            </div>
          </fieldset>
          {error ? <Alert title={error} /> : null}
          {save.error ? <Alert title={errorMessage(t, save.error)} /> : null}
          {canEdit ? (
            <div className="sp-form__actions">
              <Button type="submit" variant="primary" busy={save.isPending} disabled={tooLight}>
                {t.t("common.save")}
              </Button>
            </div>
          ) : null}
        </form>
      ) : null}
    </Section>
  );
}
