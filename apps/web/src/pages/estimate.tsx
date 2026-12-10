import { quickEstimate, type QuickEstimate } from "@spark/engine-lite";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Figures,
  PageHeader,
  Section,
  SelectField,
  TextField,
} from "@spark/ui";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useApp } from "../lib/context";

interface DatedEntry<T> {
  validFrom: string;
  validTo: string | null;
  value: T;
}
interface PackSnapshot {
  generation: {
    fitStaircase: DatedEntry<{ tiers: { fromKw: number; toKw: number; rate: number }[]; maxKw: number }>[];
  };
  retail: { flatTariff: Record<string, DatedEntry<{ price: number }>[]> };
  vat: DatedEntry<{ rate: number }>[];
}

const SNAPSHOT_KEY = "spark.regulation.IL";
const today = () => new Date().toISOString().slice(0, 10);
const current = <T,>(entries: DatedEntry<T>[] | undefined): T | undefined => {
  if (!entries?.length) return undefined;
  const d = today();
  const valid = entries.filter((e) => e.validFrom <= d && (e.validTo === null || e.validTo >= d));
  // after the last loaded period, the latest entry is the best available assumption
  return (valid[0] ?? entries.slice().sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0])?.value;
};

/** The regulation snapshot: from the server when online, from the last synced copy offline. */
function useRegulationSnapshot() {
  const { api } = useApp();
  return useQuery({
    queryKey: ["regulation", "IL"],
    queryFn: async () => {
      try {
        const pack = await api.regulation.pack<PackSnapshot>();
        try {
          localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(pack));
        } catch {
          /* storage unavailable */
        }
        return pack;
      } catch (e) {
        try {
          const cached = localStorage.getItem(SNAPSHOT_KEY);
          if (cached) return JSON.parse(cached) as PackSnapshot;
        } catch {
          /* storage unavailable */
        }
        throw e;
      }
    },
    staleTime: 60 * 60_000,
  });
}

export function EstimatePage() {
  const { t } = useApp();
  const snapshot = useRegulationSnapshot();
  const [form, setForm] = useState({
    annualKwh: "",
    roofAreaM2: "",
    m2PerKwp: "6",
    yieldKwhPerKwp: "1550",
    metering: "fullSale" as "fullSale" | "selfConsumptionSurplus",
    retail: "",
    cost: "",
    vatReclaim: false,
  });
  const [result, setResult] = useState<QuickEstimate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));

  const staircase = current(snapshot.data?.generation.fitStaircase);
  const flat = current(snapshot.data?.retail.flatTariff.residential);
  const vat = current(snapshot.data?.vat)?.rate;

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const num = (s: string) => (s.trim() === "" ? undefined : Number(s));
    const retail = num(form.retail) ?? (flat ? flat.price / 100 : undefined);
    try {
      if (!staircase || vat === undefined) throw new Error(t.t("errors.network"));
      setResult(
        quickEstimate({
          annualKwh: num(form.annualKwh),
          roofAreaM2: Number(form.roofAreaM2),
          m2PerKwp: Number(form.m2PerKwp),
          yieldKwhPerKwp: Number(form.yieldKwhPerKwp),
          maxKwp: staircase.maxKw,
          metering: form.metering,
          staircase: { tiers: staircase.tiers, maxKw: staircase.maxKw, existingKwp: 0 },
          retailPriceIlsExclVat: retail ?? 0,
          costPerKwpExclVat: Number(form.cost),
          vatRate: vat,
          customerReclaimsVat: form.vatReclaim,
        }),
      );
    } catch (err) {
      setResult(null);
      setError(err instanceof Error && !("issues" in err) ? err.message : t.t("errors.validation"));
    }
  }

  return (
    <>
      <PageHeader title={t.t("estimate.title")} lead={t.t("estimate.lead")} />
      <div className="split">
        <form className="sp-form" onSubmit={submit} noValidate>
          <div className="sp-form__row">
            <TextField
              label={t.t("estimate.consumption")}
              inputMode="decimal"
              dir="ltr"
              value={form.annualKwh}
              onChange={(e) => set("annualKwh", e.target.value)}
            />
            <TextField
              label={t.t("estimate.roof")}
              inputMode="decimal"
              dir="ltr"
              value={form.roofAreaM2}
              onChange={(e) => set("roofAreaM2", e.target.value)}
            />
          </div>
          <div className="sp-form__row">
            <TextField
              label={t.t("estimate.m2PerKwp")}
              inputMode="decimal"
              dir="ltr"
              value={form.m2PerKwp}
              onChange={(e) => set("m2PerKwp", e.target.value)}
            />
            <TextField
              label={t.t("estimate.yield")}
              inputMode="decimal"
              dir="ltr"
              value={form.yieldKwhPerKwp}
              onChange={(e) => set("yieldKwhPerKwp", e.target.value)}
            />
          </div>
          <SelectField
            label={t.t("estimate.metering")}
            value={form.metering}
            onChange={(e) => set("metering", e.target.value)}
            options={[
              { value: "fullSale", label: t.t("estimate.metering.fullSale") },
              { value: "selfConsumptionSurplus", label: t.t("estimate.metering.selfConsumptionSurplus") },
            ]}
          />
          <div className="sp-form__row">
            <TextField
              label={t.t("estimate.retail")}
              inputMode="decimal"
              dir="ltr"
              placeholder={flat ? String(flat.price / 100) : ""}
              value={form.retail}
              onChange={(e) => set("retail", e.target.value)}
            />
            <TextField
              label={t.t("estimate.cost")}
              inputMode="decimal"
              dir="ltr"
              value={form.cost}
              onChange={(e) => set("cost", e.target.value)}
            />
          </div>
          <Checkbox
            label={t.t("estimate.vatReclaim")}
            checked={form.vatReclaim}
            onChange={(e) => set("vatReclaim", e.target.checked)}
          />
          {error ? <Alert title={error} /> : null}
          <div className="sp-form__actions">
            <Button type="submit" variant="primary">
              {t.t("estimate.calculate")}
            </Button>
          </div>
        </form>
        <div>
          {result ? (
            <Section
              title={t.t("estimate.size")}
              action={<Badge tone="estimate">{t.t("common.estimate")}</Badge>}
            >
              <Figures
                items={[
                  {
                    label: t.t(`estimate.limitedBy.${result.limitedBy}`),
                    value: <>{t.number(result.suggestedKwp, 1)} קוו"ט</>,
                  },
                  { label: t.t("estimate.production"), value: t.kwh(result.annualProductionKwh) },
                  { label: t.t("estimate.feedIn"), value: t.number(result.feedInAgorot, 2) },
                  { label: t.t("estimate.value"), value: t.ils(result.annualValueIls) },
                  { label: t.t("estimate.investment"), value: t.ils(result.investmentIls) },
                  {
                    label: t.t("estimate.payback"),
                    value:
                      result.simplePaybackYears === null
                        ? "—"
                        : t.t("estimate.years", { n: Math.round(result.simplePaybackYears * 10) / 10 }),
                  },
                ]}
              />
            </Section>
          ) : null}
        </div>
      </div>
    </>
  );
}
