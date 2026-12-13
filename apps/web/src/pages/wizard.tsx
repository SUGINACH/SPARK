import { ApiError, type JobDto, type WizardDto } from "@spark/api-client";
import {
  SizingWizardAnswers,
  nextQuestion,
  wizardQuestions,
  type SizingCandidate,
  type SizingResult,
  type SizingWizardAnswers as Answers,
  type WizardGoal,
  type WizardQuestionId,
  type WizardState,
} from "@spark/domain";
import type { MessageKey } from "@spark/i18n";
import {
  Alert,
  Button,
  Checkbox,
  Figures,
  Loading,
  PageHeader,
  Section,
  SelectField,
  TextField,
} from "@spark/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { AssumptionList } from "../components/assumptions";
import { errorMessage, useApp } from "../lib/context";

type Current = WizardQuestionId | "summary";

const num = (v: string): number | undefined => {
  const x = v.replace(/[,\s₪]/g, "");
  if (x === "") return undefined;
  const n = Number(x);
  return Number.isFinite(n) ? n : Number.NaN;
};
const str = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));

const capexOf = (c: SizingCandidate) => c.capexExVat.pv + c.capexExVat.storage + c.capexExVat.other;

const metric = (t: ReturnType<typeof useApp>["t"], v: number | null, kind: "ils" | "pct" | "years") =>
  v === null || !Number.isFinite(v)
    ? "—"
    : kind === "ils"
      ? t.ils(v)
      : kind === "pct"
        ? t.percent(v, 1)
        : t.t("designs.years", { n: Math.round(v * 10) / 10 });

