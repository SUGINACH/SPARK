import type { DesignDetail } from "@spark/api-client";
import type { MessageKey } from "@spark/i18n";
import { Alert, Badge, LineSeries, Loading, PageHeader, Section, TableScroll } from "@spark/ui";
import { useQueries } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { errorMessage, useApp } from "../lib/context";
import { MAX_COMPARED } from "../lib/limits";

/** Which way is better for a metric, when one is. */
type Better = "higher" | "lower";

interface MetricRow {
  label: string;
  cells: ReactNode[];
  /** Numbers to rank by, when the metric has a better direction (null = none, ranks last). */
  rank?: { values: (number | null)[]; better: Better };
}

/** Index of the best value, or null when fewer than two can be ranked or they are all equal. */
export function bestIndex(values: (number | null)[], better: Better): number | null {
  const known = values.flatMap((v, i) => (v === null || !Number.isFinite(v) ? [] : [{ v, i }]));
  if (known.length < 2) return null;
  const sorted = [...known].sort((a, b) => (better === "higher" ? b.v - a.v : a.v - b.v));
  if (Math.abs(sorted[0]!.v - sorted[1]!.v) < 1e-9) return null;
  return sorted[0]!.i;
}

/** What differs between the designs besides the designs themselves (it limits the comparison). */
export function assumptionDifferences(designs: DesignDetail[]): MessageKey[] {
  const out: MessageKey[] = [];
  const differs = (f: (d: DesignDetail) => unknown) =>
    new Set(designs.map((d) => JSON.stringify(f(d)))).size > 1;
  const s = (d: DesignDetail) => d.result.settings;
  if (differs((d) => s(d)?.production ?? null)) out.push("compare.diff.production");
  if (differs((d) => s(d)?.battery ?? null)) out.push("compare.diff.battery");
  if (differs((d) => s(d)?.finance ?? null)) out.push("compare.diff.finance");
  // the backup margin only sizes the backup view; the window itself shapes the designs
  if (differs((d) => [s(d)?.holy.entryOffsetMinutes, s(d)?.holy.exitOffsetMinutes]))
    out.push("compare.diff.holy");
  if (differs((d) => d.result.location)) out.push("compare.diff.location");
  if (differs((d) => d.result.baseYear)) out.push("compare.diff.date");
  if (differs((d) => d.regulationVersion)) out.push("compare.diff.regulation");
  if (differs((d) => d.engineVersion)) out.push("compare.diff.engine");
  return out;
}

