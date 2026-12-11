import type { MessageKey } from "@spark/i18n";
import {
  Alert,
  Badge,
  Button,
  Figures,
  Heatmap,
  HourBars,
  Loading,
  PageHeader,
  Section,
  StackedBars,
  TableScroll,
} from "@spark/ui";
import { useMutation } from "@tanstack/react-query";
import { useMemo, useRef, useState, type DragEvent } from "react";
import { errorMessage, useApp } from "../lib/context";
import { MeterQuestions, meterQuestion, type MeterAnswers } from "../components/meter-questions";
import { safeFileName, saveBlob } from "../components/document-frame";
import {
  baseName,
  MAX_METER_XLSX_BYTES,
  METER_FILE_ACCEPT,
  OldExcelError,
  readMeterFile,
  type MeterFileBody,
} from "../lib/files";
import { localHours, monthLabel } from "../lib/time";

interface Summary {
  count: number;
  median: number | null;
  trimmedMean: number | null;
  topMean: number | null;
  bottomMean: number | null;
}
interface Analysis {
  metadata: { customerName?: string; address?: string; meterType?: string; meterNumber?: string };
  quality: {
    resolutionMinutes: number;
    readingsUsed: number;
    meters: { code: string; label: string; role: string; readings: number; use: string }[];
    coverage: { ratio: number; expectedHours: number };
    warnings: {
      code: string;
      message: string;
      severity: string;
      details?: Record<string, string | number>;
    }[];
  };
  load: { startHour: number; values: (number | null)[] };
  aggregates: {
    totalKwh: number;
    totalCostIls: number;
    byMonth: { month: string; kwh: number; peakKwh: number; offPeakKwh: number }[];
    hourOfDayAverage: number[];
  };
  peakDays: { season: "winter" | "summer" | "combined"; consumption: Summary; cost: Summary }[];
  exceptions: {
    date: string;
    kind: "calendar" | "statistical";
    kwh: number | null;
    direction?: "high" | "low";
    reason: string;
  }[];
  yearOverYear: null | {
    previous: { from: string; to: string; kwh: number };
    current: { from: string; to: string; kwh: number };
    changeRatio: number | null;
    valid: boolean;
  };
}

type Choice = MeterAnswers;

