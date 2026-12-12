import { Alert, Badge, Button, EmptyState, SelectField, TextAreaField, TextField } from "@spark/ui";
import { useState, type FormEvent } from "react";
import { Link, useMatch, useNavigate, useParams } from "react-router";
import { Screen } from "../app";
import { live, problem, useField } from "../field";
import type { Activity, ActivityKind, Project, Stage } from "../sheet";
import { navigateTo } from "./customers";

export const STAGES: Stage[] = [
  "lead",
  "survey",
  "analysis",
  "design",
  "proposal",
  "negotiation",
  "won",
  "lost",
  "installation",
  "operation",
];
const KINDS: Exclude<ActivityKind, "stageChange">[] = ["note", "call", "meeting", "task"];
const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(/,/g, "")));

/** A new activity: a note, a call, a meeting, or a task with a due date. */
function AddActivity({ projectId }: { projectId: string }) {
  const { t, write } = useField();
  const [kind, setKind] = useState<(typeof KINDS)[number]>("note");
  const [text, setText] = useState("");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [tried, setTried] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!text.trim()) return;
    setBusy(true);
    setFailure(null);
    try {
      await write("activities", [
        {
          id: crypto.randomUUID(),
          projectId,
          kind,
          text: text.trim(),
          dueAt: kind === "task" && due ? new Date(`${due}T09:00:00`).toISOString() : null,
        },
      ]);
      setText("");
      setDue("");
      setTried(false);
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="sp-form fa-add" onSubmit={submit} noValidate aria-label={t.t("field.activity.add")}>
      <SelectField
        label={t.t("field.activity.kind")}
        value={kind}
        onChange={(e) => setKind(e.target.value as typeof kind)}
        options={KINDS.map((k) => ({ value: k, label: t.t(`field.activity.kind.${k}`) }))}
      />
      <TextAreaField
        label={t.t("field.activity.text")}
        value={text}
        onChange={(e) => setText(e.target.value)}
        error={tried && !text.trim() ? t.t("errors.required") : undefined}
        maxLength={5000}
      />
      {kind === "task" ? (
        <TextField
          label={t.t("field.activity.due")}
          optionalLabel={t.t("common.optional")}
          type="date"
          value={due}
          onChange={(e) => setDue(e.target.value)}
        />
      ) : null}
      {failure ? <Alert title={problem(t, failure)} /> : null}
      <Button type="submit" variant="secondary" busy={busy}>
        {t.t("field.activity.add")}
      </Button>
    </form>
  );
}

function ActivityItem({ a, canWrite }: { a: Activity; canWrite: boolean }) {
  const { t, write } = useField();
  const [busy, setBusy] = useState(false);
  const kind = a.kind ?? "note";
  return (
    <li className="fa-activity">
      <div className="fa-activity__head">
        <Badge tone={kind === "task" && !a.doneAt ? "warn" : "neutral"}>
          {t.t(`field.activity.kind.${kind}`)}
        </Badge>
        <span className="sp-muted">{a.createdAt ? t.dateTime(a.createdAt) : ""}</span>
      </div>
      <p className="fa-notes">{a.text}</p>
      {a.dueAt ? <p className="sp-muted">{t.t("field.activity.dueOn", { when: t.date(a.dueAt) })}</p> : null}
      {a.doneAt ? (
        <p className="sp-muted">{t.t("field.activity.doneOn", { when: t.date(a.doneAt) })}</p>
      ) : null}
      {kind === "task" && !a.doneAt && canWrite ? (
        <Button
          variant="quiet"
          busy={busy}
          onClick={() => {
            setBusy(true);
            void write("activities", [{ id: a.id, baseVersion: a.version, doneAt: new Date().toISOString() }])
              .catch(() => undefined)
              .finally(() => setBusy(false));
          }}
        >
          {t.t("field.activity.markDone")}
        </Button>
      ) : null}
    </li>
  );
}

