import type { DesignSensitivity } from "@spark/api-client";
import { isolate, type MessageKey } from "@spark/i18n";
import { Alert, Button, Section, TableScroll, Tornado } from "@spark/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { errorMessage, useApp } from "../lib/context";

type Row = DesignSensitivity["rows"][number];

/**
 * One-at-a-time sensitivity of a saved design (SIZ-10). Computed on request: about sixteen evaluations of
 * the design on the server.
 */
export function SensitivitySection({ designId }: { designId: string }) {
  const { api, t } = useApp();
  const [asked, setAsked] = useState(false);
  const q = useQuery({
    queryKey: ["sensitivity", designId],
    queryFn: () => api.designs.sensitivity(designId),
    enabled: asked,
    // a saved design does not change, so neither does its analysis
    staleTime: Number.POSITIVE_INFINITY,
  });
  // one isolated run, sign included, so the sign stays in front of the number in right-to-left text
  const bare = (s: string) => s.replace(/[\u2068\u2069]/g, "");
  const signed = (x: number) =>
    isolate(`${x > 1e-12 ? "+" : x < -1e-12 ? "−" : ""}${bare(t.number(Math.abs(x) * 100, 1))}%`);
  /** A rate, with the same minus sign as the changes. */
  const rate = (v: number) => (v < -1e-12 ? isolate(`−${bare(t.percent(-v, 1))}`) : t.percent(v, 1));
  /** A value of the variable as written at a bar end: a change for factors, the rate itself otherwise. */
  const value = (r: Row, v: number) => (r.kind === "relative" ? signed(v - 1) : rate(v));
  const label = (r: Row) => t.t(`sens.var.${r.variable}` as MessageKey);
  const payback = (y: number | null) => (y === null ? "—" : t.t("designs.years", { n: t.number(y, 1) }));
  const irr = (v: number | null) => (v === null ? "—" : t.percent(v));

  const s = q.data;
  // the widest swing first: the assumptions that matter most lead
  const rows = s
    ? [...s.rows].sort(
        (a, b) => Math.abs(b.atHigh.npvIls - b.atLow.npvIls) - Math.abs(a.atHigh.npvIls - a.atLow.npvIls),
      )
    : [];

  return (
    <Section title={t.t("sens.title")}>
      <p className="sp-muted" style={{ marginBlockEnd: "var(--sp-space-3)" }}>
        {t.t("sens.lead")}
      </p>
      {!s ? (
        <Button variant="secondary" busy={q.isFetching} onClick={() => setAsked(true)}>
          {q.isFetching ? t.t("sens.running") : t.t("sens.run")}
        </Button>
      ) : null}
      {q.error ? <Alert title={errorMessage(t, q.error)} /> : null}
      {s ? (
        <>
          {!s.current ? (
            <Alert
              tone="info"
              title={t.t("sens.reevaluated", { base: t.ils(s.base.npvIls), saved: t.ils(s.saved.npvIls) })}
            />
          ) : null}
          <Tornado
            rows={rows.map((r) => ({
              label: label(r),
              atLow: r.atLow.npvIls,
              atHigh: r.atHigh.npvIls,
              lowLabel: value(r, r.low),
              highLabel: value(r, r.high),
            }))}
            base={s.base.npvIls}
            title={t.t("sens.chart")}
            format={(v) => t.ils(v)}
            scaleFormat={(v) => t.ilsCompact(v)}
            legend={{ lower: t.t("sens.lower"), higher: t.t("sens.higher"), base: t.t("sens.base") }}
            tableSummary={t.t("common.dataTable")}
            headers={[
              t.t("sens.col.variable"),
              t.t("sens.col.low"),
              t.t("sens.col.atLow"),
              t.t("sens.col.high"),
              t.t("sens.col.atHigh"),
            ]}
          />
          <p className="sp-muted">{t.t("sens.steps")}</p>
          <details className="exceptions-calendar">
            <summary>{t.t("sens.details")}</summary>
            <TableScroll label={t.t("sens.details")}>
              <table className="sp-table">
                <thead>
                  <tr>
                    <th scope="col">{t.t("sens.col.variable")}</th>
                    <th scope="col" className="sp-num">
                      {t.t("sens.col.irrLow")}
                    </th>
                    <th scope="col" className="sp-num">
                      {t.t("sens.col.irrHigh")}
                    </th>
                    <th scope="col" className="sp-num">
                      {t.t("sens.col.paybackLow")}
                    </th>
                    <th scope="col" className="sp-num">
                      {t.t("sens.col.paybackHigh")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.variable}>
                      <th scope="row">
                        {label(r)}{" "}
                        <span className="sp-muted">
                          ({value(r, r.low)} / {value(r, r.high)})
                        </span>
                      </th>
                      <td className="sp-num">{irr(r.atLow.irr)}</td>
                      <td className="sp-num">{irr(r.atHigh.irr)}</td>
                      <td className="sp-num">{payback(r.atLow.paybackYears)}</td>
                      <td className="sp-num">{payback(r.atHigh.paybackYears)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </details>
        </>
      ) : null}
    </Section>
  );
}
