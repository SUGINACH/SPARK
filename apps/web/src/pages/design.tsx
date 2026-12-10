import type { DesignDetail } from "@spark/api-client";
import type { MessageKey } from "@spark/i18n";
import {
  Alert,
  Badge,
  Button,
  CashflowChart,
  Dialog,
  Figures,
  Loading,
  PageHeader,
  Section,
  TableScroll,
  useToast,
} from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { safeFileName, saveBlob } from "../components/document-frame";
import { errorMessage, useApp } from "../lib/context";
import { DesignForm } from "./design-form";
import { SensitivitySection } from "./sensitivity";

const TONE = {
  high: "ok",
  medium: "neutral",
  low: "warn",
  unverified: "estimate",
  tenant: "neutral",
} as const;

export function DesignPage() {
  const { id = "" } = useParams();
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [copying, setCopying] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const design = useQuery({ queryKey: ["design", id], queryFn: () => api.designs.get(id) });
  const projectId = design.data?.projectId;
  const profiles = useQuery({
    queryKey: ["load-profiles", projectId],
    queryFn: () => api.loadProfiles.list(projectId!),
    enabled: !!projectId,
  });
  const xlsx = useMutation({
    mutationFn: async () =>
      saveBlob(await api.designs.exportXlsx(id), safeFileName(design.data?.name ?? "", "xlsx")),
  });
  const remove = useMutation({
    mutationFn: () => api.designs.remove(id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["designs", projectId] });
      toast.show(t.t("designs.deleted"));
      navigate(projectId ? `/projects/${projectId}` : "/projects");
    },
  });

  if (design.isLoading) return <Loading label={t.t("common.loading")} />;
  if (design.error || !design.data) return <Alert title={errorMessage(t, design.error)} />;
  const d = design.data;

  return (
    <>
      <PageHeader
        title={d.name}
        lead={t.t("designs.forProject", { project: d.projectTitle, customer: d.customerName })}
        action={
          <div className="sp-cluster">
            <Button variant="secondary" onClick={() => setCopying(true)}>
              {t.t("designs.copy")}
            </Button>
            <Button variant="secondary" busy={xlsx.isPending} onClick={() => xlsx.mutate()}>
              {t.t("export.xlsx")}
            </Button>
            <Button variant="quiet" onClick={() => setDeleting(true)}>
              {t.t("designs.delete")}
            </Button>
          </div>
        }
      />
      {xlsx.error ? <Alert title={errorMessage(t, xlsx.error)} /> : null}
      <p className="sp-cluster" style={{ marginBlockEnd: "var(--sp-space-5)" }}>
        <Link to={`/projects/${d.projectId}`}>{d.projectTitle}</Link>
        {d.summary.estimate ? <Badge tone="estimate">{t.t("common.estimate")}</Badge> : null}
      </p>
      <Alert
        tone="info"
        title={d.summary.estimate ? t.t("designs.estimateNote") : t.t("designs.measuredNote")}
      />

      <Results d={d} />

      <Dialog open={copying} title={t.t("designs.copy")} onClose={() => setCopying(false)}>
        <DesignForm
          profiles={profiles.data?.items ?? []}
          initial={d.input}
          defaultName={`${d.name} (2)`}
          onCancel={() => setCopying(false)}
          onSubmit={async (input) => {
            const created = await api.designs.create(d.projectId, input);
            await qc.invalidateQueries({ queryKey: ["designs", d.projectId] });
            setCopying(false);
            toast.show(t.t("designs.created"));
            navigate(`/designs/${created.id}`);
          }}
        />
      </Dialog>
      <Dialog open={deleting} title={t.t("designs.delete")} onClose={() => setDeleting(false)}>
        <p>{t.t("designs.deleteConfirm")}</p>
        {remove.error ? <Alert title={errorMessage(t, remove.error)} /> : null}
        <div className="sp-form__actions">
          <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
            {t.t("common.delete")}
          </Button>
          <Button variant="quiet" onClick={() => setDeleting(false)}>
            {t.t("common.cancel")}
          </Button>
        </div>
      </Dialog>
    </>
  );
}

