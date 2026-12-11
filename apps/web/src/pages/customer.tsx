import type { MessageKey } from "@spark/i18n";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  EmptyState,
  Loading,
  PageHeader,
  Section,
  TableScroll,
  TextField,
  useToast,
} from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { errorMessage, useApp } from "../lib/context";
import { CustomerForm } from "./customer-form";
import { CustomerPrivacy } from "./privacy";

type Panel = null | "edit" | "contact" | "site" | "project" | "delete";

export function CustomerPage() {
  const { id = "" } = useParams();
  const { api, t } = useApp();
  const toast = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [panel, setPanel] = useState<Panel>(null);
  const customer = useQuery({ queryKey: ["customer", id], queryFn: () => api.customers.get(id) });
  const projects = useQuery({
    queryKey: ["projects", "customer", id],
    queryFn: () => api.projects.list({ customerId: id }),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["customer", id] });
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });

  if (customer.isLoading) return <Loading label={t.t("common.loading")} />;
  if (customer.error || !customer.data) return <Alert title={errorMessage(t, customer.error)} />;
  const c = customer.data;

  return (
    <>
      <PageHeader
        title={c.name}
        action={
          <Button variant="primary" onClick={() => setPanel("project")}>
            {t.t("projects.new")}
          </Button>
        }
      />
      <div
        className="sp-cluster"
        style={{ marginBlockStart: "calc(-1 * var(--sp-space-3))", marginBlockEnd: "var(--sp-space-5)" }}
      >
        <Badge>{t.t(`customers.kind.${c.kind}` as MessageKey)}</Badge>
        <Badge tone={c.vatReclaim ? "ok" : "neutral"}>
          {c.vatReclaim
            ? t.t("customers.field.vatReclaim")
            : `${t.t("customers.field.vatReclaim")}: ${t.t("common.no")}`}
        </Badge>
        {c.locality ? <span className="sp-muted">{c.locality}</span> : null}
        {c.phone ? <bdi className="sp-num">{c.phone}</bdi> : null}
        <Button variant="quiet" onClick={() => setPanel("edit")}>
          {t.t("common.edit")}
        </Button>
      </div>

      <Section
        title={t.t("customers.projects")}
        action={
          <Button variant="secondary" onClick={() => setPanel("project")}>
            {t.t("projects.new")}
          </Button>
        }
      >
        {projects.data && projects.data.items.length > 0 ? (
          <ul className="timeline">
            {projects.data.items.map((p) => (
              <li key={p.id}>
                <Link to={`/projects/${p.id}`}>{p.title}</Link>
                <span className="sp-muted">{t.t(`projects.stage.${p.stage}` as MessageKey)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="sp-muted">{t.t("projects.empty")}</p>
        )}
      </Section>

      <Section
        title={t.t("customers.sites")}
        action={
          <Button variant="secondary" onClick={() => setPanel("site")}>
            {t.t("customers.addSite")}
          </Button>
        }
      >
        {c.sites.length === 0 ? (
          <EmptyState title={t.t("customers.noSites")} />
        ) : (
          <TableScroll label={t.t("common.table", { name: t.t("customers.sites") })}>
            <table className="sp-table">
              <thead>
                <tr>
                  <th scope="col">{t.t("sites.field.name")}</th>
                  <th scope="col">{t.t("customers.field.locality")}</th>
                  <th scope="col" className="sp-num">
                    {t.t("sites.field.roof")}
                  </th>
                  <th scope="col" className="sp-num">
                    {t.t("sites.field.existing")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {c.sites.map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td>{s.locality}</td>
                    <td className="sp-num">{s.roofAreaM2 ? t.number(s.roofAreaM2) : ""}</td>
                    <td className="sp-num">{t.number(s.existingKwp, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Section>

      <Section
        title={t.t("customers.contacts")}
        action={
          <Button variant="secondary" onClick={() => setPanel("contact")}>
            {t.t("customers.addContact")}
          </Button>
        }
      >
        {c.contacts.length === 0 ? (
          <p className="sp-muted">{t.t("customers.noContacts")}</p>
        ) : (
          <ul className="timeline">
            {c.contacts.map((p) => (
              <li key={p.id}>
                <strong>{p.name}</strong>
                <span className="sp-muted">
                  {p.role} {p.phone ? <bdi className="sp-num">{p.phone}</bdi> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t.t("customers.field.notes")}>
        <p>{c.notes || <span className="sp-muted">—</span>}</p>
        <div style={{ marginBlockStart: "var(--sp-space-6)" }}>
          <Button variant="danger" onClick={() => setPanel("delete")}>
            {t.t("common.delete")}
          </Button>
        </div>
      </Section>

      {me.data?.permissions.includes("privacy:manage") ? <CustomerPrivacy customer={c} /> : null}

      <Dialog open={panel === "edit"} title={t.t("common.edit")} onClose={() => setPanel(null)}>
        <CustomerForm
          initial={{
            kind: c.kind,
            name: c.name,
            phone: c.phone ?? "",
            email: c.email ?? "",
            address: c.address ?? "",
            locality: c.locality ?? "",
            taxId: c.taxId ?? "",
            vatReclaim: c.vatReclaim,
            notes: c.notes ?? "",
          }}
          submitLabel={t.t("common.save")}
          onSubmit={async (input) => {
            await api.customers.update(c.id, input);
            await refresh();
            toast.show(t.t("customers.saved"));
            setPanel(null);
          }}
          onCancel={() => setPanel(null)}
        />
      </Dialog>
      <Dialog open={panel === "contact"} title={t.t("customers.addContact")} onClose={() => setPanel(null)}>
        <SimpleForm
          fields={[
            { name: "name", label: t.t("customers.contact.name"), required: true },
            { name: "role", label: t.t("customers.contact.role") },
            { name: "phone", label: t.t("customers.field.phone"), ltr: true },
          ]}
          submitLabel={t.t("common.save")}
          onCancel={() => setPanel(null)}
          onSubmit={async (v) => {
            await api.customers.addContact(c.id, {
              name: v.name!,
              role: v.role || null,
              phone: v.phone || null,
            });
            await refresh();
            setPanel(null);
          }}
        />
      </Dialog>
      <Dialog open={panel === "site"} title={t.t("customers.addSite")} onClose={() => setPanel(null)}>
        <SimpleForm
          fields={[
            { name: "name", label: t.t("sites.field.name"), required: true },
            { name: "locality", label: t.t("customers.field.locality") },
            { name: "roof", label: t.t("sites.field.roof"), numeric: true },
            { name: "amps", label: t.t("sites.field.amps"), numeric: true },
            { name: "phases", label: t.t("sites.field.phases"), numeric: true },
            { name: "tilt", label: t.t("sites.field.tilt"), numeric: true },
            { name: "azimuth", label: t.t("sites.field.azimuth"), numeric: true },
            { name: "existing", label: t.t("sites.field.existing"), numeric: true },
          ]}
          submitLabel={t.t("common.save")}
          onCancel={() => setPanel(null)}
          onSubmit={async (v) => {
            await api.customers.addSite(c.id, {
              name: v.name!,
              locality: v.locality || null,
              roofAreaM2: v.roof ? Number(v.roof) : null,
              connectionAmps: v.amps ? Number(v.amps) : null,
              connectionPhases: v.phases === "1" ? 1 : v.phases === "3" ? 3 : null,
              pvTiltDeg: v.tilt ? Number(v.tilt) : null,
              pvAzimuthDeg: v.azimuth ? Number(v.azimuth) : null,
              existingKwp: v.existing ? Number(v.existing) : 0,
            });
            await refresh();
            setPanel(null);
          }}
        />
      </Dialog>
      <Dialog open={panel === "project"} title={t.t("projects.new")} onClose={() => setPanel(null)}>
        <SimpleForm
          fields={[
            { name: "title", label: t.t("projects.field.title"), required: true },
            { name: "value", label: t.t("projects.field.value"), numeric: true },
          ]}
          submitLabel={t.t("common.create")}
          onCancel={() => setPanel(null)}
          onSubmit={async (v) => {
            const p = await api.projects.create({
              customerId: c.id,
              title: v.title!,
              expectedValueIls: v.value ? Number(v.value) : null,
            });
            toast.show(t.t("projects.created"));
            navigate(`/projects/${p.id}`);
          }}
        />
      </Dialog>
      <Dialog open={panel === "delete"} title={t.t("common.delete")} onClose={() => setPanel(null)}>
        <div className="sp-stack">
          <p>{t.t("customers.confirmDelete", { name: c.name })}</p>
          <DeleteButton
            onDelete={async () => {
              await api.customers.remove(c.id);
              await qc.invalidateQueries({ queryKey: ["customers"] });
              toast.show(t.t("customers.deleted"));
              navigate("/customers");
            }}
          />
        </div>
      </Dialog>
    </>
  );
}

function DeleteButton({ onDelete }: { onDelete: () => Promise<void> }) {
  const { t } = useApp();
  const m = useMutation({ mutationFn: onDelete });
  return (
    <div className="sp-form__actions">
      <Button variant="danger" busy={m.isPending} onClick={() => m.mutate()}>
        {t.t("common.delete")}
      </Button>
      {m.error ? <Alert title={errorMessage(t, m.error)} /> : null}
    </div>
  );
}

interface SimpleField {
  name: string;
  label: string;
  required?: boolean;
  numeric?: boolean;
  ltr?: boolean;
}

/** Small forms inside dialogs (contacts, sites, new project). */
export function SimpleForm({
  fields,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  fields: SimpleField[];
  submitLabel: string;
  onSubmit: (values: Record<string, string>) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useApp();
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const missing: Record<string, string> = {};
    for (const f of fields)
      if (f.required && !values[f.name]?.trim()) missing[f.name] = t.t("errors.required");
    for (const f of fields)
      if (f.numeric && values[f.name] && !Number.isFinite(Number(values[f.name])))
        missing[f.name] = t.t("errors.validation");
    setErrors(missing);
    if (Object.keys(missing).length) return;
    setBusy(true);
    setFailure(null);
    try {
      await onSubmit(values);
    } catch (err) {
      setFailure(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="sp-form" onSubmit={submit} noValidate>
      {fields.map((f, i) => (
        <TextField
          key={f.name}
          label={f.label}
          {...(f.required ? {} : { optionalLabel: t.t("common.optional") })}
          value={values[f.name] ?? ""}
          onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
          error={errors[f.name]}
          {...(f.numeric ? { inputMode: "decimal" as const, dir: "ltr" } : f.ltr ? { dir: "ltr" } : {})}
          autoFocus={i === 0}
        />
      ))}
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
