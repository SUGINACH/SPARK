import type { ProjectStage } from "@spark/domain";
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
  SelectField,
  TableScroll,
  TextAreaField,
  TextField,
  useToast,
} from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { errorMessage, useApp } from "../lib/context";
import { DesignForm } from "./design-form";
import { STATUS_TONE } from "./proposal";
import { ProposalForm } from "./proposal-form";

const PATH: ProjectStage[] = [
  "lead",
  "survey",
  "analysis",
  "design",
  "proposal",
  "negotiation",
  "won",
  "installation",
  "operation",
];

export function ProjectPage() {
  const { id = "" } = useParams();
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const project = useQuery({ queryKey: ["project", id], queryFn: () => api.projects.get(id) });
  const move = useMutation({
    mutationFn: (stage: ProjectStage) => api.projects.moveStage(id, stage),
    onSuccess: async (p) => {
      await qc.invalidateQueries({ queryKey: ["project", id] });
      await qc.invalidateQueries({ queryKey: ["projects"] });
      toast.show(t.t("projects.stageChanged", { stage: t.t(`projects.stage.${p.stage}` as MessageKey) }));
    },
  });
  const done = useMutation({
    mutationFn: (activityId: string) => api.projects.completeActivity(activityId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["project", id] }),
  });

  if (project.isLoading) return <Loading label={t.t("common.loading")} />;
  if (project.error || !project.data) return <Alert title={errorMessage(t, project.error)} />;
  const p = project.data;
  const currentIndex = PATH.indexOf(p.stage);

  return (
    <>
      <PageHeader title={p.title} />
      <p
        className="sp-muted"
        style={{ marginBlockStart: "calc(-1 * var(--sp-space-3))", marginBlockEnd: "var(--sp-space-5)" }}
      >
        <Link to={`/customers/${p.customerId}`}>{p.customerName}</Link>
        {p.expectedValueIls ? <> {t.ils(p.expectedValueIls)}</> : null}
      </p>

      <Section title={t.t("projects.field.stage")}>
        <ol className="stages" aria-label={t.t("projects.field.stage")}>
          {(p.stage === "lost" ? [...PATH.slice(0, 1), "lost" as const] : PATH).map((s, i) => (
            <li
              key={s}
              className={s === p.stage ? "is-current" : i < currentIndex ? "is-done" : undefined}
              aria-current={s === p.stage ? "step" : undefined}
            >
              {t.t(`projects.stage.${s}` as MessageKey)}
            </li>
          ))}
        </ol>
        {p.nextStages.length > 0 ? (
          <div className="sp-cluster" style={{ marginBlockStart: "var(--sp-space-4)" }}>
            {p.nextStages.map((s, i) => (
              <Button
                key={s}
                variant={i === 0 && s !== "lost" ? "primary" : "secondary"}
                busy={move.isPending && move.variables === s}
                onClick={() => move.mutate(s)}
              >
                {t.t("projects.moveTo", { stage: t.t(`projects.stage.${s}` as MessageKey) })}
              </Button>
            ))}
          </div>
        ) : null}
        {move.error ? <Alert title={errorMessage(t, move.error)} /> : null}
      </Section>

      <Designs projectId={p.id} />

      <Proposals projectId={p.id} />

      <Section title={t.t("projects.activities")}>
        <div className="split">
          <ActivityForm
            projectId={p.id}
            onAdded={() => qc.invalidateQueries({ queryKey: ["project", id] })}
          />
          <div>
            {p.activities.length === 0 ? (
              <p className="sp-muted">{t.t("projects.noActivities")}</p>
            ) : (
              <ul className="timeline">
                {p.activities.map((a) => (
                  <li key={a.id} className={a.kind === "task" && !a.doneAt ? "is-task" : undefined}>
                    <span className="sp-muted">
                      {t.t(`projects.activity.${a.kind}` as MessageKey)}, {t.dateTime(a.createdAt)}
                    </span>
                    <span>{a.kind === "stageChange" ? stageChangeText(t, a.text) : a.text}</span>
                    {a.kind === "task" ? (
                      a.doneAt ? (
                        <span className="sp-muted">{t.t("projects.done")}</span>
                      ) : (
                        <span className="sp-cluster">
                          {a.dueAt ? <span className="sp-muted">{t.dateTime(a.dueAt)}</span> : null}
                          <Button
                            variant="quiet"
                            busy={done.isPending && done.variables === a.id}
                            onClick={() => done.mutate(a.id)}
                          >
                            {t.t("projects.markDone")}
                          </Button>
                        </span>
                      )
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Section>
    </>
  );
}

function ActivityForm({ projectId, onAdded }: { projectId: string; onAdded: () => void }) {
  const { api, t } = useApp();
  const [kind, setKind] = useState<"note" | "call" | "meeting" | "task">("note");
  const [text, setText] = useState("");
  const [due, setDue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () =>
      api.projects.addActivity(projectId, {
        kind,
        text,
        ...(kind === "task" && due ? { dueAt: new Date(due).toISOString() } : {}),
      }),
    onSuccess: () => {
      setText("");
      setDue("");
      onAdded();
    },
    onError: (e) => setError(errorMessage(t, e)),
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) {
      setError(t.t("errors.required"));
      return;
    }
    setError(null);
    add.mutate();
  }
  return (
    <form className="sp-form" onSubmit={submit} noValidate>
      <SelectField
        label={t.t("projects.activityKind")}
        value={kind}
        onChange={(e) => setKind(e.target.value as typeof kind)}
        options={(["note", "call", "meeting", "task"] as const).map((k) => ({
          value: k,
          label: t.t(`projects.activity.${k}` as MessageKey),
        }))}
      />
      <TextAreaField
        label={t.t("projects.activityText")}
        value={text}
        onChange={(e) => setText(e.target.value)}
        error={error ?? undefined}
      />
      {kind === "task" ? (
        <TextField
          label={t.t("projects.due")}
          optionalLabel={t.t("common.optional")}
          type="datetime-local"
          value={due}
          onChange={(e) => setDue(e.target.value)}
        />
      ) : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="secondary" busy={add.isPending}>
          {t.t("projects.addActivity")}
        </Button>
      </div>
    </form>
  );
}

function Designs({ projectId }: { projectId: string }) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: ["designs", projectId], queryFn: () => api.designs.list(projectId) });
  const items = list.data?.items ?? [];
  return (
    <Section
      title={t.t("designs.title")}
      action={
        <Button variant="secondary" onClick={() => setCreating(true)}>
          {t.t("designs.new")}
        </Button>
      }
    >
      {list.isLoading ? <Loading label={t.t("common.loading")} /> : null}
      {list.error ? <Alert title={errorMessage(t, list.error)} /> : null}
      {list.data && items.length === 0 ? <EmptyState title={t.t("designs.empty")} /> : null}
      {items.length > 0 ? (
        <TableScroll label={t.t("common.table", { name: t.t("designs.title") })}>
          <table className="sp-table">
            <thead>
              <tr>
                <th scope="col">{t.t("designs.name")}</th>
                <th scope="col" className="sp-num">
                  {t.t("designs.kwp")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("designs.batteryKwh")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("designs.investment")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("designs.npv")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("designs.irr")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("designs.payback")}
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((d) => (
                <tr key={d.id}>
                  <th scope="row">
                    <Link to={`/designs/${d.id}`}>{d.name}</Link>{" "}
                    {d.summary.estimate ? <Badge tone="estimate">{t.t("common.estimate")}</Badge> : null}
                  </th>
                  <td className="sp-num">{t.number(d.summary.kwp, 1)}</td>
                  <td className="sp-num">
                    {d.summary.batteryKwh > 0 ? t.number(d.summary.batteryKwh, 0) : "—"}
                  </td>
                  <td className="sp-num">{t.ils(d.summary.investmentIls)}</td>
                  <td className="sp-num">{t.ils(d.summary.npvIls)}</td>
                  <td className="sp-num">{d.summary.irr === null ? "—" : t.percent(d.summary.irr)}</td>
                  <td className="sp-num">
                    {d.summary.paybackYears === null
                      ? "—"
                      : t.t("designs.years", { n: t.number(d.summary.paybackYears, 1) })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : null}
      <Dialog open={creating} title={t.t("designs.new")} onClose={() => setCreating(false)}>
        <DesignForm
          // a string parameter: a saved name must not carry the directional marks used around numbers
          defaultName={t.t("designs.defaultName", { n: String(items.length + 1) })}
          onCancel={() => setCreating(false)}
          onSubmit={async (input) => {
            const created = await api.designs.create(projectId, input);
            await qc.invalidateQueries({ queryKey: ["designs", projectId] });
            setCreating(false);
            toast.show(t.t("designs.created"));
            navigate(`/designs/${created.id}`);
          }}
        />
      </Dialog>
    </Section>
  );
}

/** The server records a stage change as "lead → analysis[: note]"; show it with the stage names. */
function stageChangeText(t: ReturnType<typeof useApp>["t"], text: string): string {
  const m = /^(\w+) → (\w+)(?:: ([\s\S]*))?$/.exec(text);
  if (!m) return text;
  const name = (s: string) => {
    const key = `projects.stage.${s}` as MessageKey;
    const label = t.t(key);
    return label === key ? null : label;
  };
  const a = name(m[1]!);
  const b = name(m[2]!);
  if (!a || !b) return text;
  // the arrow points along the reading direction (right to left)
  return m[3] ? `${a} ← ${b}: ${m[3]}` : `${a} ← ${b}`;
}

function Proposals({ projectId }: { projectId: string }) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: ["proposals", projectId], queryFn: () => api.proposals.list(projectId) });
  const designs = useQuery({ queryKey: ["designs", projectId], queryFn: () => api.designs.list(projectId) });
  const items = list.data?.items ?? [];
  const designItems = designs.data?.items ?? [];
  return (
    <Section
      title={t.t("proposals.title")}
      action={
        <Button variant="secondary" disabled={designItems.length === 0} onClick={() => setCreating(true)}>
          {t.t("proposals.new")}
        </Button>
      }
    >
      {list.isLoading ? <Loading label={t.t("common.loading")} /> : null}
      {list.error ? <Alert title={errorMessage(t, list.error)} /> : null}
      {list.data && items.length === 0 ? (
        <EmptyState title={designItems.length === 0 ? t.t("proposals.needDesign") : t.t("proposals.empty")} />
      ) : null}
      {items.length > 0 ? (
        <TableScroll label={t.t("common.table", { name: t.t("proposals.title") })}>
          <table className="sp-table">
            <thead>
              <tr>
                <th scope="col">{t.t("proposals.number")}</th>
                <th scope="col">{t.t("proposals.status")}</th>
                <th scope="col" className="sp-num">
                  {t.t("proposals.total")}
                </th>
                <th scope="col">{t.t("proposals.validUntil")}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((x) => (
                <tr key={x.id}>
                  <th scope="row">
                    <Link to={`/proposals/${x.id}`}>{x.number}</Link>{" "}
                    <span className="sp-muted">
                      {t.t("proposals.version", { n: String(x.current.version) })}
                    </span>
                  </th>
                  <td>
                    <Badge tone={STATUS_TONE[x.current.status] ?? "neutral"}>
                      {t.t(`proposals.status.${x.current.status}` as MessageKey)}
                    </Badge>
                  </td>
                  <td className="sp-num">{t.ils(x.current.pricing.totalInclVat)}</td>
                  <td>{t.date(`${x.current.validUntil}T12:00:00Z`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : null}
      <Dialog open={creating} title={t.t("proposals.new")} onClose={() => setCreating(false)}>
        <ProposalForm
          designs={designItems}
          submitLabel={t.t("proposals.create")}
          onCancel={() => setCreating(false)}
          onSubmit={async (input) => {
            const created = await api.proposals.create(projectId, input);
            await qc.invalidateQueries({ queryKey: ["proposals", projectId] });
            setCreating(false);
            toast.show(t.t("proposals.created"));
            navigate(`/proposals/${created.id}`);
          }}
        />
      </Dialog>
    </Section>
  );
}
