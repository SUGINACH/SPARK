import type { LoadSource } from "@spark/api-client";
import type { MessageKey } from "@spark/i18n";
import { Alert, Badge, LineSeries, Loading, PageHeader, Section, TableScroll } from "@spark/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { errorMessage, useApp } from "../lib/context";
import { monthLabel } from "../lib/time";

const MONTH_LABELS = Array.from({ length: 12 }, (_, k) =>
  monthLabel(`2026-${String(k + 1).padStart(2, "0")}`),
);
const HOUR_LABELS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);

/** The consumption sources of a project side by side (E-07, F-05): which is primary, and which disagree. */
export function SourcesPage() {
  const { id: projectId } = useParams();
  const { api, t } = useApp();
  const data = useQuery({
    queryKey: ["load-sources", projectId],
    queryFn: () => api.loadEstimates.compare(projectId!),
  });
  const kwh = (v: number) => t.t("sources.kwh", { v: t.number(v) });
  const cmp = data.data;
  // the chart shows up to three sources with every month present, the primary first; the table has them all
  const charted: LoadSource[] = cmp
    ? cmp.sources
        .filter((s) => s.monthlyKwh.every((v) => v !== null))
        .sort((a, b) => Number(b.id === cmp.primaryId) - Number(a.id === cmp.primaryId))
        .slice(0, 3)
    : [];
  const label = (s: LoadSource) => `${s.name} (${t.t(`sources.type.${s.type}` as MessageKey)})`;

  return (
    <>
      <PageHeader title={t.t("sources.title")} lead={t.t("sources.lead")} />
      <p>
        <Link to={`/projects/${projectId}?tab=data`}>{t.t("sources.back")}</Link>
      </p>
      {data.isLoading ? <Loading label={t.t("common.loading")} /> : null}
      {data.error ? <Alert title={errorMessage(t, data.error)} /> : null}
      {cmp && cmp.sources.length === 0 ? <Alert tone="warn" title={t.t("sources.none")} /> : null}
      {cmp && cmp.sources.length > 0 ? (
        <>
          <Section title={t.t("sources.table")}>
            <TableScroll label={t.t("common.table", { name: t.t("sources.table") })}>
              <table className="sp-table">
                <thead>
                  <tr>
                    <th scope="col">{t.t("sources.col.source")}</th>
                    <th scope="col">{t.t("sources.col.annual")}</th>
                    <th scope="col">{t.t("sources.col.ratio")}</th>
                    <th scope="col">{t.t("sources.col.state")}</th>
                    <th scope="col">{t.t("sources.col.basis")}</th>
                  </tr>
                </thead>
                <tbody>
                  {cmp.sources.map((s) => (
                    <tr key={s.id}>
                      <td>{label(s)}</td>
                      <td>{kwh(s.annualKwh)}</td>
                      <td>{s.ratioToPrimary === null ? "—" : t.percent(s.ratioToPrimary)}</td>
                      <td>
                        {s.id === cmp.primaryId ? (
                          <Badge tone="ok">{t.t("sources.primary")}</Badge>
                        ) : s.disagrees ? (
                          <Badge tone="warn">{t.t("sources.disagrees")}</Badge>
                        ) : (
                          <Badge>{t.t("sources.agrees")}</Badge>
                        )}
                      </td>
                      <td>
                        {s.period
                          ? t.t("sources.meterBasis", {
                              from: t.date(`${s.period.from}T12:00:00Z`),
                              to: t.date(`${s.period.to}T12:00:00Z`),
                              coverage: t.percent(s.coverage),
                            })
                          : t.t("sources.estimateBasis", { year: String(cmp.baseYear) })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
            <p className="sp-muted" style={{ marginBlockStart: "var(--sp-space-3)" }}>
              {t.t("sources.threshold", { pct: t.percent(cmp.threshold) })}
            </p>
            {cmp.warnings.length > 0 ? (
              <ul className="plain-list">
                {cmp.warnings.map((w, k) => (
                  <li key={k} className="sp-muted">
                    {t.t(`sources.warning.${w.code}` as MessageKey, {
                      name: cmp.sources.find((s) => s.id === w.source)?.name ?? "",
                    })}
                  </li>
                ))}
              </ul>
            ) : null}
          </Section>
          {charted.length > 0 ? (
            <>
              <Section title={t.t("sources.monthly")}>
                <LineSeries
                  series={charted.map((s) => ({ name: label(s), values: s.monthlyKwh as number[] }))}
                  xLabels={MONTH_LABELS}
                  title={t.t("sources.monthly")}
                  format={kwh}
                  scaleFormat={(v) => t.number(v)}
                  tableSummary={t.t("common.dataTable")}
                  xHeader={t.t("analysis.month")}
                  readoutLabel={(i) => MONTH_LABELS[i]!}
                  keyboardHint={t.t("sources.keyboard")}
                  labelEvery={1}
                />
                {charted.length < cmp.sources.length ? (
                  <p className="sp-muted">{t.t("sources.chartNote")}</p>
                ) : null}
              </Section>
              <Section title={t.t("sources.day")}>
                <LineSeries
                  series={charted.map((s) => ({ name: label(s), values: s.weekdayHourly }))}
                  xLabels={HOUR_LABELS}
                  title={t.t("sources.day")}
                  format={kwh}
                  scaleFormat={(v) => t.number(v, 1)}
                  tableSummary={t.t("common.dataTable")}
                  xHeader={t.t("sources.hour")}
                  readoutLabel={(i) => HOUR_LABELS[i]!}
                  keyboardHint={t.t("sources.keyboard")}
                  labelEvery={3}
                />
              </Section>
            </>
          ) : null}
        </>
      ) : null}
    </>
  );
}
