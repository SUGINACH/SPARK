import { quickEstimate, type QuickEstimate } from "@spark/engine-lite";
import { Alert, Badge, Button, Checkbox, EmptyState, SelectField, TextField } from "@spark/ui";
import { useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { Screen } from "../app";
import { problem, useField } from "../field";

/**
 * A quick estimate at the customer's (SIZ-09): approximate annual formulas (@spark/engine-lite) with the
 * company's assumptions and the regulation in force, both sent to the sheet by SPARK on the computer. The
 * cost per kWp is typed here. The result is marked as an estimate, and can be kept in the project.
 */

const LAST_COST = "spark.field.costPerKwp";
const parse = (v: string) => (v.trim() === "" ? null : Number(v.replace(/,/g, "")));

export function EstimatePage() {
  const { id } = useParams();
  const { t, data, estimateSettings: s, write } = useField();
  const navigate = useNavigate();
  const project = data.projects.find((p) => p.id === id);
  const customer = project ? data.customers.find((c) => c.id === project.customerId) : undefined;
  const [form, setForm] = useState(() => ({
    annualKwh: project?.annualKwh ? String(project.annualKwh) : "",
    roofAreaM2: project?.roofAreaM2 ? String(project.roofAreaM2) : "",
    costPerKwp: (() => {
      try {
        return localStorage.getItem(LAST_COST) ?? "";
      } catch {
        return "";
      }
    })(),
    metering: "selfConsumptionSurplus" as "selfConsumptionSurplus" | "fullSale",
    selfShare: "30",
    reclaims: customer?.vatReclaim ?? false,
  }));
  const [result, setResult] = useState<QuickEstimate | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);

  if (!project) {
    return (
      <Screen title={t.t("field.estimate.title")} back>
        <EmptyState title={t.t("field.notFound")} />
      </Screen>
    );
  }
  const ready = !!(s && s.staircase && s.vatRate !== null);
  const values = {
    annualKwh: parse(form.annualKwh),
    roofAreaM2: parse(form.roofAreaM2),
    costPerKwp: parse(form.costPerKwp),
    selfShare: parse(form.selfShare),
  };
  const positive = (v: number | null) => v !== null && Number.isFinite(v) && v > 0;
  const errors = {
    annualKwh: positive(values.annualKwh) ? undefined : t.t("field.invalid.positive"),
    roofAreaM2: positive(values.roofAreaM2) ? undefined : t.t("field.invalid.positive"),
    costPerKwp: positive(values.costPerKwp) ? undefined : t.t("field.invalid.positive"),
    selfShare:
      values.selfShare !== null && values.selfShare >= 0 && values.selfShare <= 100
        ? undefined
        : t.t("field.invalid.percent"),
  };
  const set =
    (k: "annualKwh" | "roofAreaM2" | "costPerKwp" | "selfShare") => (e: { target: { value: string } }) => {
      setResult(null);
      setForm({ ...form, [k]: e.target.value });
    };

  function compute(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!s || !ready || Object.values(errors).some(Boolean)) return;
    try {
      localStorage.setItem(LAST_COST, form.costPerKwp);
    } catch {
      // remembering the cost is a convenience
    }
    setResult(
      quickEstimate({
        annualKwh: values.annualKwh!,
        roofAreaM2: values.roofAreaM2!,
        m2PerKwp: s.m2PerKwp,
        yieldKwhPerKwp: s.yieldKwhPerKwp,
        maxKwp: s.staircase!.maxKw,
        metering: form.metering,
        staircase: { ...s.staircase!, existingKwp: 0 },
        selfConsumptionShare: values.selfShare! / 100,
        retailPriceIlsExclVat: s.residentialPriceIlsExclVat ?? 0,
        costPerKwpExclVat: values.costPerKwp!,
        vatRate: s.vatRate!,
        customerReclaimsVat: form.reclaims,
      }),
    );
  }

  async function keep() {
    if (!result || !s) return;
    setBusy(true);
    setFailure(null);
    try {
      await write("designs", [
        {
          id: crypto.randomUUID(),
          projectId: project!.id,
          name: t.t("field.estimate.name", { when: t.date(new Date()) }),
          kind: "estimate",
          pvKwp: result.suggestedKwp,
          annualPvKwh: Math.round(result.annualProductionKwh),
          capexExVatIls: Math.round(result.suggestedKwp * values.costPerKwp!),
          firstYearValueIls: Math.round(result.annualValueIls),
          paybackYears:
            result.simplePaybackYears === null ? null : Math.round(result.simplePaybackYears * 10) / 10,
          details: {
            source: "quick estimate",
            annualKwh: values.annualKwh,
            roofAreaM2: values.roofAreaM2,
            costPerKwpExclVat: values.costPerKwp,
            metering: form.metering,
            selfConsumptionShare: values.selfShare! / 100,
            customerReclaimsVat: form.reclaims,
            investmentIls: Math.round(result.investmentIls),
            limitedBy: result.limitedBy,
            feedInAgorot: result.feedInAgorot,
            m2PerKwp: s.m2PerKwp,
            yieldKwhPerKwp: s.yieldKwhPerKwp,
            regulationVersion: s.regulationVersion ?? null,
          },
        },
      ]);
      navigate(`/projects/${project!.id}`, { replace: true });
    } catch (err) {
      setFailure(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen title={t.t("field.estimate.title")} back>
      <p className="sp-muted">{project.title}</p>
      {!ready ? <Alert tone="warn" title={t.t("field.estimate.noSettings")} /> : null}
      <form className="sp-form" onSubmit={compute} noValidate>
        <TextField
          label={t.t("field.project.annualKwh")}
          value={form.annualKwh}
          onChange={set("annualKwh")}
          error={tried ? errors.annualKwh : undefined}
          inputMode="numeric"
        />
        <TextField
          label={t.t("field.project.roof")}
          value={form.roofAreaM2}
          onChange={set("roofAreaM2")}
          error={tried ? errors.roofAreaM2 : undefined}
          inputMode="decimal"
        />
        <TextField
          label={t.t("field.estimate.costPerKwp")}
          hint={t.t("field.estimate.costPerKwpHint")}
          value={form.costPerKwp}
          onChange={set("costPerKwp")}
          error={tried ? errors.costPerKwp : undefined}
          inputMode="numeric"
        />
        <SelectField
          label={t.t("field.estimate.metering")}
          value={form.metering}
          onChange={(e) => {
            setResult(null);
            setForm({ ...form, metering: e.target.value as typeof form.metering });
          }}
          options={[
            { value: "selfConsumptionSurplus", label: t.t("field.estimate.metering.selfConsumptionSurplus") },
            { value: "fullSale", label: t.t("field.estimate.metering.fullSale") },
          ]}
        />
        {form.metering === "selfConsumptionSurplus" ? (
          <TextField
            label={t.t("field.estimate.selfShare")}
            hint={t.t("field.estimate.selfShareHint")}
            value={form.selfShare}
            onChange={set("selfShare")}
            error={tried ? errors.selfShare : undefined}
            inputMode="numeric"
          />
        ) : null}
        <Checkbox
          label={t.t("field.estimate.reclaims")}
          checked={form.reclaims}
          onChange={(e) => {
            setResult(null);
            setForm({ ...form, reclaims: e.target.checked });
          }}
        />
        <Button type="submit" variant="primary" disabled={!ready}>
          {t.t("field.estimate.compute")}
        </Button>
      </form>
      {result ? (
        <section className="fa-section fa-result" aria-labelledby="fa-result" aria-live="polite">
          <h2 id="fa-result">
            {t.t("field.estimate.result")} <Badge tone="estimate">{t.t("field.design.kind.estimate")}</Badge>
          </h2>
          <dl className="fa-facts">
            <dt>{t.t("field.estimate.kwp")}</dt>
            <dd>{t.t("field.unit.kwp", { n: result.suggestedKwp })}</dd>
            <dt>{t.t("field.estimate.limitedBy")}</dt>
            <dd>{t.t(`field.estimate.limitedBy.${result.limitedBy}`)}</dd>
            <dt>{t.t("field.estimate.production")}</dt>
            <dd>{t.t("field.unit.kwh", { n: Math.round(result.annualProductionKwh) })}</dd>
            <dt>{t.t("field.estimate.value")}</dt>
            <dd>{t.ils(result.annualValueIls)}</dd>
            <dt>
              {form.reclaims
                ? t.t("field.estimate.investmentExVat")
                : t.t("field.estimate.investmentInclVat")}
            </dt>
            <dd>{t.ils(result.investmentIls)}</dd>
            <dt>{t.t("field.estimate.payback")}</dt>
            <dd>
              {result.simplePaybackYears === null
                ? t.t("field.estimate.noPayback")
                : t.t("field.unit.years", { n: Math.round(result.simplePaybackYears * 10) / 10 })}
            </dd>
          </dl>
          <p className="sp-muted">{t.t("field.estimate.disclaimer")}</p>
          {failure ? <Alert title={problem(t, failure)} /> : null}
          <Button variant="primary" busy={busy} onClick={() => void keep()}>
            {t.t("field.estimate.keep")}
          </Button>
        </section>
      ) : null}
    </Screen>
  );
}
