import type { ProjectStage } from "@spark/domain";
import type { MessageKey } from "@spark/i18n";
import {
  Alert,
  Button,
  Loading,
  PageHeader,
  Section,
  SelectField,
  TextAreaField,
  TextField,
  useToast,
} from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { errorMessage, useApp } from "../lib/context";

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
                    <span>{a.text}</span>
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
