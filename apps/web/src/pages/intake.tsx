import { ApiError, type IntakeForm } from "@spark/api-client";
import { MAX_FILE_BYTES } from "@spark/domain";
import {
  Alert,
  Button,
  Checkbox,
  Loading,
  Section,
  SelectField,
  TextAreaField,
  TextField,
  useToast,
} from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { CompanyBranded } from "../components/company-brand";
import { errorMessage, useApp } from "../lib/context";
import {
  BillsFields,
  billsDraft,
  DevicesFields,
  deviceToData,
  newDevice,
  num,
  PERIODS,
  type BillsDraft,
  type DeviceDraft,
} from "./estimates";
import { FILE_ACCEPT, readUpload, sizeLabel } from "./project-files";

type Tariff = "flat" | "tou" | "unknown";
type Meter = "regular" | "smart" | "unknown";

/** What the form keeps between visits: exactly what was typed. */
interface Draft {
  contact: { name: string; phone: string; email: string };
  tariff: Tariff;
  meter: Meter;
  bills: BillsDraft;
  wantsDevices: boolean;
  devices: DeviceDraft[];
  notes: string;
}

function fromSaved(saved: Record<string, unknown>, customerName: string): Draft {
  const d = saved as Partial<Draft>;
  const fresh = billsDraft();
  return {
    contact: {
      name: d.contact?.name ?? customerName,
      phone: d.contact?.phone ?? "",
      email: d.contact?.email ?? "",
    },
    tariff: d.tariff ?? "unknown",
    meter: d.meter ?? "unknown",
    bills:
      d.bills && Array.isArray(d.bills.kwh) && (d.bills.cycle === "monthly" || d.bills.cycle === "bimonthly")
        ? d.bills
        : fresh,
    wantsDevices: !!d.wantsDevices,
    devices: Array.isArray(d.devices) && d.devices.length > 0 ? d.devices : [newDevice()],
    notes: d.notes ?? "",
  };
}

/** The customer's data form (Q-09, POR-01..07): no sign-in; the link is the key. */
export function IntakePage() {
  const { token = "" } = useParams();
  const { api, t } = useApp();
  const form = useQuery({ queryKey: ["intake", token], queryFn: () => api.intake.get(token), retry: false });
  if (form.isLoading) {
    return (
      <main className="portal">
        <Loading label={t.t("common.loading")} />
      </main>
    );
  }
  if (form.error || !form.data) {
    const gone = form.error instanceof ApiError && (form.error.status === 404 || form.error.status === 400);
    return (
      <main className="portal">
        <Alert title={gone ? t.t("intake.notFound") : errorMessage(t, form.error)} />
      </main>
    );
  }
  return <IntakeBody token={token} form={form.data} />;
}

