import { Alert, Badge, Button, Checkbox, EmptyState, SelectField, TextAreaField, TextField } from "@spark/ui";
import { useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Screen } from "../app";
import { live, problem, useField } from "../field";
import type { Customer, CustomerKind } from "../sheet";

const KINDS: CustomerKind[] = ["individual", "business", "nonProfit"];
// the same rule as SPARK's customers, so what is typed here syncs to the computer as it is
const PHONE = /^[+\d][\d\s\-()]{5,20}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** An Israeli number for WhatsApp's link: 050-1234567 → 972501234567. */
export function whatsappNumber(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("972")) return digits;
  if (digits.startsWith("0") && digits.length >= 9) return `972${digits.slice(1)}`;
  return null;
}
export const navigateTo = (address: string) =>
  `https://waze.com/ul?q=${encodeURIComponent(address)}&navigate=yes`;

export function CustomersPage() {
  const { t, data, readAt, reload, reading, saved } = useField();
  const [q, setQ] = useState("");
  const projectsOf = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of live(data.projects)) m.set(p.customerId, (m.get(p.customerId) ?? 0) + 1);
    return m;
  }, [data.projects]);
  const customers = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return live(data.customers)
      .filter(
        (c) =>
          !needle ||
          [c.name, c.contactName, c.phone, c.locality, c.address].some((v) =>
            v?.toLowerCase().includes(needle),
          ),
      )
      .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  }, [data.customers, q]);
  return (
    <Screen
      title={t.t("field.customers.title")}
      action={
        saved?.role === "editor" ? (
          <Link to="/customers/new" className="sp-button sp-button--primary">
            {t.t("field.customers.new")}
          </Link>
        ) : null
      }
    >
      <div className="fa-toolbar">
        <TextField
          label={t.t("field.customers.search")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          type="search"
          autoComplete="off"
        />
        <p className="sp-muted fa-sync">
          {readAt ? t.t("field.readAt", { when: t.dateTime(readAt) }) : t.t("field.neverRead")}{" "}
          <Button variant="quiet" busy={reading} onClick={() => void reload().catch(() => undefined)}>
            {t.t("field.refresh")}
          </Button>
        </p>
      </div>
      {customers.length === 0 ? (
        <EmptyState title={q ? t.t("field.customers.noMatch") : t.t("field.customers.empty")} />
      ) : (
        <ul className="fa-list" aria-label={t.t("field.customers.title")}>
          {customers.map((c) => (
            <li key={c.id}>
              <Link to={`/customers/${c.id}`} className="fa-card">
                <span className="fa-card__title">{c.name}</span>
                <span className="sp-muted">
                  {[c.locality ?? c.address, c.phone].filter(Boolean).join(", ") ||
                    t.t("field.customers.noDetails")}
                </span>
                <span className="sp-muted">
                  {t.t("field.customers.projects", { n: projectsOf.get(c.id) ?? 0 })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Screen>
  );
}

export function CustomerPage() {
  const { id } = useParams();
  const { t, data, saved } = useField();
  const c = data.customers.find((x) => x.id === id);
  if (!c || c.deleted) {
    return (
      <Screen title={t.t("field.customers.title")} back>
        <EmptyState title={t.t("field.notFound")} />
      </Screen>
    );
  }
  const projects = live(data.projects).filter((p) => p.customerId === c.id);
  const wa = c.phone ? whatsappNumber(c.phone) : null;
  const address = [c.address, c.locality].filter(Boolean).join(", ");
  return (
    <Screen
      title={c.name}
      back
      action={
        saved?.role === "editor" ? (
          <Link to={`/customers/${c.id}/edit`} className="sp-button sp-button--secondary">
            {t.t("field.edit")}
          </Link>
        ) : null
      }
    >
      <section className="fa-section">
        {c.kind ? <Badge>{t.t(`customers.kind.${c.kind}`)}</Badge> : null}
        {c.contactName ? (
          <p>
            {t.t("field.customer.contact")}: {c.contactName}
          </p>
        ) : null}
        {c.phone ? (
          <div className="fa-actions">
            <a className="sp-button sp-button--secondary" href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}>
              {t.t("field.customer.call")} <bdi dir="ltr">{c.phone}</bdi>
            </a>
            {wa ? (
              <a
                className="sp-button sp-button--secondary"
                href={`https://wa.me/${wa}`}
                target="_blank"
                rel="noreferrer"
              >
                {t.t("field.customer.whatsapp")}
              </a>
            ) : null}
          </div>
        ) : null}
        {c.email ? (
          <p>
            <a href={`mailto:${c.email}`}>
              <bdi dir="ltr">{c.email}</bdi>
            </a>
          </p>
        ) : null}
        {address ? (
          <p>
            {address}{" "}
            <a href={navigateTo(address)} target="_blank" rel="noreferrer">
              {t.t("field.navigate")}
            </a>
          </p>
        ) : null}
        {c.vatReclaim !== null ? (
          <p className="sp-muted">
            {c.vatReclaim ? t.t("field.customer.vatReclaim") : t.t("field.customer.noVatReclaim")}
          </p>
        ) : null}
        {c.notes ? <p className="fa-notes">{c.notes}</p> : null}
        {c.legacyId ? <p className="sp-muted">{t.t("field.customer.legacy", { id: c.legacyId })}</p> : null}
      </section>
      <section className="fa-section" aria-labelledby="fa-projects">
        <div className="fa-section__head">
          <h2 id="fa-projects">{t.t("field.customer.projects")}</h2>
          {saved?.role === "editor" ? (
            <Link to={`/customers/${c.id}/projects/new`} className="sp-button sp-button--secondary">
              {t.t("field.projects.new")}
            </Link>
          ) : null}
        </div>
        {projects.length === 0 ? (
          <p className="sp-muted">{t.t("field.customer.noProjects")}</p>
        ) : (
          <ul className="fa-list">
            {projects.map((p) => (
              <li key={p.id}>
                <Link to={`/projects/${p.id}`} className="fa-card">
                  <span className="fa-card__title">{p.title}</span>
                  {p.stage ? <span className="sp-muted">{t.t(`projects.stage.${p.stage}`)}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Screen>
  );
}

const fromCustomer = (c?: Customer) => ({
  kind: (c?.kind ?? "individual") as CustomerKind,
  name: c?.name ?? "",
  contactName: c?.contactName ?? "",
  phone: c?.phone ?? "",
  email: c?.email ?? "",
  taxId: c?.taxId ?? "",
  address: c?.address ?? "",
  locality: c?.locality ?? "",
  vatReclaim: c?.vatReclaim ?? false,
  notes: c?.notes ?? "",
});

export function CustomerFormPage() {
  const { id } = useParams();
  const { t, data, write } = useField();
  const navigate = useNavigate();
  const existing = id ? data.customers.find((c) => c.id === id) : undefined;
  const [form, setForm] = useState(() => fromCustomer(existing));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const errors = {
    name: !form.name.trim() ? t.t("errors.required") : undefined,
    phone: form.phone.trim() && !PHONE.test(form.phone.trim()) ? t.t("field.invalid.phone") : undefined,
    email: form.email.trim() && !EMAIL.test(form.email.trim()) ? t.t("field.invalid.email") : undefined,
  };
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [k]: e.target.value });
  const text = (v: string) => v.trim() || null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (Object.values(errors).some(Boolean)) return;
    setBusy(true);
    setFailure(null);
    try {
      const newId = existing?.id ?? crypto.randomUUID();
      await write("customers", [
        {
          id: newId,
          ...(existing ? { baseVersion: existing.version } : {}),
          kind: form.kind,
          name: form.name.trim(),
          contactName: text(form.contactName),
          phone: text(form.phone),
          email: text(form.email),
          taxId: text(form.taxId),
          address: text(form.address),
          locality: text(form.locality),
          vatReclaim: form.vatReclaim,
          notes: text(form.notes),
        },
      ]);
      navigate(`/customers/${newId}`, { replace: true });
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen title={existing ? t.t("field.customers.edit") : t.t("field.customers.new")} back>
      <form className="sp-form" onSubmit={submit} noValidate>
        <SelectField
          label={t.t("field.customer.kind")}
          value={form.kind}
          onChange={(e) => setForm({ ...form, kind: e.target.value as CustomerKind })}
          options={KINDS.map((k) => ({ value: k, label: t.t(`customers.kind.${k}`) }))}
        />
        <TextField
          label={t.t("field.customer.name")}
          value={form.name}
          onChange={set("name")}
          error={tried ? errors.name : undefined}
          maxLength={200}
        />
        <TextField
          label={t.t("field.customer.contact")}
          optionalLabel={t.t("common.optional")}
          value={form.contactName}
          onChange={set("contactName")}
          maxLength={200}
        />
        <TextField
          label={t.t("field.customer.phone")}
          optionalLabel={t.t("common.optional")}
          value={form.phone}
          onChange={set("phone")}
          error={tried ? errors.phone : undefined}
          type="tel"
          inputMode="tel"
          dir="ltr"
        />
        <TextField
          label={t.t("field.customer.email")}
          optionalLabel={t.t("common.optional")}
          value={form.email}
          onChange={set("email")}
          error={tried ? errors.email : undefined}
          type="email"
          inputMode="email"
          dir="ltr"
        />
        <TextField
          label={t.t("field.customer.address")}
          optionalLabel={t.t("common.optional")}
          value={form.address}
          onChange={set("address")}
          maxLength={300}
        />
        <TextField
          label={t.t("field.customer.locality")}
          optionalLabel={t.t("common.optional")}
          value={form.locality}
          onChange={set("locality")}
          maxLength={100}
        />
        <TextField
          label={t.t("field.customer.taxId")}
          optionalLabel={t.t("common.optional")}
          value={form.taxId}
          onChange={set("taxId")}
          inputMode="numeric"
          maxLength={20}
        />
        <Checkbox
          label={t.t("field.customer.vatReclaimLabel")}
          checked={form.vatReclaim}
          onChange={(e) => setForm({ ...form, vatReclaim: e.target.checked })}
        />
        <TextAreaField
          label={t.t("field.customer.notes")}
          optionalLabel={t.t("common.optional")}
          value={form.notes}
          onChange={set("notes")}
          maxLength={5000}
        />
        {failure ? <Alert title={problem(t, failure)} /> : null}
        <Button type="submit" variant="primary" busy={busy}>
          {t.t("common.save")}
        </Button>
      </form>
    </Screen>
  );
}
