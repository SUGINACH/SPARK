import {
  ApiError,
  type FileDto,
  type JobDto,
  type LoadEstimateDto,
  type LoadProfileDto,
} from "@spark/api-client";
import {
  MAX_SIZING_CANDIDATES,
  MeteringModel,
  PropertyType,
  SizingInput,
  SizingObjective,
  sizingCandidates,
  type SizingCandidate,
  type SizingResult,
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
  TableScroll,
  TextField,
} from "@spark/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { AssumptionList } from "../components/assumptions";
import { ProductionSource } from "./production-source";
import { errorMessage, fieldErrors, useApp } from "../lib/context";
import {
  isEstimateSource,
  loadFromSource,
  loadPropertyType,
  sourceOptions,
  sourceValue,
} from "../lib/load-source";

type T = ReturnType<typeof useApp>["t"];

/**
 * Sizing (F-09): the ranges, cost model and objective go to a background job that scans every PV × storage
 * pair with the engine; the page follows its progress and shows the best size, close alternatives and the
 * whole scan, and makes a design from any of them.
 */
export function SizingPage() {
  const { id: projectId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const jobId = params.get("job");
  const againId = params.get("again");
  const { api, t } = useApp();

  const project = useQuery({ queryKey: ["project", projectId], queryFn: () => api.projects.get(projectId) });
  const customerId = project.data?.customerId;
  const customer = useQuery({
    queryKey: ["customer", customerId],
    queryFn: () => api.customers.get(customerId!),
    enabled: !!customerId && !!project.data?.siteId,
  });
  const settings = useQuery({ queryKey: ["settings", "company"], queryFn: api.settings.company });
  const profiles = useQuery({
    queryKey: ["load-profiles", projectId],
    queryFn: () => api.loadProfiles.list(projectId),
  });
  const estimates = useQuery({
    queryKey: ["load-estimates", projectId],
    queryFn: () => api.loadEstimates.list(projectId),
  });
  const projectFiles = useQuery({ queryKey: ["files", projectId], queryFn: () => api.files.list(projectId) });
  const again = useQuery({
    queryKey: ["job", againId],
    queryFn: () => api.jobs.get(againId!),
    enabled: !!againId && !jobId,
  });

  if (
    project.isLoading ||
    settings.isLoading ||
    profiles.isLoading ||
    customer.isLoading ||
    again.isLoading
  ) {
    return <Loading label={t.t("common.loading")} />;
  }
  if (project.error || !project.data) return <Alert title={errorMessage(t, project.error)} />;
  const p = project.data;
  const site = customer.data?.sites.find((s) => s.id === p.siteId) ?? null;
  const m2PerKwp = settings.data?.production.m2PerKwp ?? null;

  return (
    <>
      <PageHeader
        title={t.t("sizing.title")}
        lead={p.title}
        action={
          <Link className="sp-button sp-button--quiet" to={`/projects/${projectId}/wizard`}>
            {t.t("wizard.title")}
          </Link>
        }
      />
      <p style={{ marginBlockEnd: "var(--sp-space-5)" }}>
        <Link to={`/projects/${projectId}?tab=sizing`}>{t.t("designs.back")}</Link>
      </p>
      {jobId ? (
        <SizingJob projectId={projectId} jobId={jobId} onAgain={() => setParams({ again: jobId })} />
      ) : (
        <>
          <Alert tone="info" title={t.t("sizing.lead")} />
          <SizingForm
            key={againId ?? "new"}
            projectId={projectId}
            profiles={profiles.data?.items ?? []}
            estimates={estimates.data?.items ?? []}
            files={projectFiles.data?.items ?? []}
            companyYield={settings.data?.production.yieldKwhPerKwp ?? null}
            roofAreaM2={site?.roofAreaM2 ?? null}
            m2PerKwp={m2PerKwp}
            {...(again.data ? { initial: again.data.input } : {})}
            onStarted={(job) => setParams({ job: job.id })}
          />
          <SizingRuns projectId={projectId} />
        </>
      )}
    </>
  );
}

const str = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
const num = (v: string): number | undefined => {
  const x = v.replace(/[,\s₪]/g, "");
  if (x === "") return undefined;
  const n = Number(x);
  return Number.isFinite(n) ? n : Number.NaN;
};
/** A round step that gives about 15 PV sizes. */
function niceStep(max: number): number {
  const raw = max / 15;
  for (const s of [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500]) if (raw <= s) return s;
  return 1000;
}

function SizingForm({
  projectId,
  profiles,
  estimates = [],
  files = [],
  companyYield = null,
  roofAreaM2,
  m2PerKwp,
  initial,
  onStarted,
}: {
  projectId: string;
  profiles: LoadProfileDto[];
  estimates?: LoadEstimateDto[];
  files?: FileDto[];
  companyYield?: number | null;
  roofAreaM2: number | null;
  m2PerKwp: number | null;
  /** A previous run's input, to change and run again. */
  initial?: SizingInput;
  onStarted: (job: JobDto) => void;
}) {
  const { api, t } = useApp();
  const qc = useQueryClient();
  const fromRoof = !initial && roofAreaM2 && m2PerKwp ? Math.floor(roofAreaM2 / m2PerKwp) : null;
  const load = initial?.load;
  const [d, setD] = useState(() => ({
    source: sourceValue(load, { profiles, estimates }, !initial),
    weatherFileId: initial?.weatherFileId ?? "",
    annualKwh: load?.kind === "annual" ? str(load.annualKwh) : "",
    propertyType: loadPropertyType(load),
    metering: initial?.metering ?? "selfConsumptionSurplus",
    fitTrack: initial?.fitTrack ?? "staircase",
    urbanPremium: initial?.urbanPremium ?? false,
    holyBackup: initial?.holyBackup ?? false,
    pvMin: str(initial?.pv.minKwp ?? 0),
    pvMax: str(initial?.pv.maxKwp ?? fromRoof),
    pvStep: str(initial?.pv.stepKwp ?? (fromRoof ? niceStep(fromRoof) : null)),
    storageMax: str(initial?.storage?.maxKwh ?? 0),
    storageStep: str(initial?.storage?.stepKwh ?? 10),
    pvPerKwp: str(initial?.costs.pvPerKwp),
    pvFixed: str(initial?.costs.pvFixed ?? 0),
    storagePerKwh: str(initial?.costs.storagePerKwh ?? 0),
    storageFixed: str(initial?.costs.storageFixed ?? 0),
    otherFixed: str(initial?.costs.otherFixed ?? 0),
    budget: str(initial?.budgetExVat),
    minStorage: str(initial?.minStorageKwh),
    objective: initial?.objective ?? "npvAtHurdle",
    // F-09: rates per kWp and kWh, or catalog parts at their price-list prices (plus the rates as extras)
    costSource: (initial?.catalog ? "catalog" : "rates") as "rates" | "catalog",
    panelId: initial?.catalog?.panelId ?? "",
    batteryId: initial?.catalog?.batteryId ?? "",
    priceListId: initial?.catalog?.priceListId ?? "",
    dcAc: str(initial?.catalog?.maxDcAcRatio ?? 1.3),
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((x) => ({ ...x, [k]: v }));
  const formId = useId();

  const storageMax = num(d.storageMax) ?? 0;
  const withStorage = storageMax > 0;
  const fromCatalog = d.costSource === "catalog";
  const lists = useQuery({
    queryKey: ["price-lists"],
    queryFn: api.catalog.priceLists,
    enabled: fromCatalog,
  });
  const listId = d.priceListId || lists.data?.items.find((l) => l.current)?.id || "";
  const items = useQuery({
    queryKey: ["catalog", "sizing", listId],
    queryFn: () => api.catalog.items({ active: "true", priceListId: listId }),
    enabled: fromCatalog && !!listId,
  });
  const priced = (category: string, spec: string) =>
    (items.data?.items ?? []).filter(
      (i) => i.category === category && i.price && typeof i.specs[spec] === "number",
    );
  const panels = priced("panel", "powerW");
  const batteries = priced("battery", "nominalKwh");
  const candidate = {
    load: loadFromSource(d.source, num(d.annualKwh), d.propertyType),
    ...(d.weatherFileId ? { weatherFileId: d.weatherFileId } : {}),
    metering: d.metering,
    fitTrack: d.fitTrack,
    urbanPremium: d.urbanPremium,
    holyBackup: d.holyBackup && withStorage,
    pv: { minKwp: num(d.pvMin) ?? 0, maxKwp: num(d.pvMax), stepKwp: num(d.pvStep) },
    storage: { maxKwh: storageMax, stepKwh: num(d.storageStep) ?? 10 },
    costs: {
      pvPerKwp: num(d.pvPerKwp),
      pvFixed: num(d.pvFixed) ?? 0,
      storagePerKwh: withStorage ? (num(d.storagePerKwh) ?? 0) : 0,
      storageFixed: withStorage ? (num(d.storageFixed) ?? 0) : 0,
      otherFixed: num(d.otherFixed) ?? 0,
    },
    ...(num(d.budget) !== undefined ? { budgetExVat: num(d.budget) } : {}),
    ...(withStorage && num(d.minStorage) !== undefined ? { minStorageKwh: num(d.minStorage) } : {}),
    objective: d.objective,
    ...(fromCatalog
      ? {
          catalog: {
            panelId: d.panelId || undefined,
            batteryId: withStorage && d.batteryId ? d.batteryId : null,
            priceListId: listId || null,
            maxDcAcRatio: num(d.dcAc),
          },
        }
      : {}),
  };
  const pvMax = num(d.pvMax);
  const pvStep = num(d.pvStep);
  const count =
    pvMax && pvMax > 0 && pvStep && pvStep > 0
      ? (() => {
          const c = sizingCandidates({
            pv: { minKwp: num(d.pvMin) ?? 0, maxKwp: pvMax, stepKwp: pvStep },
            storage: { maxKwh: storageMax, stepKwh: num(d.storageStep) || 10 },
            ...(num(d.minStorage) ? { minStorageKwh: num(d.minStorage)! } : {}),
          });
          return c.pv.length * c.storage.length;
        })()
      : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = SizingInput.safeParse(candidate);
    const next: Record<string, string> = {};
    if (!parsed.success) {
      for (const i of parsed.error.issues) {
        const key = i.path.join(".");
        next[key] =
          key === "pv.stepKwp" && i.code === "custom"
            ? t.t("sizing.count", { n: count ?? 0, max: MAX_SIZING_CANDIDATES })
            : i.code === "invalid_type" || i.code === "invalid_value"
              ? t.t("errors.required")
              : t.t("errors.invalid");
      }
    } else if (fromCatalog) {
      // the parts carry the price; the rates are extras and may stay at zero
      if (withStorage && !d.batteryId) next["catalog.batteryId"] = t.t("sizing.batteryRequired");
    } else {
      if (!(parsed.data.costs.pvPerKwp > 0)) next["costs.pvPerKwp"] = t.t("errors.required");
      if (withStorage && parsed.data.costs.storagePerKwh <= 0 && parsed.data.costs.storageFixed <= 0) {
        next["costs.storagePerKwh"] = t.t("errors.required");
      }
    }
    setErrors(next);
    if (!parsed.success || Object.keys(next).length > 0) {
      setFailure(t.t("errors.validation"));
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const job = await api.sizing.start(projectId, parsed.data);
      await qc.invalidateQueries({ queryKey: ["sizing", projectId] });
      onStarted(job);
    } catch (err) {
      const fields = fieldErrors(err, t);
      // the catalog choice the server could not use, next to its field (F-09)
      if (err instanceof ApiError && err.code === "SIZING_CATALOG") {
        const missing = (err.details as { missing?: string } | undefined)?.missing;
        const field = {
          priceList: "catalog.priceListId",
          panel: "catalog.panelId",
          battery: "catalog.batteryId",
        }[missing as "priceList" | "panel" | "battery"];
        if (missing && field) fields[field] = t.t(`sizing.missing.${missing}` as MessageKey);
      }
      setErrors(fields);
      setFailure(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  const field = (
    key: keyof typeof d,
    label: string,
    error: string | undefined,
    extra: { hint?: string; optional?: boolean } = {},
  ) => (
    <TextField
      label={label}
      {...(extra.hint ? { hint: extra.hint } : {})}
      {...(extra.optional ? { optionalLabel: t.t("common.optional") } : {})}
      value={d[key] as string}
      onChange={(e) => set(key, e.target.value as never)}
      error={error}
      inputMode="decimal"
      dir="ltr"
    />
  );

  return (
    <form className="sp-form sizing-form" onSubmit={submit} noValidate>
      <fieldset className="settings-group">
        <legend>{t.t("sizing.load")}</legend>
        <ProductionSource
          files={files}
          value={d.weatherFileId}
          onChange={(v) => set("weatherFileId", v)}
          companyYield={companyYield}
        />
        {profiles.length + estimates.length > 0 ? (
          <SelectField
            label={t.t("designs.loadSource")}
            value={d.source}
            onChange={(e) => set("source", e.target.value)}
            options={sourceOptions(t, { profiles, estimates })}
          />
        ) : null}
        <div className="sp-form__row">
          {d.source === "annual"
            ? field("annualKwh", t.t("designs.annualKwh"), errors["load.annualKwh"])
            : null}
          {!isEstimateSource(d.source) ? (
            <SelectField
              label={d.source === "annual" ? t.t("designs.propertyType") : t.t("designs.propertyTypeGaps")}
              value={d.propertyType}
              onChange={(e) => set("propertyType", e.target.value)}
              error={errors["load.propertyType"]}
              options={[
                { value: "", label: "—" },
                ...PropertyType.options.map((p) => ({
                  value: p,
                  label: t.t(`propertyType.${p}` as MessageKey),
                })),
              ]}
            />
          ) : null}
        </div>
        <div className="sp-form__row">
          <SelectField
            label={t.t("designs.metering")}
            value={d.metering}
            onChange={(e) => set("metering", e.target.value as typeof d.metering)}
            options={MeteringModel.options.map((m) => ({
              value: m,
              label: t.t(`metering.${m}` as MessageKey),
            }))}
          />
          <SelectField
            label={t.t("designs.fitTrack")}
            value={d.fitTrack}
            onChange={(e) => set("fitTrack", e.target.value as typeof d.fitTrack)}
            options={(["staircase", "accelerated"] as const).map((k) => ({
              value: k,
              label: t.t(`designs.fitTrack.${k}`),
            }))}
          />
        </div>
        <Checkbox
          label={t.t("designs.urbanPremium")}
          checked={d.urbanPremium}
          onChange={(e) => set("urbanPremium", e.target.checked)}
        />
      </fieldset>

      <fieldset className="settings-group">
        <legend>{t.t("sizing.ranges")}</legend>
        <div className="sp-form__row">
          {field("pvMin", t.t("sizing.pvMin"), errors["pv.minKwp"])}
          {field(
            "pvMax",
            t.t("sizing.pvMax"),
            errors["pv.maxKwp"],
            fromRoof ? { hint: t.t("sizing.pvMaxFromRoof", { m2: roofAreaM2!, per: m2PerKwp! }) } : {},
          )}
          {field("pvStep", t.t("sizing.pvStep"), errors["pv.stepKwp"])}
        </div>
        <div className="sp-form__row">
          {field("storageMax", t.t("sizing.storageMax"), errors["storage.maxKwh"], {
            hint: t.t("sizing.storageMaxHint"),
          })}
          {withStorage ? field("storageStep", t.t("sizing.storageStep"), errors["storage.stepKwh"]) : null}
        </div>
        {withStorage ? (
          <Checkbox
            label={t.t("designs.holyBackup")}
            hint={t.t("designs.holyBackupHint")}
            checked={d.holyBackup}
            onChange={(e) => set("holyBackup", e.target.checked)}
          />
        ) : null}
        {count !== null ? (
          <p className={count > MAX_SIZING_CANDIDATES ? "sp-field__error" : "sp-muted"} aria-live="polite">
            {t.t("sizing.count", { n: count, max: MAX_SIZING_CANDIDATES })}
          </p>
        ) : null}
      </fieldset>

      <fieldset className="settings-group">
        <legend>{t.t("sizing.costSource")}</legend>
        {(["rates", "catalog"] as const).map((x) => (
          <label key={x} className="sp-check">
            <input
              type="radio"
              name={`${formId}-cost-source`}
              checked={d.costSource === x}
              onChange={() => set("costSource", x)}
            />
            {t.t(`sizing.costSource.${x}`)}
          </label>
        ))}
        {fromCatalog ? (
          <div className="sp-form__row">
            <SelectField
              label={t.t("sizing.priceList")}
              value={listId}
              onChange={(e) => set("priceListId", e.target.value)}
              options={(lists.data?.items ?? []).map((l) => ({
                value: l.id,
                label: t.t("sizing.priceListOption", {
                  name: l.name,
                  date: t.date(`${l.validFrom}T12:00:00Z`),
                }),
              }))}
              error={errors["catalog.priceListId"]}
            />
            <SelectField
              label={t.t("sizing.panelModel")}
              value={d.panelId}
              onChange={(e) => set("panelId", e.target.value)}
              options={[
                { value: "", label: t.t("sizing.chooseModel") },
                ...panels.map((i) => ({
                  value: i.id,
                  label: t.t("sizing.panelOption", {
                    name: `${i.manufacturer} ${i.model}`,
                    w: i.specs.powerW as number,
                  }),
                })),
              ]}
              error={errors["catalog.panelId"]}
            />
            {withStorage ? (
              <SelectField
                label={t.t("sizing.batteryModel")}
                value={d.batteryId}
                onChange={(e) => set("batteryId", e.target.value)}
                options={[
                  { value: "", label: t.t("sizing.chooseModel") },
                  ...batteries.map((i) => ({
                    value: i.id,
                    label: t.t("sizing.batteryOption", {
                      name: `${i.manufacturer} ${i.model}`,
                      kwh: i.specs.nominalKwh as number,
                    }),
                  })),
                ]}
                error={errors["catalog.batteryId"]}
              />
            ) : null}
            {field("dcAc", t.t("sizing.dcAc"), errors["catalog.maxDcAcRatio"], {
              hint: t.t("sizing.dcAcHint"),
            })}
          </div>
        ) : null}
        {fromCatalog && items.data && panels.length === 0 ? (
          <Alert tone="warn" title={t.t("sizing.noPanels")} />
        ) : null}
      </fieldset>

      <fieldset className="settings-group">
        <legend>{fromCatalog ? t.t("sizing.extraCosts") : t.t("sizing.costs")}</legend>
        {fromCatalog ? <p className="sp-muted">{t.t("sizing.extraCostsHint")}</p> : null}
        <div className="sp-form__row">
          {field("pvPerKwp", t.t("sizing.pvPerKwp"), errors["costs.pvPerKwp"])}
          {field("pvFixed", t.t("sizing.pvFixed"), errors["costs.pvFixed"])}
        </div>
        {withStorage ? (
          <div className="sp-form__row">
            {field("storagePerKwh", t.t("sizing.storagePerKwh"), errors["costs.storagePerKwh"])}
            {field("storageFixed", t.t("sizing.storageFixed"), errors["costs.storageFixed"])}
          </div>
        ) : null}
        {field("otherFixed", t.t("sizing.otherFixed"), errors["costs.otherFixed"])}
      </fieldset>

      <fieldset className="settings-group">
        <legend>{t.t("sizing.limits")}</legend>
        <div className="sp-form__row">
          <SelectField
            label={t.t("sizing.objective")}
            value={d.objective}
            onChange={(e) => set("objective", e.target.value as typeof d.objective)}
            options={SizingObjective.options.map((o) => ({ value: o, label: t.t(`sizing.objective.${o}`) }))}
          />
          {field("budget", t.t("sizing.budget"), errors.budgetExVat, { optional: true })}
          {withStorage
            ? field("minStorage", t.t("sizing.minStorage"), errors.minStorageKwh, {
                hint: t.t("sizing.minStorageHint"),
                optional: true,
              })
            : null}
        </div>
      </fieldset>

      {failure ? <Alert title={failure} /> : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="primary" busy={busy}>
          {t.t("sizing.start")}
        </Button>
      </div>
    </form>
  );
}

/** The run's progress while it works, then its result or its error. */
function SizingJob({ projectId, jobId, onAgain }: { projectId: string; jobId: string; onAgain: () => void }) {
  const { api, t } = useApp();
  const qc = useQueryClient();
  const progressId = useId();
  const job = useQuery({
    queryKey: ["job", jobId],
    queryFn: () => api.jobs.get(jobId),
    // poll while it runs
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === "queued" || s === "running" ? 1000 : false;
    },
  });
  const status = job.data?.status;
  useEffect(() => {
    if (status === "done" || status === "failed")
      void qc.invalidateQueries({ queryKey: ["sizing", projectId] });
  }, [status, qc, projectId]);

  if (job.isLoading) return <Loading label={t.t("common.loading")} />;
  if (job.error || !job.data) return <Alert title={errorMessage(t, job.error)} />;
  const j = job.data;
  if (j.status === "queued" || j.status === "running") {
    return (
      <div className="sizing-progress" aria-live="polite">
        <p>{t.t("sizing.running")}</p>
        <label htmlFor={progressId} className="sp-visually-hidden">
          {t.t("sizing.progress")}
        </label>
        <progress id={progressId} max={1} value={j.progress}>
          {t.percent(j.progress)}
        </progress>
        <p className="sp-muted">{t.t("sizing.runningNote")}</p>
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
            {t.t("sizing.again")}
          </Button>
        </div>
      </>
    );
  }
  return <SizingResultView projectId={projectId} job={j} result={j.result} onAgain={onAgain} />;
}

function sizeName(t: T, c: { kwp: number; storageKwh: number }) {
  const pv = t.t("unit.kwp", { n: t.number(c.kwp, 1) });
  return `${pv}, ${c.storageKwh > 0 ? t.t("unit.kwh", { n: t.number(c.storageKwh, 1) }) : t.t("sizing.noStorage")}`;
}

const metric = (t: T, v: number | null, kind: "ils" | "pct" | "years") =>
  v === null || !Number.isFinite(v)
    ? "—"
    : kind === "ils"
      ? t.ils(v)
      : kind === "pct"
        ? t.percent(v, 1)
        : t.t("designs.years", { n: Math.round(v * 10) / 10 });

function SizingResultView({
  projectId,
  job,
  result: r,
  onAgain,
}: {
  projectId: string;
  job: JobDto;
  result: SizingResult;
  onAgain: () => void;
}) {
  const { t } = useApp();
  const b = r.best;
  const candidates: { label: string; c: SizingCandidate }[] = [
    { label: t.t("sizing.bestRow"), c: b },
    ...r.alternatives.map((c, i) => ({ label: t.t("sizing.altRow", { n: i + 1 }), c })),
  ];
  return (
    <>
      <Section
        title={t.t("sizing.best")}
        action={
          <Button variant="secondary" onClick={onAgain}>
            {t.t("sizing.again")}
          </Button>
        }
      >
        <Figures
          items={[
            { label: t.t("sizing.kwp"), value: t.t("unit.kwp", { n: t.number(b.kwp, 1) }) },
            {
              label: t.t("sizing.kwh"),
              value:
                b.storageKwh > 0
                  ? t.t("unit.kwh", { n: t.number(b.storageKwh, 1) })
                  : t.t("sizing.noStorage"),
            },
            { label: t.t("sizing.investment"), value: t.ils(b.investmentIls) },
            { label: t.t("sizing.objective.npvAtHurdle"), value: metric(t, b.npvIls, "ils") },
            { label: t.t("sizing.objective.irr"), value: metric(t, b.irr, "pct") },
            { label: t.t("designs.payback"), value: metric(t, b.paybackYears, "years") },
          ]}
        />
        <p>
          {t.t(`sizing.rationale.${r.rationale.code}`, {
            ...(r.rationale.pvOnlyKwp !== null ? { kwp: t.number(r.rationale.pvOnlyKwp, 1) } : {}),
          })}
        </p>
        <p className="sp-muted">
          {t.t("sizing.objectiveNote", {
            objective: t.t(`sizing.objective.${r.objective}`),
            rate: t.percent(r.hurdleRate, 1),
          })}
        </p>
        {r.catalog ? (
          <p>
            {t.t("sizing.fromCatalog", {
              list: r.catalog.priceList?.name ?? "—",
            })}{" "}
            <PartsText parts={b.parts} names={r.catalog.items} />
          </p>
        ) : null}
      </Section>

      <Section title={t.t("sizing.alternatives")}>
        <TableScroll label={t.t("common.table", { name: t.t("sizing.alternatives") })}>
          <table className="sp-table">
            <thead>
              <tr>
                <th scope="col">{t.t("sizing.col.candidate")}</th>
                <th scope="col" className="sp-num">
                  {t.t("sizing.kwp")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("sizing.kwh")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("sizing.investment")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("sizing.objective.npvAtHurdle")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("sizing.objective.irr")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("designs.payback")}
                </th>
                {r.catalog ? <th scope="col">{t.t("sizing.col.parts")}</th> : null}
                <th scope="col">
                  <span className="sp-visually-hidden">{t.t("bom.col.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {candidates.map(({ label, c }, i) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td className="sp-num">{t.number(c.kwp, 1)}</td>
                  <td className="sp-num">{c.storageKwh > 0 ? t.number(c.storageKwh, 1) : "0"}</td>
                  <td className="sp-num">{t.ils(c.investmentIls)}</td>
                  <td className="sp-num">{metric(t, c.npvIls, "ils")}</td>
                  <td className="sp-num">{metric(t, c.irr, "pct")}</td>
                  <td className="sp-num">{metric(t, c.paybackYears, "years")}</td>
                  {r.catalog ? (
                    <td>
                      <PartsText parts={c.parts} names={r.catalog.items} />
                    </td>
                  ) : null}
                  <td>
                    <Link
                      to={`/projects/${projectId}/designs/new?sizing=${job.id}&pick=${i}`}
                      aria-label={t.t("sizing.makeDesignFor", { name: `${label}: ${sizeName(t, c)}` })}
                    >
                      {t.t("sizing.makeDesign")}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Section>

      <Section title={t.t("sizing.scan")}>
        <p className="sp-muted">{t.t("sizing.scanNote")}</p>
        <ScanTable r={r} />
      </Section>

      <Section title={t.t("designs.assumptions")}>
        <AssumptionList assumptions={r.assumptions} warnings={r.warnings} />
      </Section>
    </>
  );
}

/**
 * The whole scan as a table that is also the chart: PV sizes in rows, storage sizes in columns, the NPV in
 * each cell on a diverging tint (blue above zero, red below, scaled to the largest size of either), the best
 * cell outlined and named.
 */
function ScanTable({ r }: { r: SizingResult }) {
  const { t } = useApp();
  const cell = new Map(r.rows.map((x) => [`${x.kwp}|${x.storageKwh}`, x]));
  const values = r.rows.flatMap((x) => (x.feasible && x.npvIls !== null ? [Math.abs(x.npvIls)] : []));
  const scale = Math.max(1, ...values);
  const tint = (v: number) => {
    const a = 0.06 + 0.3 * Math.min(1, Math.abs(v) / scale);
    return v >= 0 ? `rgba(43, 108, 176, ${a.toFixed(3)})` : `rgba(179, 36, 91, ${a.toFixed(3)})`;
  };
  return (
    <TableScroll label={t.t("common.table", { name: t.t("sizing.scan") })}>
      <table className="sp-table scan-table">
        <thead>
          <tr>
            <th scope="col">{t.t("sizing.scanCorner")}</th>
            {r.storageCandidates.map((kwh) => (
              <th key={kwh} scope="col" className="sp-num">
                {t.number(kwh, 1)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {r.pvCandidates.map((kwp) => (
            <tr key={kwp}>
              <th scope="row" className="sp-num">
                {t.number(kwp, 1)}
              </th>
              {r.storageCandidates.map((kwh) => {
                const x = cell.get(`${kwp}|${kwh}`);
                const best = r.best.kwp === kwp && r.best.storageKwh === kwh;
                if (!x) return <td key={kwh} />;
                if (!x.feasible || x.npvIls === null) {
                  return (
                    <td key={kwh} className="sp-num scan-table__out">
                      {x.reason ? t.t(`sizing.reason.${x.reason}`) : "—"}
                    </td>
                  );
                }
                return (
                  <td
                    key={kwh}
                    className={best ? "sp-num scan-table__best" : "sp-num"}
                    style={{ background: tint(x.npvIls) }}
                  >
                    {t.ilsCompact(x.npvIls)}
                    {best ? <span className="scan-table__tag">{t.t("sizing.bestCell")}</span> : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

/** The project's recent runs. */
/** The project's sizing runs, each linked to its result; on the sizing page and in the project's sizing tab. */
export function SizingRuns({ projectId }: { projectId: string }) {
  const { api, t } = useApp();
  const runs = useQuery({ queryKey: ["sizing", projectId], queryFn: () => api.sizing.list(projectId) });
  const items = runs.data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <Section title={t.t("sizing.runs")}>
      <TableScroll label={t.t("common.table", { name: t.t("sizing.runs") })}>
        <table className="sp-table">
          <thead>
            <tr>
              <th scope="col">{t.t("sizing.col.when")}</th>
              <th scope="col">{t.t("sizing.col.status")}</th>
              <th scope="col">{t.t("sizing.col.result")}</th>
              <th scope="col">
                <span className="sp-visually-hidden">{t.t("bom.col.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((run) => (
              <tr key={run.id}>
                <th scope="row">{t.dateTime(run.createdAt)}</th>
                <td>{t.t(`sizing.status.${run.status}`)}</td>
                <td>{run.best ? sizeName(t, run.best) : ""}</td>
                <td>
                  <Link
                    className="sp-button sp-button--quiet"
                    to={`/projects/${projectId}/sizing?job=${run.id}`}
                    aria-label={t.t("sizing.showFor", { date: t.dateTime(run.createdAt) })}
                  >
                    {t.t("sizing.show")}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </Section>
  );
}

/** A candidate's catalog parts, as "count × model" (F-09). */
function PartsText({ parts, names }: { parts: SizingCandidate["parts"]; names: Record<string, string> }) {
  const { t } = useApp();
  if (!parts) return <>—</>;
  const list = [parts.panel, parts.inverter, parts.storageInverter, parts.battery].filter(
    (p): p is { itemId: string; count: number } => !!p,
  );
  return (
    <span className="sizing-parts">
      {list.map((p, i) => (
        <span key={`${p.itemId}-${i}`}>
          {i > 0 ? ", " : ""}
          {t.number(p.count)} × <bdi>{names[p.itemId] ?? p.itemId}</bdi>
        </span>
      ))}
    </span>
  );
}