function IntakeBody({ token, form }: { token: string; form: IntakeForm }) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const [d, setD] = useState<Draft>(() => fromSaved(form.draft, form.customerName));
  const [consent, setConsent] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ reference: string; at: string } | null>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const refresh = () => qc.invalidateQueries({ queryKey: ["intake", token] });

  const save = useMutation({
    mutationFn: () => api.intake.saveDraft(token, d as unknown as Record<string, unknown>),
    onSuccess: () => toast.show(t.t("intake.draftSaved")),
  });
  const upload = useMutation({
    mutationFn: async (file: File) => api.intake.upload(token, await readUpload(file)),
    onSuccess: refresh,
  });
  const removeFile = useMutation({
    mutationFn: (id: string) => api.intake.removeFile(token, id),
    onSuccess: refresh,
  });
  const submit = useMutation({
    mutationFn: () => {
      const contact = Object.fromEntries(
        Object.entries(d.contact).filter(([, v]) => v.trim() !== ""),
      ) as Draft["contact"];
      return api.intake.submit(token, {
        consent: true,
        contact,
        ...(d.bills.propertyType ? { propertyType: d.bills.propertyType as never } : {}),
        tariff: d.tariff,
        meter: d.meter,
        bills: PERIODS[d.bills.cycle]
          .map((months, k) => ({ months, kwh: num(d.bills.kwh[k] ?? "") }))
          .filter((p): p is { months: number[]; kwh: number } => p.kwh !== undefined),
        devices: d.wantsDevices ? d.devices.filter((x) => x.name.trim()).map(deviceToData) : [],
        ...(d.notes.trim() ? { notes: d.notes.trim() } : {}),
      });
    },
    onSuccess: (r) => setReceipt({ reference: r.reference, at: r.submittedAt }),
  });

  if (receipt || form.status === "submitted") {
    return (
      <main className="portal">
        <h1>{t.t("intake.sentTitle")}</h1>
        <p>
          {t.t("intake.sentLead", {
            company: form.company.name,
            ref: receipt?.reference ?? form.reference,
            date: t.dateTime(receipt?.at ?? form.submittedAt ?? new Date().toISOString()),
          })}
        </p>
      </main>
    );
  }
  if (form.status === "expired") {
    return (
      <main className="portal">
        <Alert tone="warn" title={t.t("intake.expired", { company: form.company.name })} />
      </main>
    );
  }

  function send(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!consent) return setError(t.t("intake.consentRequired"));
    const billed = d.bills.kwh.some((v) => (num(v) ?? 0) > 0);
    if (billed && !d.bills.propertyType) return setError(t.t("estimates.propertyTypeRequired"));
    if (d.wantsDevices) {
      const bad = d.devices.findIndex(
        (x) => x.name.trim() && (!(num(x.power)! > 0) || !(num(x.quantity)! >= 1) || x.days.length === 0),
      );
      if (bad >= 0) return setError(t.t("estimates.deviceIncomplete", { n: bad + 1 }));
    }
    submit.mutate();
  }

  return (
    <CompanyBranded
      className="portal intake"
      accent={form.company.accent}
      logoDataUrl={form.company.logoDataUrl}
      companyName={form.company.name}
    >
      <h1>{t.t("intake.title", { company: form.company.name })}</h1>
      <p>{t.t("intake.lead")}</p>
      <p className="sp-muted">{t.t("intake.until", { date: t.date(form.expiresAt) })}</p>
      <form className="sp-form" onSubmit={send} noValidate>
        <Section title={t.t("intake.contact")}>
          <div className="sp-form__row">
            <TextField
              label={t.t("intake.contactName")}
              value={d.contact.name}
              onChange={(e) => set("contact", { ...d.contact, name: e.target.value })}
              autoComplete="name"
            />
            <TextField
              label={t.t("intake.phone")}
              optionalLabel={t.t("common.optional")}
              type="tel"
              dir="ltr"
              value={d.contact.phone}
              onChange={(e) => set("contact", { ...d.contact, phone: e.target.value })}
              autoComplete="tel"
            />
            <TextField
              label={t.t("intake.email")}
              optionalLabel={t.t("common.optional")}
              type="email"
              dir="ltr"
              value={d.contact.email}
              onChange={(e) => set("contact", { ...d.contact, email: e.target.value })}
              autoComplete="email"
            />
          </div>
        </Section>
        <Section title={t.t("intake.bill")}>
          <p className="sp-muted">{t.t("intake.billLead")}</p>
          <div className="sp-form__row">
            <SelectField
              label={t.t("intake.tariff")}
              value={d.tariff}
              onChange={(e) => set("tariff", e.target.value as Tariff)}
              options={(["unknown", "flat", "tou"] as const).map((v) => ({
                value: v,
                label: t.t(`intake.tariff.${v}`),
              }))}
            />
            <SelectField
              label={t.t("intake.meter")}
              value={d.meter}
              onChange={(e) => set("meter", e.target.value as Meter)}
              options={(["unknown", "regular", "smart"] as const).map((v) => ({
                value: v,
                label: t.t(`intake.meter.${v}`),
              }))}
            />
          </div>
          <BillsFields bills={d.bills} setBills={(b) => set("bills", b)} />
        </Section>
        <Section title={t.t("intake.files")}>
          <p className="sp-muted">{t.t("intake.filesLead", { n: form.maxFiles })}</p>
          <input
            ref={picker}
            type="file"
            className="sp-visually-hidden"
            accept={FILE_ACCEPT}
            aria-label={t.t("intake.addFile")}
            disabled={form.files.length >= form.maxFiles || upload.isPending}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              if (file.size > MAX_FILE_BYTES) return setError(t.t("errors.code.FILE_TOO_LARGE"));
              upload.mutate(file);
            }}
          />
          <Button
            variant="secondary"
            busy={upload.isPending}
            disabled={form.files.length >= form.maxFiles}
            onClick={() => picker.current?.click()}
          >
            {t.t("intake.addFile")}
          </Button>
          {upload.isPending ? <Loading label={t.t("intake.uploading")} /> : null}
          {upload.error ? <Alert title={errorMessage(t, upload.error)} /> : null}
          {form.files.length > 0 ? (
            <ul className="plain-list">
              {form.files.map((f) => (
                <li key={f.id} className="sp-cluster">
                  <bdi>{f.name}</bdi>
                  <bdi dir="ltr" className="sp-muted">
                    {sizeLabel(f.sizeBytes)}
                  </bdi>
                  <Button
                    variant="quiet"
                    aria-label={t.t("intake.removeFile", { name: f.name })}
                    onClick={() => removeFile.mutate(f.id)}
                  >
                    {t.t("intake.remove")}
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </Section>
        <Section title={t.t("intake.devices")}>
          <p className="sp-muted">{t.t("intake.devicesLead")}</p>
          <Checkbox
            label={t.t("intake.wantsDevices")}
            checked={d.wantsDevices}
            onChange={(e) => set("wantsDevices", e.target.checked)}
          />
          {d.wantsDevices ? (
            <DevicesFields
              devices={d.devices}
              setDevices={(fn) => setD((x) => ({ ...x, devices: fn(x.devices) }))}
            />
          ) : null}
        </Section>
        <Section title={t.t("intake.notes")}>
          <TextAreaField
            label={t.t("intake.notesLabel")}
            optionalLabel={t.t("common.optional")}
            value={d.notes}
            onChange={(e) => set("notes", e.target.value)}
            maxLength={4000}
            rows={4}
          />
        </Section>
        <Section title={t.t("intake.privacy")}>
          <p>{t.t("intake.privacyText", { company: form.company.name })}</p>
          <Checkbox
            label={t.t("intake.consent", { company: form.company.name })}
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
        </Section>
        {error ? <Alert title={error} /> : null}
        {save.error ? <Alert title={errorMessage(t, save.error)} /> : null}
        {submit.error ? <Alert title={errorMessage(t, submit.error)} /> : null}
        <div className="sp-form__actions">
          <Button type="submit" variant="primary" busy={submit.isPending}>
            {t.t("intake.send")}
          </Button>
          <Button variant="secondary" busy={save.isPending} onClick={() => save.mutate()}>
            {t.t("intake.saveDraft")}
          </Button>
        </div>
      </form>
      <footer className="portal__foot">
        <Link to={`/d/${token}/accessibility`}>{t.t("a11y.title")}</Link>
      </footer>
    </CompanyBranded>
  );
}
