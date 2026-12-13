import type { ActivityDto } from "@spark/api-client";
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
  Tabs,
  TextAreaField,
  TextField,
  useToast,
} from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { safeFileName, saveBlob } from "../components/document-frame";
import { errorMessage, useApp } from "../lib/context";
import { MeterQuestions, meterQuestion, type MeterAnswers } from "../components/meter-questions";
import { MAX_COMPARED } from "../lib/limits";
import {
  baseName,
  MAX_METER_XLSX_BYTES,
  METER_FILE_ACCEPT,
  OldExcelError,
  readMeterFile,
  type MeterFileBody,
} from "../lib/files";
import { STATUS_TONE } from "./proposal";
import { ProposalForm } from "./proposal-form";
import { LoadEstimatesSection } from "./estimates";
import { IntakeLinks, ProjectFiles } from "./project-files";
import { SizingRuns } from "./sizing";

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

/** The project's tabs (F-04). Without `?tab=`, the tab that suits the project's stage opens. */
export const PROJECT_TABS = ["activity", "data", "sizing", "proposals"] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];
const TAB_FOR_STAGE: Partial<Record<ProjectStage, ProjectTab>> = {
  survey: "data",
  analysis: "data",
  design: "sizing",
  proposal: "proposals",
  negotiation: "proposals",
};

export function ProjectPage() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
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
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  if (project.isLoading) return <Loading label={t.t("common.loading")} />;
  if (project.error || !project.data) return <Alert title={errorMessage(t, project.error)} />;
  const p = project.data;
  const currentIndex = PATH.indexOf(p.stage);
  const asked = params.get("tab");
  const tab: ProjectTab = PROJECT_TABS.includes(asked as ProjectTab)
    ? (asked as ProjectTab)
    : (TAB_FOR_STAGE[p.stage] ?? "activity");
  const canEdit = !!me.data?.permissions.includes("projects:write");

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
      <OwnerField projectId={p.id} ownerUserId={p.ownerUserId ?? null} />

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

      <Tabs
        label={t.t("projects.tabs")}
        items={PROJECT_TABS.map((x) => ({ id: x, label: t.t(`projects.tab.${x}`) }))}
        selected={tab}
        onSelect={(x) => setParams({ tab: x }, { replace: true })}
      >
        {tab === "data" ? (
          <>
            <LoadProfiles projectId={p.id} />
            <LoadEstimatesSection projectId={p.id} canEdit={canEdit} />
            <IntakeLinks projectId={p.id} canEdit={canEdit} />
            <ProjectFiles projectId={p.id} canEdit={canEdit} />
          </>
        ) : tab === "sizing" ? (
          <>
            <Section
              title={t.t("sizing.title")}
              action={
                <>
                  <Link className="sp-button sp-button--secondary" to={`/projects/${p.id}/sizing`}>
                    {t.t("sizing.open")}
                  </Link>{" "}
                  <Link className="sp-button sp-button--secondary" to={`/projects/${p.id}/wizard`}>
                    {t.t("wizard.title")}
                  </Link>
                </>
              }
            >
              <p className="sp-muted" style={{ marginBlockStart: 0 }}>
                {t.t("sizing.lead")}
              </p>
              <SizingRuns projectId={p.id} />
            </Section>
            <Designs projectId={p.id} />
          </>
        ) : tab === "proposals" ? (
          <Proposals projectId={p.id} />
        ) : (
          <ProjectActivities projectId={p.id} activities={p.activities} />
        )}
      </Tabs>
    </>
  );
}