export function AnalysisPage() {
  const { api, t } = useApp();
  const [source, setSource] = useState<MeterFileBody | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [fileError, setFileError] = useState<string | null>(null);
  const [choice, setChoice] = useState<Choice>({});
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const run = useMutation({
    mutationFn: (args: MeterFileBody & Choice) => api.analysis.meterFile<Analysis>(args),
  });

  // the same file and answers as the analysis on screen, as a workbook; nothing is saved
  const xlsx = useMutation({
    mutationFn: async () => {
      if (!source) return;
      const name = baseName(fileName) || t.t("analysis.title");
      saveBlob(await api.analysis.exportXlsx({ ...source, ...choice, name }), safeFileName(name, "xlsx"));
    },
  });

  async function load(file: File) {
    setFileError(null);
    run.reset();
    xlsx.reset();
    let body: MeterFileBody;
    try {
      body = await readMeterFile(file);
    } catch (e) {
      if (!(e instanceof OldExcelError)) throw e;
      setFileError(t.t("errors.oldExcel"));
      return;
    }
    if ("xlsx" in body && file.size > MAX_METER_XLSX_BYTES) {
      setFileError(t.t("errors.code.FILE_TOO_LARGE"));
      return;
    }
    setFileName(file.name);
    setSource(body);
    setChoice({});
    run.mutate(body);
  }
  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files[0];
    if (f) void load(f);
  }

  const asking = meterQuestion(run.error) !== null;

  return (
    <>
      <PageHeader
        title={t.t("analysis.title")}
        lead={t.t("analysis.lead")}
        action={
          run.data ? (
            <div className="sp-cluster">
              <Button variant="secondary" busy={xlsx.isPending} onClick={() => xlsx.mutate()}>
                {t.t("export.xlsx")}
              </Button>
              <Button variant="secondary" onClick={() => input.current?.click()}>
                {t.t("analysis.another")}
              </Button>
            </div>
          ) : undefined
        }
      />
      {xlsx.error ? <Alert title={errorMessage(t, xlsx.error)} /> : null}
      <input
        ref={input}
        type="file"
        accept={METER_FILE_ACCEPT}
        className="sp-visually-hidden"
        aria-label={t.t("analysis.choose")}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void load(f);
          e.target.value = "";
        }}
      />
      {!run.data && !run.isPending ? (
        <div
          className={`dropzone${over ? " is-over" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          <p>{t.t("analysis.drop")}</p>
          <Button variant="primary" onClick={() => input.current?.click()}>
            {t.t("analysis.choose")}
          </Button>
        </div>
      ) : null}
      {run.isPending ? <Loading label={t.t("analysis.analyzing")} /> : null}

      {fileError ? <Alert title={fileError} /> : null}
      {source ? (
        <MeterQuestions
          error={run.error}
          answers={choice}
          onAnswer={(next) => {
            setChoice(next);
            run.mutate({ ...source, ...next });
          }}
        />
      ) : null}
      {run.error && !asking ? <Alert title={errorMessage(t, run.error)} /> : null}
      {run.data ? <Results data={run.data} fileName={fileName} /> : null}
    </>
  );
}

function Results({ data, fileName }: { data: Analysis; fileName: string }) {
  const { t } = useApp();
  const kwh = (v: number) => t.number(v, v < 100 ? 1 : 0);
  const heat = useMemo(() => {
    const hours = localHours(data.load.startHour, data.load.values.length);
    const days = new Map<string, (number | null)[]>();
    hours.forEach((h, i) => {
      let row = days.get(h.dayKey);
      if (!row) {
        row = new Array<number | null>(24).fill(null);
        days.set(h.dayKey, row);
      }
      const v = data.load.values[i] ?? null;
      row[h.hour] = v === null ? null : (row[h.hour] ?? 0) + v;
    });
    return [...days].map(([label, values]) => ({ label, values }));
  }, [data]);
  const first = data.aggregates.byMonth[0]?.month;
  const last = data.aggregates.byMonth[data.aggregates.byMonth.length - 1]?.month;
  const seasonLabel: Record<string, MessageKey> = {
    winter: "analysis.winter",
    summer: "analysis.summer",
    combined: "analysis.combined",
  };

  return (
    <>
      <Section title={t.t("analysis.quality")}>
        <Figures
          items={[
            { label: t.t("analysis.total"), value: t.kwh(data.aggregates.totalKwh) },
            { label: t.t("analysis.cost"), value: t.ils(data.aggregates.totalCostIls) },
            {
              label: t.t("analysis.period"),
              value:
                first && last
                  ? `${monthLabel(first)} ${first.slice(0, 4)} – ${monthLabel(last)} ${last.slice(0, 4)}`
                  : "—",
            },
            { label: t.t("analysis.coverage"), value: t.percent(data.quality.coverage.ratio) },
            {
              label: t.t("analysis.resolution"),
              value: t.t("analysis.minutes", { n: data.quality.resolutionMinutes }),
            },
          ]}
        />
        <div className="sp-cluster" style={{ marginBlockStart: "var(--sp-space-4)" }}>
          <Badge tone="ok">{t.t("common.measured")}</Badge>
          <span className="sp-muted">{fileName}</span>
          {data.metadata.customerName ? (
            <span className="sp-muted">
              {t.t("analysis.fromFile")}: {data.metadata.customerName}
            </span>
          ) : null}
        </div>
        {data.quality.meters.length > 1 || data.quality.meters.some((m) => m.use !== "counted") ? (
          <MeterTable meters={data.quality.meters} />
        ) : null}
        {(["warning", "info"] as const).map((severity) => {
          const items = data.quality.warnings.filter(
            (w) => (w.severity === "warning") === (severity === "warning"),
          );
          return items.length > 0 ? (
            <div key={severity} style={{ marginBlockStart: "var(--sp-space-4)" }}>
              <Alert tone={severity === "warning" ? "warn" : "info"} title={t.t("analysis.notes")}>
                <ul style={{ margin: 0, paddingInlineStart: "1.2rem" }}>
                  {items.map((w) => (
                    <li key={w.code}>
                      {t.t(`warning.${w.code}` as MessageKey) === `warning.${w.code}`
                        ? w.message
                        : t.t(`warning.${w.code}` as MessageKey, w.details ?? {})}
                    </li>
                  ))}
                </ul>
              </Alert>
            </div>
          ) : null;
        })}
      </Section>

      <Section title={t.t("analysis.monthly")}>
        <StackedBars
          title={t.t("analysis.monthly")}
          bars={data.aggregates.byMonth.map((m, i) => ({
            label: monthLabel(m.month),
            // the year appears under the first bar and under every January
            group: i === 0 || m.month.endsWith("-01") ? m.month.slice(0, 4) : undefined,
            offPeak: m.offPeakKwh,
            peak: m.peakKwh,
          }))}
          legend={{ peak: t.t("analysis.peak"), offPeak: t.t("analysis.offPeak") }}
          format={kwh}
          scaleFormat={(v) => t.kwh(v)}
          tableSummary={t.t("common.dataTable")}
          headers={[
            t.t("analysis.month"),
            t.t("analysis.offPeak"),
            t.t("analysis.peak"),
            t.t("common.total"),
          ]}
        />
      </Section>

      <div className="split">
        <Section title={t.t("analysis.hourly")}>
          <HourBars
            title={t.t("analysis.hourly")}
            values={data.aggregates.hourOfDayAverage}
            peakHours={[]}
            format={(v) => t.number(v, 2)}
            tableSummary={t.t("common.dataTable")}
            headers={[t.t("analysis.hour"), t.t("analysis.consumption")]}
          />
          <p className="sp-muted" style={{ fontSize: "var(--sp-step--1)" }}>
            {t.t("analysis.hourlyNote")}
          </p>
        </Section>
        <Section title={t.t("analysis.heatmap")}>
          <Heatmap days={heat} title={t.t("analysis.heatmap")} note={t.t("analysis.missing")} />
        </Section>
      </div>

      <Section title={t.t("analysis.peakDays")}>
        <TableScroll label={t.t("common.table", { name: t.t("analysis.peakDays") })}>
          <table className="sp-table">
            <thead>
              <tr>
                <th scope="col" />
                <th scope="col" className="sp-num">
                  {t.t("analysis.days")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("analysis.median")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("analysis.trimmed")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("analysis.top")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("analysis.bottom")}
                </th>
              </tr>
            </thead>
            <tbody>
              {data.peakDays.map((p) => (
                <tr key={p.season}>
                  <th scope="row">{t.t(seasonLabel[p.season]!)}</th>
                  <td className="sp-num">{t.number(p.consumption.count)}</td>
                  {(["median", "trimmedMean", "topMean", "bottomMean"] as const).map((k) => (
                    <td className="sp-num" key={k}>
                      {p.consumption[k] === null ? "—" : kwh(p.consumption[k]!)}
                      <br />
                      <span className="sp-muted">{p.cost[k] === null ? "" : t.ils(p.cost[k]!)}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Section>

      <Section title={t.t("analysis.yoy")}>
        {data.yearOverYear ? (
          <Figures
            items={[
              { label: t.t("analysis.previous"), value: t.kwh(data.yearOverYear.previous.kwh) },
              { label: t.t("analysis.current"), value: t.kwh(data.yearOverYear.current.kwh) },
              {
                label: t.t("analysis.change"),
                value:
                  data.yearOverYear.changeRatio === null ? "—" : t.percent(data.yearOverYear.changeRatio),
              },
            ]}
          />
        ) : (
          <p className="sp-muted">{t.t("analysis.noYoy")}</p>
        )}
      </Section>

      <Section title={t.t("analysis.exceptions")}>
        <Exceptions exceptions={data.exceptions} format={kwh} />
      </Section>
    </>
  );
}

const STATISTICAL_SHOWN = 40;

/** Statistical outliers first (they need attention); calendar days, which explain themselves, folded below. */
function Exceptions({
  exceptions,
  format,
}: {
  exceptions: Analysis["exceptions"];
  format: (v: number) => string;
}) {
  const { t } = useApp();
  const statistical = exceptions.filter((e) => e.kind === "statistical");
  const calendar = exceptions.filter((e) => e.kind === "calendar");
  const shown = statistical.slice(0, STATISTICAL_SHOWN);
  return (
    <>
      <p className="sp-muted">{t.t("analysis.exceptionsLead")}</p>
      {shown.length === 0 ? (
        <p>{t.t("analysis.noStatistical")}</p>
      ) : (
        <TableScroll label={t.t("common.table", { name: t.t("analysis.exceptions") })}>
          <table className="sp-table">
            <thead>
              <tr>
                <th scope="col">{t.t("analysis.date")}</th>
                <th scope="col">{t.t("analysis.reason")}</th>
                <th scope="col" className="sp-num">
                  {t.t("analysis.consumption")}
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => (
                <tr key={`${e.date}-statistical`}>
                  <td>{t.date(`${e.date}T12:00:00Z`)}</td>
                  <td>
                    <Badge tone="peak">
                      {t.t(e.direction === "low" ? "analysis.exception.low" : "analysis.exception.high")}
                    </Badge>
                  </td>
                  <td className="sp-num">{e.kwh === null ? "—" : format(e.kwh)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {statistical.length > shown.length ? (
        <p className="sp-muted">
          {t.t("analysis.moreStatistical", { n: statistical.length - shown.length })}
        </p>
      ) : null}
      {calendar.length > 0 ? (
        <details className="exceptions-calendar">
          <summary>{t.t("analysis.calendarDays", { n: calendar.length })}</summary>
          <TableScroll
            label={t.t("common.table", { name: t.t("analysis.calendarDays", { n: calendar.length }) })}
          >
            <table className="sp-table">
              <thead>
                <tr>
                  <th scope="col">{t.t("analysis.date")}</th>
                  <th scope="col">{t.t("analysis.reason")}</th>
                  <th scope="col" className="sp-num">
                    {t.t("analysis.consumption")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {calendar.map((e) => (
                  <tr key={`${e.date}-calendar`}>
                    <td>{t.date(`${e.date}T12:00:00Z`)}</td>
                    <td>{e.reason}</td>
                    <td className="sp-num">{e.kwh === null ? "—" : format(e.kwh)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </details>
      ) : null}
    </>
  );
}

/** How each meter in the file was counted (CALC-02): a check meter, a meter not counted, one read as production. */
function MeterTable({ meters }: { meters: Analysis["quality"]["meters"] }) {
  const { t } = useApp();
  const role = (r: string) => t.t(`meters.role.${r}` as MessageKey);
  return (
    <TableScroll label={t.t("common.table", { name: t.t("meters.title") })}>
      <table className="sp-table" style={{ marginBlockStart: "var(--sp-space-4)" }}>
        <thead>
          <tr>
            <th scope="col">{t.t("meters.code")}</th>
            <th scope="col">{t.t("meters.label")}</th>
            <th scope="col">{t.t("meters.countedAs")}</th>
            <th scope="col" className="sp-num">
              {t.t("meters.readings")}
            </th>
          </tr>
        </thead>
        <tbody>
          {meters.map((m) => (
            <tr key={m.code}>
              <th scope="row">
                <bdi>{m.code}</bdi>
              </th>
              <td>{role(m.label ?? m.role)}</td>
              <td>{m.use === "copy" || m.use === "ignored" ? t.t(`meters.use.${m.use}`) : role(m.role)}</td>
              <td className="sp-num">{t.number(m.readings)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}