export function ProjectPage() {
  const { id } = useParams();
  const { t, data, saved, write } = useField();
  const [stageFailure, setStageFailure] = useState<unknown>(null);
  const p = data.projects.find((x) => x.id === id);
  if (!p || p.deleted) {
    return (
      <Screen title={t.t("field.projects.title")} back>
        <EmptyState title={t.t("field.notFound")} />
      </Screen>
    );
  }
  const canWrite = saved?.role === "editor";
  const customer = data.customers.find((c) => c.id === p.customerId);
  const activities = live(data.activities)
    .filter((a) => a.projectId === p.id)
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  const designs = live(data.designs).filter((d) => d.projectId === p.id);
  const proposals = live(data.proposals).filter((x) => x.projectId === p.id);
  const site = [p.siteAddress, p.siteLocality].filter(Boolean).join(", ");
  return (
    <Screen
      title={p.title}
      back
      action={
        canWrite ? (
          <Link to={`/projects/${p.id}/edit`} className="sp-button sp-button--secondary">
            {t.t("field.edit")}
          </Link>
        ) : null
      }
    >
      <section className="fa-section">
        {customer ? (
          <p>
            <Link to={`/customers/${customer.id}`}>{customer.name}</Link>
          </p>
        ) : null}
        {canWrite ? (
          <SelectField
            label={t.t("field.project.stage")}
            value={p.stage ?? "lead"}
            onChange={(e) => {
              setStageFailure(null);
              void write("projects", [{ id: p.id, baseVersion: p.version, stage: e.target.value }]).catch(
                setStageFailure,
              );
            }}
            options={STAGES.map((s) => ({ value: s, label: t.t(`projects.stage.${s}`) }))}
          />
        ) : p.stage ? (
          <Badge>{t.t(`projects.stage.${p.stage}`)}</Badge>
        ) : null}
        {stageFailure ? <Alert title={problem(t, stageFailure)} /> : null}
        {p.siteName || site ? (
          <p>
            {[p.siteName, site].filter(Boolean).join(": ")}{" "}
            {site ? (
              <a href={navigateTo(site)} target="_blank" rel="noreferrer">
                {t.t("field.navigate")}
              </a>
            ) : null}
          </p>
        ) : null}
        <dl className="fa-facts">
          {p.roofAreaM2 !== null ? (
            <>
              <dt>{t.t("field.project.roof")}</dt>
              <dd>{t.t("field.unit.m2", { n: p.roofAreaM2 })}</dd>
            </>
          ) : null}
          {p.annualKwh !== null ? (
            <>
              <dt>{t.t("field.project.annualKwh")}</dt>
              <dd>{t.t("field.unit.kwh", { n: p.annualKwh })}</dd>
            </>
          ) : null}
          {p.expectedValueIls !== null ? (
            <>
              <dt>{t.t("field.project.expectedValue")}</dt>
              <dd>{t.ils(p.expectedValueIls)}</dd>
            </>
          ) : null}
        </dl>
        {p.notes ? <p className="fa-notes">{p.notes}</p> : null}
        {canWrite ? (
          <Link to={`/projects/${p.id}/estimate`} className="sp-button sp-button--primary">
            {t.t("field.estimate.title")}
          </Link>
        ) : null}
      </section>

      <section className="fa-section" aria-labelledby="fa-designs">
        <h2 id="fa-designs">{t.t("field.project.designs")}</h2>
        {designs.length === 0 ? (
          <p className="sp-muted">{t.t("field.project.noDesigns")}</p>
        ) : (
          <ul className="fa-list">
            {designs.map((d) => (
              <li key={d.id} className="fa-card">
                <span className="fa-card__title">
                  {d.name}{" "}
                  <Badge tone={d.kind === "estimate" ? "estimate" : "ok"}>
                    {t.t(`field.design.kind.${d.kind ?? "estimate"}`)}
                  </Badge>
                </span>
                <span className="sp-muted">
                  {[
                    d.pvKwp !== null ? t.t("field.unit.kwp", { n: d.pvKwp }) : null,
                    d.batteryKwh ? t.t("field.unit.kwh", { n: d.batteryKwh }) : null,
                    d.capexExVatIls !== null
                      ? t.t("field.design.capex", { amount: t.ils(d.capexExVatIls) })
                      : null,
                    d.paybackYears !== null ? t.t("field.design.payback", { n: d.paybackYears }) : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {proposals.length > 0 ? (
        <section className="fa-section" aria-labelledby="fa-proposals">
          <h2 id="fa-proposals">{t.t("field.project.proposals")}</h2>
          <ul className="fa-list">
            {proposals.map((x) => (
              <li key={x.id} className="fa-card">
                <span className="fa-card__title">
                  {x.number ? <bdi dir="ltr">{x.number}</bdi> : null}{" "}
                  {x.status ? <Badge>{t.t(`field.proposal.status.${x.status}`)}</Badge> : null}
                </span>
                <span className="sp-muted">
                  {[
                    x.totalInclVatIls !== null
                      ? t.t("field.proposal.total", { amount: t.ils(x.totalInclVatIls) })
                      : null,
                    x.validUntil ? t.t("field.proposal.validUntil", { when: t.date(x.validUntil) }) : null,
                    x.signedBy ? t.t("field.proposal.signedBy", { name: x.signedBy }) : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="fa-section" aria-labelledby="fa-activity">
        <h2 id="fa-activity">{t.t("field.project.activity")}</h2>
        {canWrite ? <AddActivity projectId={p.id} /> : null}
        {activities.length === 0 ? (
          <p className="sp-muted">{t.t("field.project.noActivity")}</p>
        ) : (
          <ul className="fa-list">
            {activities.map((a) => (
              <ActivityItem key={a.id} a={a} canWrite={canWrite} />
            ))}
          </ul>
        )}
      </section>
    </Screen>
  );
}

const fromProject = (p?: Project) => ({
  title: p?.title ?? "",
  stage: (p?.stage ?? "lead") as Stage,
  siteName: p?.siteName ?? "",
  siteAddress: p?.siteAddress ?? "",
  siteLocality: p?.siteLocality ?? "",
  roofAreaM2: p?.roofAreaM2 === null || p?.roofAreaM2 === undefined ? "" : String(p.roofAreaM2),
  annualKwh: p?.annualKwh === null || p?.annualKwh === undefined ? "" : String(p.annualKwh),
  expectedValueIls:
    p?.expectedValueIls === null || p?.expectedValueIls === undefined ? "" : String(p.expectedValueIls),
  notes: p?.notes ?? "",
});

/** A new project for a customer (/customers/:id/projects/new), or a project's details (/projects/:id/edit). */
export function ProjectFormPage() {
  const params = useParams();
  const { t, data, write } = useField();
  const navigate = useNavigate();
  const editing = useMatch("/projects/:id/edit") !== null;
  const existing = editing ? data.projects.find((p) => p.id === params.id) : undefined;
  const customerId = existing?.customerId ?? params.id ?? "";
  const customer = data.customers.find((c) => c.id === customerId);
  const [form, setForm] = useState(() => fromProject(existing));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const invalidNumber = (v: string) =>
    v.trim() !== "" && !(Number.isFinite(num(v)) && (num(v) as number) >= 0);
  const errors = {
    title: !form.title.trim() ? t.t("errors.required") : undefined,
    roofAreaM2: invalidNumber(form.roofAreaM2) ? t.t("field.invalid.number") : undefined,
    annualKwh: invalidNumber(form.annualKwh) ? t.t("field.invalid.number") : undefined,
    expectedValueIls: invalidNumber(form.expectedValueIls) ? t.t("field.invalid.number") : undefined,
  };
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [k]: e.target.value });
  const text = (v: string) => v.trim() || null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (Object.values(errors).some(Boolean) || !customer) return;
    setBusy(true);
    setFailure(null);
    try {
      const id = existing?.id ?? crypto.randomUUID();
      await write("projects", [
        {
          id,
          ...(existing ? { baseVersion: existing.version } : { customerId }),
          title: form.title.trim(),
          stage: form.stage,
          siteName: text(form.siteName),
          siteAddress: text(form.siteAddress),
          siteLocality: text(form.siteLocality),
          roofAreaM2: num(form.roofAreaM2),
          annualKwh: num(form.annualKwh),
          expectedValueIls: num(form.expectedValueIls),
          notes: text(form.notes),
        },
      ]);
      navigate(`/projects/${id}`, { replace: true });
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen title={existing ? t.t("field.projects.edit") : t.t("field.projects.new")} back>
      {customer ? <p className="sp-muted">{customer.name}</p> : <Alert title={t.t("field.notFound")} />}
      <form className="sp-form" onSubmit={submit} noValidate>
        <TextField
          label={t.t("field.project.title")}
          value={form.title}
          onChange={set("title")}
          error={tried ? errors.title : undefined}
          maxLength={200}
        />
        <SelectField
          label={t.t("field.project.stage")}
          value={form.stage}
          onChange={(e) => setForm({ ...form, stage: e.target.value as Stage })}
          options={STAGES.map((s) => ({ value: s, label: t.t(`projects.stage.${s}`) }))}
        />
        <TextField
          label={t.t("field.project.siteName")}
          optionalLabel={t.t("common.optional")}
          value={form.siteName}
          onChange={set("siteName")}
          maxLength={200}
        />
        <TextField
          label={t.t("field.project.siteAddress")}
          optionalLabel={t.t("common.optional")}
          value={form.siteAddress}
          onChange={set("siteAddress")}
          maxLength={300}
        />
        <TextField
          label={t.t("field.project.siteLocality")}
          optionalLabel={t.t("common.optional")}
          value={form.siteLocality}
          onChange={set("siteLocality")}
          maxLength={100}
        />
        <TextField
          label={t.t("field.project.roof")}
          optionalLabel={t.t("common.optional")}
          value={form.roofAreaM2}
          onChange={set("roofAreaM2")}
          error={tried ? errors.roofAreaM2 : undefined}
          inputMode="decimal"
        />
        <TextField
          label={t.t("field.project.annualKwh")}
          optionalLabel={t.t("common.optional")}
          value={form.annualKwh}
          onChange={set("annualKwh")}
          error={tried ? errors.annualKwh : undefined}
          inputMode="numeric"
        />
        <TextField
          label={t.t("field.project.expectedValue")}
          optionalLabel={t.t("common.optional")}
          value={form.expectedValueIls}
          onChange={set("expectedValueIls")}
          error={tried ? errors.expectedValueIls : undefined}
          inputMode="numeric"
        />
        <TextAreaField
          label={t.t("field.project.notes")}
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