function ProjectActivities({ projectId, activities }: { projectId: string; activities: ActivityDto[] }) {
  const { api, t } = useApp();
  const qc = useQueryClient();
  const done = useMutation({
    mutationFn: (activityId: string) => api.projects.completeActivity(activityId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["project", projectId] }),
  });
  return (
    <Section title={t.t("projects.activities")}>
      <div className="split">
        <ActivityForm
          projectId={projectId}
          onAdded={() => qc.invalidateQueries({ queryKey: ["project", projectId] })}
        />
        <div>
          {activities.length === 0 ? (
            <p className="sp-muted">{t.t("projects.noActivities")}</p>
          ) : (
            <ul className="timeline">
              {activities.map((a) => (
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

/** Who is responsible for the project (CRM-03): any active member; the creator by default. */
function OwnerField({ projectId, ownerUserId }: { projectId: string; ownerUserId: string | null }) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const members = useQuery({ queryKey: ["members"], queryFn: api.members.list });
  const save = useMutation({
    mutationFn: (owner: string | null) => api.projects.update(projectId, { ownerUserId: owner }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["project", projectId] });
      toast.show(t.t("projects.ownerSaved"));
    },
  });
  const items = members.data?.items ?? [];
  const label = (m: { displayName: string | null; email: string }) => m.displayName ?? m.email;
  const current = items.find((m) => m.userId === ownerUserId);
  if (!me.data?.permissions.includes("projects:write")) {
    return (
      <p className="project-owner">
        {t.t("projects.owner")}: {current ? label(current) : t.t("projects.ownerNone")}
      </p>
    );
  }
  const options = [
    { value: "", label: t.t("projects.ownerNone") },
    ...items.map((m) => ({ value: m.userId, label: label(m) })),
    // an owner who was deactivated stays visible until someone else is chosen
    ...(ownerUserId && !current ? [{ value: ownerUserId, label: t.t("team.inactive") }] : []),
  ];
  return (
    <div className="project-owner">
      <SelectField
        label={t.t("projects.owner")}
        value={ownerUserId ?? ""}
        disabled={save.isPending || members.isLoading}
        onChange={(e) => save.mutate(e.target.value || null)}
        options={options}
      />
      {save.error ? <Alert title={errorMessage(t, save.error)} /> : null}
    </div>
  );
}

function Designs({ projectId }: { projectId: string }) {
  const { api, t } = useApp();
  const navigate = useNavigate();
  const [picked, setPicked] = useState<string[]>([]);
  const list = useQuery({ queryKey: ["designs", projectId], queryFn: () => api.designs.list(projectId) });
  const items = list.data?.items ?? [];
  // only designs still listed count (one may have been deleted since it was ticked)
  const chosen = picked.filter((id) => items.some((d) => d.id === id));
  const toggle = (id: string) =>
    setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  return (
    <Section
      title={t.t("designs.title")}
      action={
        <Link className="sp-button sp-button--secondary" to={`/projects/${projectId}/designs/new`}>
          {t.t("designs.new")}
        </Link>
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
                {items.length > 1 ? <th scope="col">{t.t("compare.selectColumn")}</th> : null}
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
                  {items.length > 1 ? (
                    <td>
                      <label className="sp-check sp-check--cell">
                        <input
                          type="checkbox"
                          checked={chosen.includes(d.id)}
                          onChange={() => toggle(d.id)}
                        />
                        <span className="sp-visually-hidden">{t.t("compare.select", { name: d.name })}</span>
                      </label>
                    </td>
                  ) : null}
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
      {items.length > 1 ? (
        <div className="sp-cluster" style={{ marginBlockStart: "var(--sp-space-3)" }}>
          <Button
            variant="secondary"
            disabled={chosen.length < 2 || chosen.length > MAX_COMPARED}
            onClick={() => navigate(`/projects/${projectId}/compare?ids=${chosen.join(",")}`)}
          >
            {t.t("compare.open")}
          </Button>
          <span className="sp-muted" aria-live="polite">
            {chosen.length > MAX_COMPARED ? t.t("compare.tooMany") : t.t("compare.hint")}
          </span>
        </div>
      ) : null}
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

type FileChoice = MeterAnswers;

/** Meter files saved on the project (F-05): uploaded once, used by any number of designs. */
function LoadProfiles({ projectId }: { projectId: string }) {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ name: string; file: MeterFileBody; choice: FileChoice } | null>(
    null,
  );
  const [fileError, setFileError] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ["load-profiles", projectId],
    queryFn: () => api.loadProfiles.list(projectId),
  });
  const upload = useMutation({
    mutationFn: (f: { name: string; file: MeterFileBody; choice: FileChoice }) =>
      api.loadProfiles.create(projectId, { name: f.name, ...f.file, ...f.choice }),
    onSuccess: async () => {
      setPending(null);
      await qc.invalidateQueries({ queryKey: ["load-profiles", projectId] });
      toast.show(t.t("profiles.saved"));
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.loadProfiles.remove(id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["load-profiles", projectId] });
      toast.show(t.t("profiles.deleted"));
    },
  });
  const xlsx = useMutation({
    mutationFn: async (p: { id: string; name: string }) =>
      saveBlob(await api.loadProfiles.exportXlsx(p.id), safeFileName(p.name, "xlsx")),
  });
  const retry = (extra: FileChoice) => {
    if (!pending) return;
    const next = { ...pending, choice: { ...pending.choice, ...extra } };
    setPending(next);
    upload.mutate(next);
  };
  const items = list.data?.items ?? [];

  return (
    <Section
      title={t.t("profiles.title")}
      action={
        <Button variant="secondary" busy={upload.isPending} onClick={() => input.current?.click()}>
          {upload.isPending ? t.t("profiles.uploading") : t.t("profiles.upload")}
        </Button>
      }
    >
      <input
        ref={input}
        type="file"
        accept={METER_FILE_ACCEPT}
        className="sp-visually-hidden"
        aria-label={t.t("profiles.upload")}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setFileError(null);
          upload.reset();
          let body: MeterFileBody;
          try {
            body = await readMeterFile(file);
          } catch (err) {
            if (!(err instanceof OldExcelError)) throw err;
            setFileError(t.t("errors.oldExcel"));
            return;
          }
          if ("xlsx" in body && file.size > MAX_METER_XLSX_BYTES) {
            setFileError(t.t("errors.code.FILE_TOO_LARGE"));
            return;
          }
          const next = { name: baseName(file.name), file: body, choice: {} };
          setPending(next);
          upload.mutate(next);
        }}
      />
      {fileError ? <Alert title={fileError} /> : null}
      {pending && meterQuestion(upload.error) ? (
        <MeterQuestions error={upload.error} answers={pending.choice} onAnswer={retry} />
      ) : upload.error ? (
        <Alert title={errorMessage(t, upload.error)} />
      ) : null}
      {list.data && items.length === 0 ? <EmptyState title={t.t("profiles.empty")} /> : null}
      {items.length > 0 ? (
        <TableScroll label={t.t("common.table", { name: t.t("profiles.title") })}>
          <table className="sp-table">
            <thead>
              <tr>
                <th scope="col">{t.t("profiles.name")}</th>
                <th scope="col">{t.t("profiles.period")}</th>
                <th scope="col" className="sp-num">
                  {t.t("profiles.total")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("profiles.coverage")}
                </th>
                <th scope="col">{t.t("holy.title")}</th>
                <th scope="col">Excel</th>
                <th scope="col">
                  <span className="sp-visually-hidden">{t.t("profiles.delete")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <th scope="row">
                    {p.name}
                    {p.quality.warnings.length > 0 ? (
                      <span className="sp-muted">
                        {" "}
                        ({t.t("profiles.notes", { n: p.quality.warnings.length })})
                      </span>
                    ) : null}
                  </th>
                  <td className="validity">
                    <bdi className="sp-num">{t.date(`${p.from}T12:00:00Z`)}</bdi>–
                    <bdi className="sp-num">{t.date(`${p.to}T12:00:00Z`)}</bdi>
                  </td>
                  <td className="sp-num">{t.kwh(p.totalKwh)}</td>
                  <td className="sp-num">{t.percent(p.coverage)}</td>
                  <td>
                    <Link to={`/holy/${p.id}`}>{t.t("holy.open")}</Link>
                  </td>
                  <td>
                    <Button
                      variant="quiet"
                      busy={xlsx.isPending && xlsx.variables?.id === p.id}
                      onClick={() => xlsx.mutate({ id: p.id, name: p.name })}
                      aria-label={t.t("export.xlsxFor", { name: p.name })}
                    >
                      {t.t("export.xlsx")}
                    </Button>
                  </td>
                  <td>
                    <Button
                      variant="quiet"
                      busy={remove.isPending && remove.variables === p.id}
                      onClick={() => remove.mutate(p.id)}
                    >
                      {t.t("profiles.delete")}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : null}
      {remove.error ? <Alert title={errorMessage(t, remove.error)} /> : null}
      {xlsx.error ? <Alert title={errorMessage(t, xlsx.error)} /> : null}
    </Section>
  );
}
