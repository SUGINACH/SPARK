import type { HolyBackup } from "@spark/api-client";
import type { MessageKey } from "@spark/i18n";
import { Alert, Badge, BarSeries, Figures, Loading, PageHeader, Section, TableScroll } from "@spark/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { errorMessage, useApp } from "../lib/context";

/**
 * Shabbat and holiday backup from a saved meter file (CALC-14): the energy used in every window, and the battery
 * each chain length needs. The window is the company's setting; whether a solution is suitable is decided by the
 * customer's halachic authority, not by this screen.
 */
export function HolyBackupPage() {
  const { profileId = "" } = useParams();
  const { api, t } = useApp();
  const q = useQuery({
    queryKey: ["holy-backup", profileId],
    queryFn: () => api.loadProfiles.holyBackup(profileId),
  });
  if (q.isLoading) return <Loading label={t.t("common.loading")} />;
  if (q.error || !q.data) return <Alert title={errorMessage(t, q.error)} />;
  const b = q.data;
  const date = (iso: string) => t.date(`${iso}T12:00:00Z`);
  const offset = (minutes: number) =>
    minutes === 0
      ? t.t("holy.offset.at")
      : t.t(minutes < 0 ? "holy.offset.before" : "holy.offset.after", { n: String(Math.abs(minutes)) });
  const chain = (n: number) =>
    n <= 3 ? t.t(`holy.chain.${n}` as MessageKey) : t.t("holy.chain.n", { n: String(n) });
  const longest = b.requirements.reduce<HolyBackup["requirements"][number] | null>(
    (m, r) => (!m || r.nominalRequiredKwh > m.nominalRequiredKwh ? r : m),
    null,
  );
  const worst = b.windows.reduce<HolyBackup["windows"][number] | null>(
    (m, w) => (!m || w.energyKwh > m.energyKwh ? w : m),
    null,
  );

  return (
    <>
      <PageHeader
        title={t.t("holy.title")}
        lead={t.t("holy.lead", { name: b.profile.name, from: date(b.profile.from), to: date(b.profile.to) })}
      />
      <p style={{ marginBlockEnd: "var(--sp-space-4)" }}>
        <Link to={`/projects/${b.profile.projectId}?tab=data`}>{t.t("holy.back")}</Link>
      </p>
      <div style={{ marginBlockEnd: "var(--sp-space-5)" }}>
        <Alert
          tone="info"
          title={t.t("holy.window", {
            entry: offset(b.settings.entryOffsetMinutes),
            exit: offset(b.settings.exitOffsetMinutes),
          })}
        >
          <p>{t.t("holy.disclaimer")}</p>
        </Alert>
      </div>

      {b.windows.length === 0 ? (
        <Alert tone="warn" title={t.t("holy.none")} />
      ) : (
        <>
          {longest ? (
            <Section title={t.t("holy.required")}>
              <Figures
                items={[
                  {
                    label: t.t("holy.requiredFor", { chain: chain(longest.chainLength) }),
                    value: t.kwh(longest.nominalRequiredKwh),
                  },
                  { label: t.t("holy.usable"), value: t.kwh(longest.usableRequiredKwh) },
                  { label: t.t("holy.maxEnergy"), value: t.kwh(longest.energyKwh) },
                ]}
              />
              <p className="sp-muted">
                {t.t("holy.margin", {
                  margin: t.percent(b.settings.margin),
                  eff: t.percent(b.settings.dischargeEfficiency),
                  dod: t.percent(b.settings.depthOfDischarge),
                })}
              </p>
            </Section>
          ) : null}

          <Section title={t.t("holy.requirements")}>
            <TableScroll label={t.t("common.table", { name: t.t("holy.requirements") })}>
              <table className="sp-table">
                <thead>
                  <tr>
                    <th scope="col">{t.t("holy.chainLength")}</th>
                    <th scope="col" className="sp-num">
                      {t.t("holy.maxEnergy")}
                    </th>
                    <th scope="col">{t.t("holy.basis")}</th>
                    <th scope="col" className="sp-num">
                      {t.t("holy.usable")}
                    </th>
                    <th scope="col" className="sp-num">
                      {t.t("holy.nominal")}
                    </th>
                    <th scope="col" className="sp-num">
                      {t.t("holy.future")}
                    </th>
                    <th scope="col">{t.t("holy.next")}</th>
                  </tr>
                </thead>
                <tbody>
                  {b.requirements.map((r) => (
                    <tr key={r.chainLength}>
                      <th scope="row">{chain(r.chainLength)}</th>
                      <td className="sp-num">{t.kwh(r.energyKwh)}</td>
                      <td>
                        <Badge tone={r.basis === "measured" ? "ok" : "estimate"}>
                          {t.t(`holy.basis.${r.basis}`)}
                        </Badge>
                      </td>
                      <td className="sp-num">{t.kwh(r.usableRequiredKwh)}</td>
                      <td className="sp-num">{t.kwh(r.nominalRequiredKwh)}</td>
                      <td className="sp-num">{t.number(r.futureOccurrences)}</td>
                      <td>{r.nextOccurrences[0] ? date(r.nextOccurrences[0]) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </Section>

          <Section title={t.t("holy.windows")}>
            <BarSeries
              items={b.windows.map((w) => ({
                label: date(w.firstDay),
                value: w.energyKwh,
                highlight: w.start === worst?.start,
              }))}
              title={t.t("holy.windowsChart")}
              format={(v) => t.number(v, 0)}
              scaleFormat={(v) => t.kwh(v)}
              tableSummary={t.t("common.dataTable")}
              headers={[t.t("holy.date"), t.t("holy.energy")]}
            />
            {worst ? (
              <p className="sp-muted">
                {t.t("holy.worst", {
                  label: worst.label,
                  date: date(worst.firstDay),
                  energy: t.kwh(worst.energyKwh),
                })}
              </p>
            ) : null}
            <details className="exceptions-calendar">
              <summary>{t.t("common.table", { name: t.t("holy.windows") })}</summary>
              <TableScroll label={t.t("common.table", { name: t.t("holy.windows") })}>
                <table className="sp-table">
                  <thead>
                    <tr>
                      <th scope="col">{t.t("holy.date")}</th>
                      <th scope="col">{t.t("holy.name")}</th>
                      <th scope="col" className="sp-num">
                        {t.t("holy.hours")}
                      </th>
                      <th scope="col" className="sp-num">
                        {t.t("holy.energy")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {b.windows.map((w) => (
                      <tr key={w.start}>
                        <td>{date(w.firstDay)}</td>
                        <td>{w.label}</td>
                        <td className="sp-num">{t.number(w.hours, 1)}</td>
                        <td className="sp-num">{t.kwh(w.energyKwh)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            </details>
          </Section>
        </>
      )}
    </>
  );
}