/** Up to three of the exact candidates: the cheapest, the best by the objective and the largest. */
function wizardOptions(r: SizingResult) {
  const exact = [r.best, ...r.alternatives];
  const byCost = [...exact].sort((a, b) => capexOf(a) - capexOf(b));
  const bySize = [...exact].sort((a, b) => b.kwp + b.storageKwh - (a.kwp + a.storageKwh));
  const picks = [
    ["cheap", byCost[0]!],
    ["balanced", r.best],
    ["max", bySize[0]!],
  ] as const;
  const seen = new Set<string>();
  const out: { key: "cheap" | "balanced" | "max"; c: SizingCandidate }[] = [];
  for (const [key, c] of picks) {
    const id = `${c.kwp}|${c.storageKwh}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ key, c });
  }
  return out;
}

/** What stopped this option from growing: budget, connection, roof, regulation or the storage range. */
type Binding = "budget" | "connection" | "roof" | "storage" | "regulation" | "none";

function bindingOf(c: SizingCandidate, w: WizardDto, r: SizingResult): Binding {
  const capex = capexOf(c);
  if (w.limits.budgetExVat !== null && capex >= w.limits.budgetExVat * 0.995) return "budget";
  if (w.limits.connectionKva !== null && c.kwp >= w.limits.connectionKva * 0.995) return "connection";
  if (w.limits.roofKwp !== null && c.kwp >= w.limits.roofKwp * 0.995) return "roof";
  if (c.storageKwh >= w.limits.storageMaxKwh * 0.995) return "storage";
  const next = r.rows.find((x) => x.storageKwh === c.storageKwh && x.kwp > c.kwp && !x.feasible);
  if (next?.reason === "NO_TARIFF") return "regulation";
  return "none";
}

export function WizardPage() {
  const { id: projectId = "" } = useParams();
  const { api, t } = useApp();
  const qc = useQueryClient();
  const wizard = useQuery({ queryKey: ["wizard", projectId], queryFn: () => api.wizard.get(projectId) });
  const [answers, setAnswers] = useState<Answers | null>(null);
  const [current, setCurrent] = useState<Current>("state");
  const [jobId, setJobId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!wizard.data || answers) return;
    let a: Answers = wizard.data.answers;
    if (wizard.data.catalog.available) {
      if (a.costSource === undefined) a = { ...a, costSource: "catalog" };
    } else if (a.costSource !== "manual") {
      a = { ...a, costSource: "manual" };
    }
    setAnswers(a);
    setCurrent(nextQuestion(a) ?? "summary");
    setJobId(wizard.data.lastJobId);
  }, [wizard.data, answers]);

  useEffect(() => {
    headingRef.current?.focus();
  }, [current]);

  useEffect(() => {
    if (!answers || current === "summary") return;
    if (!wizardQuestions(answers).includes(current)) setCurrent(nextQuestion(answers) ?? "summary");
  }, [answers, current]);

  async function commit(next: Answers, move: Current) {
    setAnswers(next);
    setSaveError(null);
    setSaving(true);
    try {
      const dto = await api.wizard.save(projectId, next);
      qc.setQueryData(["wizard", projectId], dto);
      setCurrent(move);
    } catch (e) {
      setSaveError(errorMessage(t, e));
    } finally {
      setSaving(false);
    }
  }

  function patch(p: Partial<Answers>) {
    if (!answers) return;
    const parsed = SizingWizardAnswers.safeParse({
      ...answers,
      ...p,
      skipped: answers.skipped.filter((id) => !(id in p)),
    });
    if (!parsed.success) {
      setSaveError(t.t("errors.validation"));
      return;
    }
    void commit(parsed.data, nextQuestion(parsed.data) ?? "summary");
  }

  function skipCurrent() {
    if (!answers || current === "summary") return;
    const parsed = SizingWizardAnswers.safeParse({
      ...answers,
      skipped: [...answers.skipped, current],
    });
    if (!parsed.success) return;
    void commit(parsed.data, nextQuestion(parsed.data) ?? "summary");
  }

  function back() {
    if (!answers) return;
    const qs = wizardQuestions(answers);
    if (current === "summary") {
      setCurrent(qs[qs.length - 1] ?? "state");
      return;
    }
    const i = qs.indexOf(current);
    if (i > 0) setCurrent(qs[i - 1]!);
  }

  async function run() {
    setRunning(true);
    setRunError(null);
    try {
      const job = await api.wizard.run(projectId);
      setJobId(job.id);
      void qc.invalidateQueries({ queryKey: ["wizard", projectId] });
    } catch (e) {
      setRunError(errorMessage(t, e));
      if (e instanceof ApiError && e.code === "WIZARD_NOT_READY") {
        const details = e.details as { code?: string; question?: string } | undefined;
        if (details?.code === "COSTS_REQUIRED" && answers) {
          setAnswers({ ...answers, costSource: "manual" });
          setCurrent("costs");
        } else if (details?.code === "SIZE_REQUIRED") {
          setCurrent("size");
        } else if (details?.question) {
          setCurrent(details.question as WizardQuestionId);
        }
      }
    } finally {
      setRunning(false);
    }
  }

  if (wizard.isLoading) return <Loading label={t.t("common.loading")} />;
  if (wizard.error || !wizard.data || !answers) {
    return <Alert title={errorMessage(t, wizard.error)} />;
  }
  const w = wizard.data;
  const questions = wizardQuestions(answers);
  const index = current === "summary" ? questions.length : questions.indexOf(current) + 1;
  const question = current === "summary" ? null : current;

  return (
    <>
      <PageHeader title={t.t("wizard.title")} lead={t.t("wizard.lead")} />
      <p style={{ marginBlockEnd: "var(--sp-space-5)" }}>
        <Link to={`/projects/${projectId}?tab=sizing`}>{t.t("designs.back")}</Link>
      </p>
      {jobId ? (
        <WizardJob
          projectId={projectId}
          jobId={jobId}
          wizard={w}
          onAgain={() => {
            setJobId(null);
            setCurrent(nextQuestion(answers) ?? "summary");
          }}
        />
      ) : current === "summary" ? (
        <Summary w={w} running={running} runError={runError} onRun={() => void run()} onBack={back} />
      ) : (
        <Step
          key={question!}
          id={question!}
          n={index}
          total={questions.length}
          headingRef={headingRef}
          onSkip={skipCurrent}
          onBack={back}
          canBack={index > 1}
        >
          <WizardQuestion id={question!} answers={answers} wizard={w} saving={saving} onPatch={patch} />
        </Step>
      )}
      {saveError ? (
        <div aria-live="polite">
          <Alert title={saveError} />
        </div>
      ) : null}
    </>
  );
}

function Step({
  id,
  n,
  total,
  headingRef,
  onSkip,
  onBack,
  canBack,
  children,
}: {
  id: WizardQuestionId;
  n: number;
  total: number;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onSkip: () => void;
  onBack: () => void;
  canBack: boolean;
  children: ReactNode;
}) {
  const { t } = useApp();
  const headingId = useId();
  // before the browser paints, so a screen reader announces the new step at once
  useLayoutEffect(() => {
    headingRef.current?.focus();
  }, [headingRef]);
  return (
    <section className="wizard-step" aria-labelledby={headingId}>
      <p className="wizard-progress">{t.t("wizard.progress", { n, total })}</p>
      <h2 id={headingId} ref={headingRef} tabIndex={-1}>
        {t.t(`wizard.q.${id}` as MessageKey)}
      </h2>
      {children}
      <div className="sp-form__actions wizard-nav">
        <Button onClick={onBack} disabled={!canBack}>
          {t.t("wizard.back")}
        </Button>
        <Button onClick={onSkip}>{t.t("wizard.skip")}</Button>
      </div>
    </section>
  );
}

function WizardQuestion({
  id,
  answers,
  wizard,
  saving,
  onPatch,
}: {
  id: WizardQuestionId;
  answers: Answers;
  wizard: WizardDto;
  saving: boolean;
  onPatch: (p: Partial<Answers>) => void;
}) {
  switch (id) {
    case "state":
      return <StateQ initial={answers.state} saving={saving} onPatch={onPatch} />;
    case "existingPv":
      return <ExistingPvQ initial={answers.existingPv} saving={saving} onPatch={onPatch} />;
    case "existingStorage":
      return <ExistingStorageQ initial={answers.existingStorage} saving={saving} onPatch={onPatch} />;
    case "goals":
      return <GoalsQ initial={answers.goals} saving={saving} onPatch={onPatch} />;
    case "propertyType":
      return <PropertyQ initial={answers.propertyType} saving={saving} onPatch={onPatch} />;
    case "consumption":
      return (
        <ConsumptionQ
          initial={answers.consumption}
          profiles={wizard.profiles}
          saving={saving}
          onPatch={onPatch}
        />
      );
    case "size":
      return <SizeQ initial={answers.size} saving={saving} onPatch={onPatch} />;
    case "timing":
      return <TimingQ initial={answers.timing} saving={saving} onPatch={onPatch} />;
    case "site":
      return <SiteQ initial={answers.site} saving={saving} onPatch={onPatch} />;
    case "connection":
      return <ConnectionQ initial={answers.connection} saving={saving} onPatch={onPatch} />;
    case "backup":
      return <BackupQ initial={answers.backup} saving={saving} onPatch={onPatch} />;
    case "budget":
      return <BudgetQ initial={answers.budget} saving={saving} onPatch={onPatch} />;
    case "vat":
      return <VatQ initial={answers.vat} saving={saving} onPatch={onPatch} />;
    case "costs":
      return <CostsQ initial={answers.costs} saving={saving} onPatch={onPatch} />;
  }
}

function Actions({ busy }: { busy: boolean }) {
  const { t } = useApp();
  return (
    <div className="sp-form__actions">
      <Button type="submit" variant="primary" busy={busy}>
        {t.t("wizard.next")}
      </Button>
    </div>
  );
}

function StateQ({
  initial,
  saving,
  onPatch,
}: {
  initial: WizardState | undefined;
  saving: boolean;
  onPatch: (p: Partial<Answers>) => void;
}) {
  const { t } = useApp();
  const [v, setV] = useState<WizardState | undefined>(initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (v) onPatch({ state: v });
  };
  return (
    <form onSubmit={submit}>
      <fieldset className="sp-fieldset">
        <legend className="sp-visually-hidden">{t.t("wizard.q.state")}</legend>
        {(["none", "pv", "storage", "both"] as const).map((s) => (
          <label key={s} className="sp-check">
            <input type="radio" name="wizard-state" checked={v === s} onChange={() => setV(s)} />
            {t.t(`wizard.state.${s}`)}
          </label>
        ))}
      </fieldset>
      <Actions busy={saving} />
    </form>
  );
}

function ExistingPvQ({
  initial,
  saving,
  onPatch,
}: {
  initial: Answers["existingPv"];
  saving: boolean;
  onPatch: (p: Partial<Answers>) => void;
}) {
  const { t } = useApp();
  const [kwp, setKwp] = useState(str(initial?.kwp));
  const [inverterKva, setInverterKva] = useState(str(initial?.inverterKva));
  const [year, setYear] = useState(str(initial?.year));
  const [arrangement, setArrangement] = useState<string>(initial?.arrangement ?? "");
  const [panelCount, setPanelCount] = useState(str(initial?.panelCount));
  const [panelWatts, setPanelWatts] = useState(str(initial?.panelWatts));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = (v: string) => num(v);
    const k =
      n(kwp) ?? (n(panelCount) && n(panelWatts) ? (n(panelCount)! * n(panelWatts)!) / 1000 : undefined);
    onPatch({
      existingPv: {
        ...(k !== undefined ? { kwp: k } : {}),
        ...(n(inverterKva) !== undefined ? { inverterKva: n(inverterKva) } : {}),
        ...(n(year) !== undefined ? { year: n(year) } : {}),
        ...(arrangement
          ? { arrangement: arrangement as "netMetering" | "selfConsumptionSurplus" | "fullSale" }
          : {}),
        ...(n(panelCount) !== undefined ? { panelCount: n(panelCount) } : {}),
        ...(n(panelWatts) !== undefined ? { panelWatts: n(panelWatts) } : {}),
      },
    });
  };
  return (
    <form onSubmit={submit}>
      <div className="sp-form__row">
        <TextField
          label={t.t("wizard.existingPv.kwp")}
          value={kwp}
          onChange={(e) => setKwp(e.target.value)}
          inputMode="decimal"
          dir="ltr"
          optionalLabel={t.t("common.optional")}
        />
        <TextField
          label={t.t("wizard.existingPv.inverterKva")}
          value={inverterKva}
          onChange={(e) => setInverterKva(e.target.value)}
          inputMode="decimal"
          dir="ltr"
          optionalLabel={t.t("common.optional")}
        />
      </div>
      <div className="sp-form__row">
        <TextField
          label={t.t("wizard.existingPv.year")}
          value={year}
          onChange={(e) => setYear(e.target.value)}
          inputMode="numeric"
          dir="ltr"
          optionalLabel={t.t("common.optional")}
        />
        <SelectField
          label={t.t("wizard.existingPv.arrangement")}
          value={arrangement}
          onChange={(e) => setArrangement(e.target.value)}
          options={[
            { value: "", label: "—" },
            { value: "netMetering", label: t.t("wizard.arrangement.netMetering") },
            { value: "selfConsumptionSurplus", label: t.t("wizard.arrangement.selfConsumptionSurplus") },
            { value: "fullSale", label: t.t("wizard.arrangement.fullSale") },
          ]}
        />
      </div>
      <div className="sp-form__row">
        <TextField
          label={t.t("wizard.existingPv.panelCount")}
          value={panelCount}
          onChange={(e) => setPanelCount(e.target.value)}
          inputMode="numeric"
          dir="ltr"
          optionalLabel={t.t("common.optional")}
        />
        <TextField
          label={t.t("wizard.existingPv.panelWatts")}
          value={panelWatts}
          onChange={(e) => setPanelWatts(e.target.value)}
          inputMode="numeric"
          dir="ltr"
          optionalLabel={t.t("common.optional")}
        />
      </div>
      <Actions busy={saving} />
    </form>
  );
}

function ExistingStorageQ({
  initial,
  saving,
  onPatch,
}: {
  initial: Answers["existingStorage"];
  saving: boolean;
  onPatch: (p: Partial<Answers>) => void;
}) {
  const { t } = useApp();
  const [usable, setUsable] = useState(str(initial?.usableKwh));
  const [power, setPower] = useState(str(initial?.powerKw));
  const [year, setYear] = useState(str(initial?.year));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onPatch({
      existingStorage: {
        ...(num(usable) !== undefined ? { usableKwh: num(usable) } : {}),
        ...(num(power) !== undefined ? { powerKw: num(power) } : {}),
        ...(num(year) !== undefined ? { year: num(year) } : {}),
      },
    });
  };
  return (
    <form onSubmit={submit}>
      <div className="sp-form__row">
        <TextField
          label={t.t("wizard.existingStorage.usableKwh")}
          value={usable}
          onChange={(e) => setUsable(e.target.value)}
          inputMode="decimal"
          dir="ltr"
          optionalLabel={t.t("common.optional")}
        />
        <TextField
          label={t.t("wizard.existingStorage.powerKw")}
          value={power}
          onChange={(e) => setPower(e.target.value)}
          inputMode="decimal"
          dir="ltr"
          optionalLabel={t.t("common.optional")}
        />
        <TextField
          label={t.t("wizard.existingStorage.year")}
          value={year}
          onChange={(e) => setYear(e.target.value)}
          inputMode="numeric"
          dir="ltr"
          optionalLabel={t.t("common.optional")}
        />
      </div>
      <Actions busy={saving} />
    </form>
  );
}

function GoalsQ({
  initial,
  saving,
  onPatch,
}: {
  initial: WizardGoal[] | undefined;
  saving: boolean;
  onPatch: (p: Partial<Answers>) => void;
}) {
  const { t } = useApp();
  const [goals, setGoals] = useState<WizardGoal[]>(initial ?? []);
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (goals.length === 0) {
      setError(t.t("errors.required"));
      return;
    }
    onPatch({ goals });
  };
  return (
    <form onSubmit={submit}>
      {(["bill", "sale", "backup", "shabbat", "independence"] as const).map((g) => (
        <Checkbox
          key={g}
          label={t.t(`wizard.goal.${g}`)}
          checked={goals.includes(g)}
          onChange={(e) => setGoals((old) => (e.target.checked ? [...old, g] : old.filter((x) => x !== g)))}
        />
      ))}
      {goals.includes("shabbat") ? <Alert tone="info" title={t.t("wizard.shabbatNote")} /> : null}
      <div aria-live="polite">{error ? <Alert title={error} /> : null}</div>
      <Actions busy={saving} />
    </form>
  );
}

function PropertyQ({
  initial,
  saving,
  onPatch,
}: {
  initial: Answers["propertyType"];
  saving: boolean;
  onPatch: (p: Partial<Answers>) => void;
}) {
  const { t } = useApp();
  const [v, setV] = useState<NonNullable<Answers["propertyType"]> | undefined>(initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (v) onPatch({ propertyType: v });
  };
  return (
    <form onSubmit={submit}>
      <fieldset className="sp-fieldset">
        <legend className="sp-visually-hidden">{t.t("wizard.q.propertyType")}</legend>
        {(["residential", "business", "institution", "agricultural", "industrial"] as const).map((p) => (
          <label key={p} className="sp-check">
            <input type="radio" name="wizard-property" checked={v === p} onChange={() => setV(p)} />
            {t.t(`wizard.property.${p}`)}
          </label>
        ))}
      </fieldset>
      <Actions busy={saving} />
    </form>
  );
}

function ConsumptionQ({
  initial,
  profiles,
  saving,
  onPatch,
}: {
  initial: Answers["consumption"];
  profiles: { id: string; name: string }[];
  saving: boolean;
  onPatch: (p: Partial<Answers>) => void;
}) {
  const { t } = useApp();
  const [kind, setKind] = useState<"iec" | "annual" | "bill" | "unknown">(initial?.kind ?? "annual");
  const [profileId, setProfileId] = useState(initial?.kind === "iec" ? initial.profileId : "");
  const [annual, setAnnual] = useState(str(initial?.kind === "annual" ? initial.annualKwh : undefined));
  const [monthly, setMonthly] = useState(str(initial?.kind === "bill" ? initial.monthlyIls : undefined));
  const [includesVat, setIncludesVat] = useState(initial?.kind === "bill" ? initial.includesVat : true);
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (kind === "iec") {
      if (!profileId) {
        setError(t.t("wizard.profileMissing"));
        return;
      }
      onPatch({ consumption: { kind, profileId } });
      return;
    }
    if (kind === "annual") {
      const n = num(annual);
      if (!n || n <= 0) {
        setError(t.t("errors.required"));
        return;
      }
      onPatch({ consumption: { kind, annualKwh: n } });
      return;
    }
    if (kind === "bill") {
      const n = num(monthly);
      if (!n || n <= 0) {
        setError(t.t("errors.required"));
        return;
      }
      onPatch({ consumption: { kind, monthlyIls: n, includesVat } });
      return;
    }
    onPatch({ consumption: { kind: "unknown" } });
  };
  return (
    <form onSubmit={submit}>
      <fieldset className="sp-fieldset">
        <legend className="sp-visually-hidden">{t.t("wizard.q.consumption")}</legend>
        {(["iec", "annual", "bill", "unknown"] as const).map((k) => (
          <label key={k} className="sp-check">
            <input type="radio" name="wizard-consumption" checked={kind === k} onChange={() => setKind(k)} />
            {t.t(`wizard.consumption.${k}`)}
          </label>
        ))}
      </fieldset>
      {kind === "iec" ? (
        profiles.length > 0 ? (
          <SelectField
            label={t.t("wizard.consumption.profile")}
            value={profileId}
            onChange={(e) => setProfileId(e.target.value)}
            options={[{ value: "", label: "—" }, ...profiles.map((p) => ({ value: p.id, label: p.name }))]}
          />
        ) : (
          <Alert tone="warn" title={t.t("wizard.profileMissing")} />
        )
      ) : null}
      {kind === "annual" ? (
        <TextField
          label={t.t("wizard.consumption.annualKwh")}
          value={annual}
          onChange={(e) => setAnnual(e.target.value)}
          inputMode="decimal"
          dir="ltr"
        />
      ) : null}
      {kind === "bill" ? (
        <>
          <TextField
            label={t.t("wizard.consumption.monthlyIls")}
            value={monthly}
            onChange={(e) => setMonthly(e.target.value)}
            inputMode="decimal"
            dir="ltr"
          />
          <Checkbox
            label={t.t("wizard.consumption.includesVat")}
            checked={includesVat}
            onChange={(e) => setIncludesVat(e.target.checked)}
          />
        </>
      ) : null}
      <div aria-live="polite">{error ? <Alert title={error} /> : null}</div>
      <Actions busy={saving} />
    </form>
  );
}

function SizeQ({
  initial,
  saving,
  onPatch,
}: {
  initial: Answers["size"];
  saving: boolean;
  onPatch: (p: Partial<Answers>) => void;
}) {
  const { t } = useApp();
  const [area, setArea] = useState(str(initial?.floorAreaM2));
  const [residents, setResidents] = useState(str(initial?.residents));
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const a = num(area);
    const r = num(residents);
    if ((!a || a <= 0) && (!r || r <= 0)) {
      setError(t.t("errors.required"));
      return;
    }
    onPatch({
      size: {
        ...(a && a > 0 ? { floorAreaM2: a } : {}),
        ...(r && r > 0 ? { residents: Math.round(r) } : {}),
      },
    });
  };
  return (
    <form onSubmit={submit}>
      <div className="sp-form__row">
        <TextField
          label={t.t("wizard.size.floorAreaM2")}
          value={area}
          onChange={(e) => setArea(e.target.value)}
          inputMode="decimal"
          dir="ltr"
          optionalLabel={t.t("common.optional")}
        />
        <TextField
          label={t.t("wizard.size.residents")}
          value={residents}
          onChange={(e) => setResidents(e.target.value)}
          inputMode="numeric"
          dir="ltr"
          optionalLabel={t.t("common.optional")}
        />
      </div>
      <div aria-live="polite">{error ? <Alert title={error} /> : null}</div>
      <Actions busy={saving} />
    </form>
  );
}

function TimingQ({
  initial,
  saving,
  onPatch,
}: {
  initial: Answers["timing"];
  saving: boolean;
  onPatch: (p: Partial<Answers>) => void;
}) {
  const { t } = useApp();
  const [v, setV] = useState<NonNullable<Answers["timing"]> | undefined>(initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (v) onPatch({ timing: v });
  };
  return (
    <form onSubmit={submit}>
      <fieldset className="sp-fieldset">
        <legend className="sp-visually-hidden">{t.t("wizard.q.timing")}</legend>
        {(["day", "eveningNight", "aroundTheClock", "shabbat"] as const).map((x) => (
          <label key={x} className="sp-check">
            <input type="radio" name="wizard-timing" checked={v === x} onChange={() => setV(x)} />
            {t.t(`wizard.timing.${x}`)}
          </label>
        ))}
      </fieldset>
      <Actions busy={saving} />
    </form>
  );
}

function SiteQ({
  initial,
  saving,
  onPatch,
}: {
  initial: Answers["site"];
  saving: boolean;
  onPatch: (p: Partial<Answers>) => void;
}) {
  const { t } = useApp();
  const [area, setArea] = useState(str(initial?.areaM2));
  const [roof, setRoof] = useState<string>(initial?.roofType ?? "");
  const [shading, setShading] = useState<string>(initial?.shading ?? "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onPatch({
      site: {
        ...(num(area) !== undefined ? { areaM2: num(area) } : {}),
        ...(roof ? { roofType: roof as "flat" | "pitched" | "other" } : {}),
        ...(shading ? { shading: shading as "none" | "partial" | "heavy" } : {}),
      },
    });
  };
  return (
    <form onSubmit={submit}>
      <TextField
        label={t.t("wizard.site.areaM2")}
        value={area}
        onChange={(e) => setArea(e.target.value)}
        inputMode="decimal"
        dir="ltr"
        optionalLabel={t.t("common.optional")}
      />
      <div className="sp-form__row">
        <SelectField
          label={t.t("wizard.site.roofType")}
          value={roof}
          onChange={(e) => setRoof(e.target.value)}
          options={[
            { value: "", label: "—" },
            { value: "flat", label: t.t("wizard.roof.flat") },
            { value: "pitched", label: t.t("wizard.roof.pitched") },
            { value: "other", label: t.t("wizard.roof.other") },
          ]}
        />
        <SelectField
          label={t.t("wizard.site.shading")}
          value={shading}
          onChange={(e) => setShading(e.target.value)}
          options={[
            { value: "", label: "—" },
            { value: "none", label: t.t("wizard.shading.none") },
            { value: "partial", label: t.t("wizard.shading.partial") },
            { value: "heavy", label: t.t("wizard.shading.heavy") },
          ]}
        />
      </div>
      <Actions busy={saving} />
    </form>
  );
}

function ConnectionQ({
  initial,
  saving,
  onPatch,
}: {
  initial: Answers["connection"];
  saving: boolean;
  onPatch: (p: Partial<Answers>) => void;
}) {
  const { t } = useApp();
  const [kind, setKind] = useState<"3x25" | "3x40" | "3x63" | "other" | "unknown">(
    initial?.kind ?? "unknown",
  );
  const [amps, setAmps] = useState(str(initial?.kind === "other" ? initial.amps : undefined));
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (kind === "other") {
      const n = num(amps);
      if (!n || n <= 0) {
        setError(t.t("errors.required"));
        return;
      }
      onPatch({ connection: { kind, amps: n } });
      return;
    }
    onPatch({ connection: { kind } });
  };
  return (
    <form onSubmit={submit}>
      <fieldset className="sp-fieldset">
        <legend className="sp-visually-hidden">{t.t("wizard.q.connection")}</legend>
        {(["3x25", "3x40", "3x63", "other", "unknown"] as const).map((k) => (
          <label key={k} className="sp-check">
            <input type="radio" name="wizard-connection" checked={kind === k} onChange={() => setKind(k)} />
            {t.t(`wizard.connection.${k}`)}
          </label>
        ))}
      </fieldset>
      {kind === "other" ? (
        <TextField
          label={t.t("wizard.connection.amps")}
          value={amps}
          onChange={(e) => setAmps(e.target.value)}
          inputMode="numeric"
          dir="ltr"
        />
      ) : null}
      <div aria-live="polite">{error ? <Alert title={error} /> : null}</div>
      <Actions busy={saving} />
    </form>
  );
}

function BackupQ({
  initial,
  saving,
  onPatch,
}: {
  initial: Answers["backup"];
  saving: boolean;
  onPatch: (p: Partial<Answers>) => void;
}) {
  const { t } = useApp();
  const [kw, setKw] = useState(str(initial?.criticalKw));
  const [hours, setHours] = useState(str(initial?.hours));
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const k = num(kw);
    const h = num(hours);
    if (!k || k <= 0 || !h || h <= 0) {
      setError(t.t("errors.required"));
      return;
    }
    onPatch({ backup: { criticalKw: k, hours: h } });
  };
  return (
    <form onSubmit={submit}>
      <div className="sp-form__row">
        <TextField
          label={t.t("wizard.backup.criticalKw")}
          value={kw}
          onChange={(e) => setKw(e.target.value)}
          inputMode="decimal"
          dir="ltr"
        />
        <TextField
          label={t.t("wizard.backup.hours")}
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          inputMode="decimal"
          dir="ltr"
        />
      </div>
      <div aria-live="polite">{error ? <Alert title={error} /> : null}</div>
      <Actions busy={saving} />
    </form>
  );
}

function BudgetQ({
  initial,
  saving,
  onPatch,
}: {
  initial: Answers["budget"];
  saving: boolean;
  onPatch: (p: Partial<Answers>) => void;
}) {
  const { t } = useApp();
  const [max, setMax] = useState(str(initial?.maxIls));
  const [includesVat, setIncludesVat] = useState(initial?.includesVat ?? true);
  const [funding, setFunding] = useState<"cash" | "loan">("cash");
  const [rate, setRate] = useState(str(initial?.loan?.rate));
  const [years, setYears] = useState(str(initial?.loan?.years));
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const n = num(max);
    if (!n || n <= 0) {
      setError(t.t("errors.required"));
      return;
    }
    if (funding === "loan") {
      const r = num(rate);
      const y = num(years);
      if (r === undefined || !y || y <= 0) {
        setError(t.t("errors.required"));
        return;
      }
      onPatch({ budget: { maxIls: n, includesVat, loan: { rate: r, years: Math.round(y) } } });
      return;
    }
    onPatch({ budget: { maxIls: n, includesVat, loan: null } });
  };
  return (
    <form onSubmit={submit}>
      <TextField
        label={t.t("wizard.budget.maxIls")}
        value={max}
        onChange={(e) => setMax(e.target.value)}
        inputMode="decimal"
        dir="ltr"
      />
      <Checkbox
        label={t.t("wizard.budget.includesVat")}
        checked={includesVat}
        onChange={(e) => setIncludesVat(e.target.checked)}
      />
      <fieldset className="sp-fieldset">
        <legend className="sp-visually-hidden">{t.t("wizard.budget.funding")}</legend>
        {(["cash", "loan"] as const).map((f) => (
          <label key={f} className="sp-check">
            <input
              type="radio"
              name="wizard-funding"
              checked={funding === f}
              onChange={() => setFunding(f)}
            />
            {t.t(f === "cash" ? "wizard.loanCash" : "wizard.loan")}
          </label>
        ))}
      </fieldset>
      {funding === "loan" ? (
        <div className="sp-form__row">
          <TextField
            label={t.t("wizard.loanRate")}
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            inputMode="decimal"
            dir="ltr"
          />
          <TextField
            label={t.t("wizard.loanYears")}
            value={years}
            onChange={(e) => setYears(e.target.value)}
            inputMode="numeric"
            dir="ltr"
          />
        </div>
      ) : null}
      <div aria-live="polite">{error ? <Alert title={error} /> : null}</div>
      <Actions busy={saving} />
    </form>
  );
}

function VatQ({
  initial,
  saving,
  onPatch,
}: {
  initial: Answers["vat"];
  saving: boolean;
  onPatch: (p: Partial<Answers>) => void;
}) {
  const { t } = useApp();
  const [v, setV] = useState<NonNullable<Answers["vat"]> | undefined>(initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (v) onPatch({ vat: v });
  };
  return (
    <form onSubmit={submit}>
      <p className="sp-muted">{t.t("wizard.vatNote")}</p>
      <fieldset className="sp-fieldset">
        <legend className="sp-visually-hidden">{t.t("wizard.q.vat")}</legend>
        {(["yes", "no"] as const).map((x) => (
          <label key={x} className="sp-check">
            <input type="radio" name="wizard-vat" checked={v === x} onChange={() => setV(x)} />
            {t.t(`wizard.vat.${x}`)}
          </label>
        ))}
      </fieldset>
      <Actions busy={saving} />
    </form>
  );
}

function CostsQ({
  initial,
  saving,
  onPatch,
}: {
  initial: Answers["costs"];
  saving: boolean;
  onPatch: (p: Partial<Answers>) => void;
}) {
  const { t } = useApp();
  const [pvPerKwp, setPvPerKwp] = useState(str(initial?.pvPerKwp));
  const [storagePerKwh, setStoragePerKwh] = useState(str(initial?.storagePerKwh));
  const [pvFixed, setPvFixed] = useState(str(initial?.pvFixed));
  const [storageFixed, setStorageFixed] = useState(str(initial?.storageFixed));
  const [otherFixed, setOtherFixed] = useState(str(initial?.otherFixed));
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const pv = num(pvPerKwp);
    if (!pv || pv <= 0) {
      setError(t.t("errors.required"));
      return;
    }
    onPatch({
      costSource: "manual",
      costs: {
        pvPerKwp: pv,
        storagePerKwh: num(storagePerKwh) ?? 0,
        pvFixed: num(pvFixed) ?? 0,
        storageFixed: num(storageFixed) ?? 0,
        otherFixed: num(otherFixed) ?? 0,
      },
    });
  };
  return (
    <form onSubmit={submit}>
      <p className="sp-muted">{t.t("wizard.costsNote")}</p>
      <div className="sp-form__row">
        <TextField
          label={t.t("wizard.costs.pvPerKwp")}
          value={pvPerKwp}
          onChange={(e) => setPvPerKwp(e.target.value)}
          inputMode="decimal"
          dir="ltr"
        />
        <TextField
          label={t.t("wizard.costs.storagePerKwh")}
          value={storagePerKwh}
          onChange={(e) => setStoragePerKwh(e.target.value)}
          inputMode="decimal"
          dir="ltr"
        />
      </div>
      <div className="sp-form__row">
        <TextField
          label={t.t("wizard.costs.pvFixed")}
          value={pvFixed}
          onChange={(e) => setPvFixed(e.target.value)}
          inputMode="decimal"
          dir="ltr"
        />
        <TextField
          label={t.t("wizard.costs.storageFixed")}
          value={storageFixed}
          onChange={(e) => setStorageFixed(e.target.value)}
          inputMode="decimal"
          dir="ltr"
        />
        <TextField
          label={t.t("wizard.costs.otherFixed")}
          value={otherFixed}
          onChange={(e) => setOtherFixed(e.target.value)}
          inputMode="decimal"
          dir="ltr"
        />
      </div>
      <div aria-live="polite">{error ? <Alert title={error} /> : null}</div>
      <Actions busy={saving} />
    </form>
  );
}

function Summary({
  w,
  running,
  runError,
  onRun,
  onBack,
}: {
  w: WizardDto;
  running: boolean;
  runError: string | null;
  onRun: () => void;
  onBack: () => void;
}) {
  const { t } = useApp();
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  return (
    <Section title={t.t("wizard.summary")} headingRef={headingRef}>
      <p>{t.t("wizard.summaryNote")}</p>
      <p>
        {t.t("wizard.confidence")}: {t.t(`wizard.confidence.${w.confidence}`)}
      </p>
      <AssumptionList assumptions={w.assumptions} warnings={[]} />
      {runError ? <Alert title={runError} /> : null}
      <div className="sp-form__actions">
        <Button onClick={onBack}>{t.t("wizard.back")}</Button>
        <Button variant="primary" onClick={onRun} busy={running}>
          {t.t("wizard.run")}
        </Button>
      </div>
    </Section>
  );
}

function WizardJob({
  projectId,
  jobId,
  wizard,
  onAgain,
}: {
  projectId: string;
  jobId: string;
  wizard: WizardDto;
  onAgain: () => void;
}) {
  const { api, t } = useApp();
  const job = useQuery({
    queryKey: ["job", jobId],
    queryFn: () => api.jobs.get(jobId),
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === "queued" || s === "running" ? 1000 : false;
    },
  });
  if (job.isLoading) return <Loading label={t.t("common.loading")} />;
  if (job.error || !job.data) return <Alert title={errorMessage(t, job.error)} />;
  const j = job.data;
  if (j.status === "queued" || j.status === "running") {
    return (
      <div className="sizing-progress" aria-live="polite">
        <p>{t.t("wizard.running")}</p>
        <progress max={1} value={j.progress} />
        <p className="sp-muted">{t.percent(j.progress)}</p>
      </div>
    );
  }
  if (j.status === "failed" || !j.result) {
    const code = j.error?.code ?? "";
    const known = ["NO_FEASIBLE", "TIMEOUT", "INTERRUPTED"].includes(code);
    return (
      <>
        <Alert title={t.t(known ? (`sizing.error.${code}` as MessageKey) : "sizing.error.other")} />
        <div className="sp-form__actions">
          <Button variant="primary" onClick={onAgain}>
            {t.t("wizard.again")}
          </Button>
        </div>
      </>
    );
  }
  return <WizardResult projectId={projectId} job={j} result={j.result} wizard={wizard} onAgain={onAgain} />;
}

function WizardResult({
  projectId,
  job,
  result,
  wizard,
  onAgain,
}: {
  projectId: string;
  job: JobDto;
  result: SizingResult;
  wizard: WizardDto;
  onAgain: () => void;
}) {
  const { t } = useApp();
  const options = wizardOptions(result);
  const exact = [result.best, ...result.alternatives];
  const low = wizard.confidence === "low";
  return (
    <>
      <Section
        title={t.t("wizard.resultTitle")}
        action={
          <Button variant="secondary" onClick={onAgain}>
            {t.t("wizard.again")}
          </Button>
        }
      >
        <p className="sp-muted">{t.t("wizard.resultLead")}</p>
        <div className="wizard-options">
          {options.map(({ key, c }) => {
            const pick = exact.findIndex((x) => x.kwp === c.kwp && x.storageKwh === c.storageKwh);
            const capex = capexOf(c);
            // the gross price always includes VAT; the customer's net cost depends on reclaiming it
            const inclVat = capex * (1 + wizard.vatRate);
            return (
              <article key={key} className="wizard-option">
                <h3>{t.t(`wizard.option.${key}`)}</h3>
                <Figures
                  items={[
                    {
                      label: t.t("wizard.kwp"),
                      value: t.t("unit.kwp", { n: t.number(c.kwp, 1) }),
                    },
                    {
                      label: t.t("wizard.kwh"),
                      value:
                        c.storageKwh > 0
                          ? t.t("unit.kwh", { n: t.number(c.storageKwh, 1) })
                          : t.t("sizing.noStorage"),
                    },
                    {
                      label: t.t("wizard.kw"),
                      value: c.batteryKw > 0 ? t.number(c.batteryKw, 1) : "—",
                    },
                    {
                      label: t.t("wizard.kva"),
                      value: c.inverterKva !== null ? t.number(c.inverterKva, 1) : "—",
                    },
                    {
                      label: t.t("wizard.annualProduction"),
                      value: t.t("unit.kwh", { n: t.number(c.annualPvKwh, 0) }),
                    },
                    {
                      label: t.t("wizard.selfConsumption"),
                      value: c.selfConsumptionShare === null ? "—" : t.percent(c.selfConsumptionShare, 0),
                    },
                    {
                      label: t.t("wizard.billSavings"),
                      value: c.billSavingsIls === null ? "—" : t.ils(c.billSavingsIls),
                    },
                    {
                      label: t.t("wizard.income"),
                      value: c.year1IncomeIls === null ? "—" : t.ils(c.year1IncomeIls),
                    },
                    { label: t.t("wizard.investmentExVat"), value: t.ils(capex) },
                    { label: t.t("wizard.investmentInclVat"), value: t.ils(inclVat) },
                    {
                      label: t.t("wizard.payback"),
                      value: metric(t, c.paybackYears, "years"),
                    },
                    { label: t.t("wizard.irr"), value: metric(t, c.irr, "pct") },
                    { label: t.t("wizard.npv"), value: metric(t, c.npvIls, "ils") },
                  ]}
                />
                <p>
                  {t.t("wizard.binding")}: {t.t(`wizard.binding.${bindingOf(c, wizard, result)}`)}
                </p>
                {low ? <p className="sp-badge sp-badge--estimate">{t.t("wizard.estimate")}</p> : null}
                <p>
                  <Link
                    to={`/projects/${projectId}/designs/new?sizing=${job.id}&pick=${pick <= 0 ? 0 : pick}${low ? "&estimate=1" : ""}`}
                  >
                    {low ? t.t("wizard.saveDesignEstimate") : t.t("wizard.saveDesign")}
                  </Link>
                </p>
              </article>
            );
          })}
        </div>
      </Section>

      <Section title={t.t("wizard.confidence")}>
        <p>
          <strong>{t.t(`wizard.confidence.${wizard.confidence}`)}</strong>
        </p>
        <p className="sp-muted">{t.t(`wizard.confidenceNote.${wizard.confidence}`)}</p>
        {wizard.flags.map((f) => (
          <Alert key={f} tone={f === "SHABBAT_NOTE" ? "info" : "warn"} title={t.t(`wizard.flag.${f}`)} />
        ))}
      </Section>

      <Section title={t.t("wizard.assumptions")}>
        <AssumptionList
          assumptions={[...wizard.assumptions, ...result.assumptions]}
          warnings={result.warnings}
        />
      </Section>
    </>
  );
}