export function ComparePage() {
  const { id: projectId = "" } = useParams();
  const [params] = useSearchParams();
  const { api, t } = useApp();
  const ids = [...new Set((params.get("ids") ?? "").split(",").filter(Boolean))].slice(0, MAX_COMPARED);
  const queries = useQueries({
    queries: ids.map((id) => ({ queryKey: ["design", id], queryFn: () => api.designs.get(id) })),
  });
  const back = (
    <p style={{ marginBlockEnd: "var(--sp-space-4)" }}>
      <Link to={`/projects/${projectId}?tab=sizing`}>{t.t("compare.back")}</Link>
    </p>
  );
  if (queries.some((q) => q.isLoading)) return <Loading label={t.t("common.loading")} />;
  const failed = queries.find((q) => q.error);
  if (failed) return <Alert title={errorMessage(t, failed.error)} />;
  const designs = queries.flatMap((q) => (q.data && q.data.projectId === projectId ? [q.data] : []));
  if (designs.length < 2) {
    return (
      <>
        <PageHeader title={t.t("compare.title")} />
        {back}
        <Alert tone="warn" title={t.t("compare.needTwo")} />
      </>
    );
  }

  const first = designs[0]!;
  const ils = (v: number) => t.ils(v);
  const years = (y: number | null) =>
    y === null ? t.t("designs.none") : t.t("designs.years", { n: t.number(y, 1) });
  const yes = (b: boolean) => (b ? t.t("common.yes") : "—");
  const sum = (d: DesignDetail) => d.summary;
  const rows: MetricRow[] = [
    { label: t.t("designs.kwp"), cells: designs.map((d) => t.number(sum(d).kwp, 1)) },
    {
      label: t.t("designs.batteryKwh"),
      cells: designs.map((d) => (sum(d).batteryKwh > 0 ? t.number(sum(d).batteryKwh, 0) : "—")),
    },
    {
      label: t.t("designs.metering"),
      cells: designs.map((d) => t.t(`metering.${d.input.metering}` as MessageKey)),
    },
    { label: t.t("designs.holyBackup"), cells: designs.map((d) => yes(!!d.input.holyBackup)) },
    {
      label: t.t("designs.loadSource"),
      cells: designs.map((d) =>
        d.input.load.kind === "meter" ? t.t("compare.source.meter") : t.t("compare.source.annual"),
      ),
    },
    {
      label: `${t.t("designs.investment")} (${first.vatReclaim ? t.t("designs.withoutVat") : t.t("designs.withVat")})`,
      cells: designs.map((d) => ils(sum(d).investmentIls)),
    },
    {
      label: t.t("designs.year1Benefit"),
      cells: designs.map((d) => ils(sum(d).year1BenefitIls)),
      rank: { values: designs.map((d) => sum(d).year1BenefitIls), better: "higher" },
    },
    { label: t.t("designs.annualPv"), cells: designs.map((d) => t.kwh(sum(d).annualPvKwh)) },
    {
      label: t.t("designs.selfConsumption"),
      cells: designs.map((d) => {
        const v = sum(d).selfConsumptionShare;
        return v === null ? "—" : t.percent(v);
      }),
    },
    {
      label: `${t.t("designs.npv")} (${t.t("designs.npvNote", { rate: t.percent(sum(first).discountRate) })})`,
      cells: designs.map((d) => ils(sum(d).npvIls)),
      rank: { values: designs.map((d) => sum(d).npvIls), better: "higher" },
    },
    {
      label: t.t("designs.irr"),
      cells: designs.map((d) => (sum(d).irr === null ? "—" : t.percent(sum(d).irr!))),
      rank: { values: designs.map((d) => sum(d).irr), better: "higher" },
    },
    {
      label: t.t("designs.payback"),
      cells: designs.map((d) => years(sum(d).paybackYears)),
      rank: { values: designs.map((d) => sum(d).paybackYears), better: "lower" },
    },
    {
      label: t.t("designs.totalProfit"),
      cells: designs.map((d) => ils(sum(d).totalProfitIls)),
      rank: { values: designs.map((d) => sum(d).totalProfitIls), better: "higher" },
    },
  ];
  const diffs = assumptionDifferences(designs);
  const horizon = Math.max(...designs.map((d) => d.result.finance.rows.length));
  const series = designs.map((d) => ({
    name: d.name,
    values: [
      -(d.result.finance.capex0 - d.result.finance.loanAmount),
      ...d.result.finance.rows.map((r) => r.cumulativeEquity),
    ],
  }));

  return (
    <>
      <PageHeader
        title={t.t("compare.title")}
        lead={t.t("compare.lead", { project: first.projectTitle, customer: first.customerName })}
      />
      {back}
      {diffs.length > 0 ? (
        <div style={{ marginBlockEnd: "var(--sp-space-5)" }}>
          <Alert tone="warn" title={t.t("compare.differs")}>
            <ul className="plain-list">
              {diffs.map((k) => (
                <li key={k}>{t.t(k)}</li>
              ))}
            </ul>
          </Alert>
        </div>
      ) : null}

      <Section title={t.t("compare.table")}>
        <TableScroll label={t.t("common.table", { name: t.t("compare.table") })}>
          <table className="sp-table">
            <thead>
              <tr>
                <th scope="col">{t.t("compare.metric")}</th>
                {designs.map((d) => (
                  <th scope="col" key={d.id}>
                    <Link to={`/designs/${d.id}`}>{d.name}</Link>{" "}
                    {d.summary.estimate ? <Badge tone="estimate">{t.t("common.estimate")}</Badge> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const best = r.rank ? bestIndex(r.rank.values, r.rank.better) : null;
                return (
                  <tr key={r.label}>
                    <th scope="row">{r.label}</th>
                    {r.cells.map((c, i) => (
                      <td key={designs[i]!.id}>
                        {c}
                        {best === i ? (
                          <>
                            {" "}
                            <Badge tone="ok">{t.t("compare.best")}</Badge>
                          </>
                        ) : null}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      </Section>

      <Section title={t.t("compare.cumulative")}>
        <LineSeries
          series={series}
          xLabels={Array.from({ length: horizon + 1 }, (_, i) => String(i))}
          title={t.t("compare.cumulative")}
          format={ils}
          scaleFormat={(v) => t.ilsCompact(v)}
          tableSummary={t.t("common.dataTable")}
          xHeader={t.t("designs.year")}
          readoutLabel={(i) => t.t("compare.readout", { n: String(i) })}
          keyboardHint={t.t("compare.keyboard")}
        />
      </Section>
    </>
  );
}