function Results({ d }: { d: DesignDetail }) {
  const { t } = useApp();
  const s = d.summary;
  const r = d.result;
  const ils = (v: number) => t.ils(v);
  const rows = r.finance.rows;
  const year0 = -(r.finance.capex0 - r.finance.loanAmount);
  const years = [
    { label: "0", value: year0, cumulative: year0 },
    ...rows.map((row) => ({
      label: String(row.opYear),
      value: row.equityCf,
      cumulative: row.cumulativeEquity,
    })),
  ];
  const p = r.year1.project;
  const b = r.year1.baseline;
  const vatNote = d.vatReclaim ? t.t("designs.withoutVat") : t.t("designs.withVat");

  return (
    <>
      <Section title={t.t("designs.results")}>
        <Figures
          items={[
            {
              label: t.t("designs.npv"),
              value: ils(s.npvIls),
              note: t.t("designs.npvNote", { rate: t.percent(s.discountRate) }),
            },
            { label: t.t("designs.irr"), value: s.irr === null ? t.t("designs.none") : t.percent(s.irr) },
            {
              label: t.t("designs.payback"),
              value:
                s.paybackYears === null
                  ? t.t("designs.none")
                  : t.t("designs.years", { n: t.number(s.paybackYears, 1) }),
            },
            { label: t.t("designs.investment"), value: ils(s.investmentIls), note: vatNote },
            { label: t.t("designs.year1Benefit"), value: ils(s.year1BenefitIls) },
            { label: t.t("designs.annualPv"), value: t.kwh(s.annualPvKwh) },
            ...(s.selfConsumptionShare === null
              ? []
              : [{ label: t.t("designs.selfConsumption"), value: t.percent(s.selfConsumptionShare) }]),
            {
              label: t.t("designs.totalProfit"),
              value: ils(s.totalProfitIls),
              note: t.t("designs.years", { n: s.horizonYears }),
            },
          ]}
        />
      </Section>

      <Section title={t.t("designs.cashflow")}>
        <CashflowChart
          years={years}
          title={t.t("designs.cashflow")}
          legend={{ yearly: t.t("designs.yearly"), cumulative: t.t("designs.cumulative") }}
          format={ils}
          tableSummary={t.t("common.dataTable")}
          headers={[t.t("designs.year"), t.t("designs.yearly"), t.t("designs.cumulative")]}
        />
        <details className="exceptions-calendar">
          <summary>{t.t("designs.cashflowDetails")}</summary>
          <TableScroll label={t.t("designs.cashflowDetails")}>
            <table className="sp-table">
              <thead>
                <tr>
                  <th scope="col">{t.t("designs.year")}</th>
                  {(["sales", "premium", "savings", "opex", "replacement", "tax", "loan", "cf"] as const).map(
                    (k) => (
                      <th scope="col" className="sp-num" key={k}>
                        {t.t(`designs.col.${k}`)}
                      </th>
                    ),
                  )}
                  <th scope="col" className="sp-num">
                    {t.t("designs.cumulative")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.opYear}>
                    <th scope="row">
                      {row.opYear} <span className="sp-muted">({row.year})</span>
                    </th>
                    <td className="sp-num">{ils(row.sales)}</td>
                    <td className="sp-num">{ils(row.premium)}</td>
                    <td className="sp-num">{ils(row.savings)}</td>
                    <td className="sp-num">{ils(-row.opex)}</td>
                    <td className="sp-num">{ils(-row.replacement)}</td>
                    <td className="sp-num">{ils(-row.tax)}</td>
                    <td className="sp-num">{ils(-(row.interest + row.principal))}</td>
                    <td className="sp-num">{ils(row.equityCf)}</td>
                    <td className="sp-num">{ils(row.cumulativeEquity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </details>
      </Section>

      <SensitivitySection designId={d.id} />

      <div className="split">
        <Section title={t.t("designs.energy")}>
          <dl className="facts">
            {(
              [
                ["designs.energy.load", t.kwh(p.load)],
                ["designs.energy.pv", t.kwh(p.pv - b.pv)],
                ["designs.energy.direct", t.kwh(p.direct - b.direct)],
                ...(d.summary.batteryKwh > 0
                  ? ([
                      ["designs.energy.toBattery", t.kwh(p.pvToBattery + p.gridToBattery)],
                      ["designs.energy.fromBattery", t.kwh(p.batteryToLoad)],
                      ...(p.batteryInWindows > 0 ? [["designs.energy.holy", t.kwh(p.batteryInWindows)]] : []),
                    ] as [MessageKey, string][])
                  : []),
                ["designs.energy.export", t.kwh(p.pvExport - b.pvExport)],
                ["designs.energy.import", t.kwh(p.gridImport)],
                ["designs.energy.billBefore", ils(b.billIls)],
                ["designs.energy.billAfter", ils(p.billIls)],
              ] as [MessageKey, string][]
            ).map(([k, v]) => (
              <div key={k}>
                <dt>{t.t(k)}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </Section>
        <Section title={t.t("designs.inputs")}>
          <dl className="facts">
            <div>
              <dt>{t.t("designs.kwp")}</dt>
              <dd>{t.number(d.summary.kwp, 1)}</dd>
            </div>
            <div>
              <dt>{t.t("designs.batteryKwh")}</dt>
              <dd>{d.summary.batteryKwh > 0 ? t.number(d.summary.batteryKwh, 0) : "—"}</dd>
            </div>
            {d.input.holyBackup ? (
              <div>
                <dt>{t.t("designs.holyBackup")}</dt>
                <dd>{t.t("common.yes")}</dd>
              </div>
            ) : null}
            {d.input.urbanPremium ? (
              <div>
                <dt>{t.t("designs.urbanPremium")}</dt>
                <dd>{t.t("common.yes")}</dd>
              </div>
            ) : null}
            <div>
              <dt>{t.t("designs.propertyType")}</dt>
              <dd>{t.t(`propertyType.${d.input.load.propertyType}` as MessageKey)}</dd>
            </div>
            {d.input.load.kind === "annual" ? (
              <div>
                <dt>{t.t("designs.annualKwh")}</dt>
                <dd>{t.number(d.input.load.annualKwh)}</dd>
              </div>
            ) : (
              <div>
                <dt>{t.t("designs.loadSource")}</dt>
                <dd>{t.t("profiles.title")}</dd>
              </div>
            )}
            <div>
              <dt>{t.t("designs.metering")}</dt>
              <dd>{t.t(`metering.${d.input.metering}` as MessageKey)}</dd>
            </div>
            <div>
              <dt>{t.t("designs.fitTrack")}</dt>
              <dd>{t.t(`designs.fitTrack.${d.input.fitTrack ?? "staircase"}`)}</dd>
            </div>
            <div>
              <dt>{t.t("designs.capexPv")}</dt>
              <dd>{ils(d.input.capexExVat.pv)}</dd>
            </div>
            {d.summary.batteryKwh > 0 ? (
              <div>
                <dt>{t.t("designs.capexStorage")}</dt>
                <dd>{ils(d.input.capexExVat.storage ?? 0)}</dd>
              </div>
            ) : null}
            {d.input.loan ? (
              <div>
                <dt>{t.t("designs.loan")}</dt>
                <dd>
                  {t.percent(d.input.loan.fraction)}, {t.percent(d.input.loan.rate)},{" "}
                  {t.t("designs.years", { n: d.input.loan.years })}
                </dd>
              </div>
            ) : null}
          </dl>
        </Section>
      </div>

      <Section title={t.t("designs.assumptions")}>
        <ul className="plain-list">
          {r.assumptions.map((a) => (
            <li key={a.code}>
              {t.t(`assumption.${a.code}` as MessageKey, {
                ...a.params,
                ...(typeof a.params?.from === "string" ? { from: t.date(`${a.params.from}T12:00:00Z`) } : {}),
                ...(typeof a.params?.to === "string" ? { to: t.date(`${a.params.to}T12:00:00Z`) } : {}),
                ...(a.params?.propertyType
                  ? { propertyType: t.t(`propertyType.${a.params.propertyType}` as MessageKey) }
                  : {}),
              })}
            </li>
          ))}
        </ul>
        {r.warnings.length > 0 ? (
          <Alert tone="warn" title={t.t("designs.warnings")}>
            <ul className="plain-list">
              {r.warnings.map((w, i) => (
                <li key={`${w.code}-${i}`}>
                  {t.t(`warning.${w.code}` as MessageKey) === `warning.${w.code}`
                    ? w.message
                    : t.t(`warning.${w.code}` as MessageKey)}
                </li>
              ))}
            </ul>
          </Alert>
        ) : null}
      </Section>

      <Section title={t.t("designs.regulation")}>
        <ul className="plain-list">
          {dedupe(r.provenance).map((pv) => (
            <li key={`${pv.family}-${pv.validFrom}`} className="sp-cluster">
              <span>{familyLabel(t, pv.family)}</span>
              <span className="sp-muted validity">
                {pv.validTo ? (
                  <>
                    <bdi className="sp-num">{t.date(`${pv.validFrom}T12:00:00Z`)}</bdi>–
                    <bdi className="sp-num">{t.date(`${pv.validTo}T12:00:00Z`)}</bdi>
                  </>
                ) : (
                  t.t("settings.fromDate", { date: t.date(`${pv.validFrom}T12:00:00Z`) })
                )}
              </span>
              <Badge tone={TONE[pv.confidence]}>{t.t(`confidence.${pv.confidence}` as MessageKey)}</Badge>
            </li>
          ))}
        </ul>
        <p className="sp-muted" style={{ fontSize: "var(--sp-step--1)" }}>
          {t.t("designs.version", { engine: d.engineVersion, pack: d.regulationVersion })}
        </p>
      </Section>
    </>
  );
}

function dedupe<T extends { family: string; validFrom: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((p) => {
    const k = `${p.family}|${p.validFrom}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** "retail.touPrices.LV" → the Hebrew name of "retail.touPrices"; unknown families show as they are. */
function familyLabel(t: ReturnType<typeof useApp>["t"], family: string): string {
  const parts = family.split(".");
  for (let n = parts.length; n > 0; n--) {
    const key = `family.${parts.slice(0, n).join(".")}` as MessageKey;
    const label = t.t(key);
    if (label !== key) {
      if (n === parts.length) return label;
      const rest = parts.slice(n).join(".");
      const partKey = `familyPart.${rest}` as MessageKey;
      const part = t.t(partKey);
      return `${label} (${part === partKey ? rest : part})`;
    }
  }
  return family;
}
