import type {
  CatalogItemDto,
  FileDto,
  LoadEstimateDto,
  LoadProfileDto,
  PriceListDto,
} from "@spark/api-client";
import {
  bomChecks,
  DesignRequest,
  MeteringModel,
  priceBom,
  PropertyType,
  type BomInputParsed,
  type DesignInput,
} from "@spark/domain";
import type { MessageKey } from "@spark/i18n";
import { Alert, Button, Checkbox, SelectField, TextField } from "@spark/ui";
import { useMemo, useState, type FormEvent } from "react";
import { errorMessage, fieldErrors, useApp } from "../lib/context";
import {
  isEstimateSource,
  loadFromSource,
  loadPropertyType,
  sourceOptions,
  sourceValue,
  type LoadChoices,
} from "../lib/load-source";
import { ProductionSource } from "./production-source";
import { BomEditor, itemFacts, lineKey, type BomDraft, type BomDraftLine } from "./bom";

type CostMode = "bom" | "manual";

type Draft = {
  name: string;
  /** "annual", or the id of a saved meter file */
  source: string;
  annualKwh: string;
  propertyType: string;
  kwp: string;
  batteryKwh: string;
  metering: string;
  fitTrack: "staircase" | "accelerated";
  urbanPremium: boolean;
  holyBackup: boolean;
  costMode: CostMode;
  bom: BomDraft;
  capexPv: string;
  capexStorage: string;
  capexOther: string;
  loan: boolean;
  loanFraction: string;
  loanRate: string;
  loanYears: string;
};

/** The catalog the bill of quantities is priced from, as the page loaded it. */
export interface DesignCatalog {
  items: CatalogItemDto[];
  costVisible: boolean;
  priceLists: PriceListDto[];
  /** The version the items are priced in (null when the company has none). */
  priceListId: string | null;
  onPriceListChange: (id: string) => void;
}

const str = (v: number | undefined | null) => (v === undefined || v === null ? "" : String(v));
/** Accepts "1,250.5" and "1250.5"; empty → undefined. */
const num = (v: string): number | undefined => {
  const t = v.replace(/[,\s₪%]/g, "");
  if (t === "") return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : Number.NaN;
};
const pct = (v: string) => {
  const n = num(v);
  return n === undefined ? undefined : n / 100;
};
/** Percent as typed back from a share (0.05 → "5"), without float noise. */
const pctText = (share: number | undefined | null) =>
  share ? String(Math.round(share * 100 * 1e6) / 1e6) : "";

function bomDraftFrom(initial: DesignInput | undefined): BomDraft {
  const b = initial?.bom;
  if (!b) return { lines: [], discount: "" };
  return {
    discount: pctText(b.discountPct),
    lines: b.lines.map((l): BomDraftLine =>
      l.kind === "item"
        ? {
            key: lineKey(),
            kind: "item",
            itemId: l.itemId,
            quantity: str(l.quantity),
            discount: pctText(l.discountPct),
          }
        : {
            key: lineKey(),
            kind: "custom",
            description: l.description,
            unit: l.unit ?? "unit",
            capexGroup: l.capexGroup,
            quantity: str(l.quantity),
            unitPrice: str(l.unitPriceIls),
            unitCost: str(l.unitCostIls),
          },
    ),
  };
}

function draftFrom(
  initial: DesignInput | undefined,
  name: string,
  choices: LoadChoices,
  catalogUsable: boolean,
): Draft {
  const load = initial?.load;
  return {
    name,
    source: sourceValue(load, choices, !initial),
    annualKwh: load?.kind === "annual" ? str(load.annualKwh) : "",
    propertyType: loadPropertyType(load),
    kwp: str(initial?.system.kwp),
    batteryKwh: str(initial?.system.batteryKwh ?? 0),
    metering: initial?.metering ?? "selfConsumptionSurplus",
    fitTrack: initial?.fitTrack ?? "staircase",
    urbanPremium: initial?.urbanPremium ?? false,
    holyBackup: initial?.holyBackup ?? false,
    // a copy keeps the way its source was priced; a new design starts from the catalog when it has prices
    costMode: initial ? (initial.bom ? "bom" : "manual") : catalogUsable ? "bom" : "manual",
    bom: bomDraftFrom(initial),
    capexPv: str(initial?.capexExVat.pv),
    capexStorage: str(initial?.capexExVat.storage ?? 0),
    capexOther: str(initial?.capexExVat.other ?? 0),
    loan: !!initial?.loan,
    loanFraction: initial?.loan ? str(initial.loan.fraction * 100) : "",
    loanRate: initial?.loan ? str(initial.loan.rate * 100) : "",
    loanYears: initial?.loan ? str(initial.loan.years) : "",
  };
}

/** The bill of quantities as the schema takes it; with `lenient`, what cannot be read is left out (preview). */
function bomCandidate(b: BomDraft, priceListId: string | null, lenient: boolean) {
  const n = (v: string) => {
    const x = num(v);
    return lenient && x !== undefined && !(x > 0) ? undefined : x;
  };
  const share = (v: string) => {
    const x = pct(v);
    return lenient ? (x !== undefined && x >= 0 && x <= 1 ? x : 0) : (x ?? 0);
  };
  return {
    priceListId,
    discountPct: lenient ? Math.min(0.9, share(b.discount)) : share(b.discount),
    lines: b.lines.map((l) =>
      l.kind === "item"
        ? { kind: "item" as const, itemId: l.itemId, quantity: n(l.quantity), discountPct: share(l.discount) }
        : {
            kind: "custom" as const,
            description: l.description,
            unit: l.unit,
            capexGroup: l.capexGroup,
            quantity: n(l.quantity),
            unitPriceIls: lenient ? Math.max(0, num(l.unitPrice) || 0) : num(l.unitPrice),
            unitCostIls: num(l.unitCost) ?? null,
          },
    ),
  };
}

/**
 * Design inputs. The investment is priced from a bill of quantities (DES-02) or entered as amounts. The server
 * evaluates the design and prices the bill of quantities again; the form previews it with the same function.
 */
export function DesignForm({
  initial,
  defaultName,
  profiles = [],
  estimates = [],
  files = [],
  companyYield = null,
  catalog,
  roofAreaM2 = null,
  onSubmit,
  onCancel,
}: {
  initial?: DesignInput;
  defaultName: string;
  /** Meter files saved on the project. */
  profiles?: LoadProfileDto[];
  /** Consumption estimates saved on the project. */
  estimates?: LoadEstimateDto[];
  /** The project's files: its EPW weather files can give the production (E-09). */
  files?: FileDto[];
  /** The company's yield, kWh per kWp, for the production choice. */
  companyYield?: number | null;
  /** The catalog for a bill of quantities; without it the investment is entered as amounts. */
  catalog?: DesignCatalog;
  /** The site's roof area, for the roof check. */
  roofAreaM2?: number | null;
  onSubmit: (input: DesignRequest) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useApp();
  const usable = !!catalog && catalog.items.some((i) => i.active && i.price);
  const [d, setD] = useState<Draft>(() => draftFrom(initial, defaultName, { profiles, estimates }, usable));
  const [weatherFileId, setWeatherFileId] = useState(initial?.weatherFileId ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  const bomMode = d.costMode === "bom" && !!catalog;
  const facts = useMemo(() => itemFacts(catalog?.items ?? []), [catalog?.items]);
  const priceListId = catalog?.priceListId ?? null;
  const priced = useMemo(
    () =>
      priceBom(bomCandidate(d.bom, priceListId, true) as BomInputParsed, facts, {
        kwp: Math.max(0, num(d.kwp) || 0),
        batteryKwh: Math.max(0, num(d.batteryKwh) || 0),
      }),
    [d.bom, facts, d.kwp, d.batteryKwh, priceListId],
  );
  const checks = useMemo(() => bomChecks(priced, facts, { roofAreaM2 }), [priced, facts, roofAreaM2]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    // without a battery the storage fields are hidden, and what they still hold must not be sent
    const battery = bomMode ? priced.system.batteryKwh : (num(d.batteryKwh) ?? 0);
    const kwp = bomMode ? priced.system.kwp : num(d.kwp);
    const common = {
      name: d.name,
      load: loadFromSource(d.source, num(d.annualKwh), d.propertyType),
      ...(weatherFileId ? { weatherFileId } : {}),
      system: { kwp, batteryKwh: battery },
      metering: d.metering,
      fitTrack: d.fitTrack,
      urbanPremium: d.urbanPremium,
      holyBackup: d.holyBackup && battery > 0,
      loan: d.loan ? { fraction: pct(d.loanFraction), rate: pct(d.loanRate), years: num(d.loanYears) } : null,
    };
    const candidate = bomMode
      ? { ...common, bom: bomCandidate(d.bom, catalog!.priceListId, false) }
      : {
          ...common,
          capexExVat: {
            pv: num(d.capexPv),
            storage: battery > 0 ? (num(d.capexStorage) ?? 0) : 0,
            other: num(d.capexOther) ?? 0,
          },
        };
    const parsed = DesignRequest.safeParse(candidate);
    const next: Record<string, string> = {};
    if (!parsed.success) {
      for (const i of parsed.error.issues) {
        const key = i.path.join(".");
        next[key] =
          i.code === "invalid_type" || i.code === "invalid_value"
            ? t.t("errors.required")
            : t.t("errors.invalid");
      }
      if (bomMode && d.bom.lines.length === 0) next.bom = t.t("bom.required");
    } else if (bomMode) {
      if (priced.problems.length > 0) next.bom = t.t("errors.code.BOM_INVALID");
      if (parsed.data.system.kwp + parsed.data.system.batteryKwh <= 0)
        next["system.kwp"] = t.t("errors.required");
    } else if (
      (parsed.data.system.kwp > 0 && (parsed.data.capexExVat?.pv ?? 0) <= 0) ||
      parsed.data.system.kwp + parsed.data.system.batteryKwh <= 0
    ) {
      next["capexExVat.pv"] = t.t("errors.required");
    }
    setErrors(next);
    if (!parsed.success || Object.keys(next).length > 0) {
      setFailure(t.t("errors.validation"));
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      await onSubmit(parsed.data);
    } catch (err) {
      setErrors(fieldErrors(err, t));
      setFailure(errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  const hasBattery = (bomMode ? priced.system.batteryKwh : (num(d.batteryKwh) ?? 0)) > 0;
  const fromPanels = bomMode && priced.system.kwpFromPanels;
  const fromBatteries = bomMode && priced.system.kwhFromBatteries;
  return (
    <form className="sp-form" onSubmit={submit} noValidate>
      <TextField
        label={t.t("designs.name")}
        value={d.name}
        onChange={(e) => set("name", e.target.value)}
        error={errors.name}
      />
      <ProductionSource
        files={files}
        value={weatherFileId}
        onChange={setWeatherFileId}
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
        {d.source === "annual" ? (
          <TextField
            label={t.t("designs.annualKwh")}
            value={d.annualKwh}
            onChange={(e) => set("annualKwh", e.target.value)}
            error={errors["load.annualKwh"]}
            inputMode="decimal"
            dir="ltr"
          />
        ) : null}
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
        <TextField
          label={t.t("designs.kwp")}
          hint={fromPanels ? t.t("designs.fromPanels") : undefined}
          value={fromPanels ? String(priced.system.kwp) : d.kwp}
          readOnly={fromPanels}
          onChange={(e) => set("kwp", e.target.value)}
          error={errors["system.kwp"]}
          inputMode="decimal"
          dir="ltr"
        />
        <TextField
          label={t.t("designs.batteryKwh")}
          hint={fromBatteries ? t.t("designs.fromBatteries") : t.t("designs.batteryHint")}
          value={fromBatteries ? String(priced.system.batteryKwh) : d.batteryKwh}
          readOnly={fromBatteries}
          onChange={(e) => set("batteryKwh", e.target.value)}
          error={errors["system.batteryKwh"]}
          inputMode="decimal"
          dir="ltr"
        />
      </div>
      <div className="sp-form__row">
        <SelectField
          label={t.t("designs.metering")}
          value={d.metering}
          onChange={(e) => set("metering", e.target.value)}
          options={MeteringModel.options.map((m) => ({
            value: m,
            label: t.t(`metering.${m}` as MessageKey),
          }))}
        />
        <SelectField
          label={t.t("designs.fitTrack")}
          value={d.fitTrack}
          onChange={(e) => set("fitTrack", e.target.value as Draft["fitTrack"])}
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
      {hasBattery ? (
        <Checkbox
          label={t.t("designs.holyBackup")}
          hint={t.t("designs.holyBackupHint")}
          checked={d.holyBackup}
          onChange={(e) => set("holyBackup", e.target.checked)}
        />
      ) : null}

      <fieldset className="settings-group design-costs">
        <legend>{t.t("designs.costs")}</legend>
        {catalog ? (
          <div className="choice-row" role="radiogroup" aria-label={t.t("designs.costMode")}>
            {(["bom", "manual"] as const).map((m) => (
              <label key={m} className="choice">
                <input
                  type="radio"
                  name="costMode"
                  value={m}
                  checked={d.costMode === m}
                  onChange={() => set("costMode", m)}
                />
                {t.t(`designs.costMode.${m}`)}
              </label>
            ))}
          </div>
        ) : null}
        {bomMode ? (
          <>
            {catalog.priceLists.length > 0 && catalog.priceListId ? (
              <SelectField
                label={t.t("catalog.priceList")}
                value={catalog.priceListId}
                onChange={(e) => catalog.onPriceListChange(e.target.value)}
                options={catalog.priceLists.map((l) => ({
                  value: l.id,
                  label: `${t.t("catalog.priceListOption", {
                    name: l.name,
                    date: t.date(`${l.validFrom}T12:00:00Z`),
                  })}${l.current ? ` (${t.t("catalog.current")})` : ""}`,
                }))}
              />
            ) : (
              <Alert tone="info" title={t.t("bom.noPriceList")} />
            )}
            {!usable && catalog.priceListId ? <Alert tone="info" title={t.t("designs.noCatalog")} /> : null}
            <BomEditor
              draft={d.bom}
              onChange={(b) => set("bom", b)}
              items={catalog.items}
              facts={facts}
              priced={priced}
              checks={checks}
              costVisible={catalog.costVisible}
              problems={priced.problems}
              errors={errors}
              defaults={{
                kwp: priced.system.kwp || null,
                roofAreaM2,
                storageKwh: priced.system.batteryKwh || null,
              }}
            />
          </>
        ) : (
          <>
            {catalog && !usable ? <p className="sp-muted">{t.t("designs.noCatalog")}</p> : null}
            <div className="sp-form__row">
              <TextField
                label={t.t("designs.capexPv")}
                value={d.capexPv}
                onChange={(e) => set("capexPv", e.target.value)}
                error={errors["capexExVat.pv"]}
                inputMode="decimal"
                dir="ltr"
              />
              {hasBattery ? (
                <TextField
                  label={t.t("designs.capexStorage")}
                  value={d.capexStorage}
                  onChange={(e) => set("capexStorage", e.target.value)}
                  error={errors["capexExVat.storage"]}
                  inputMode="decimal"
                  dir="ltr"
                />
              ) : null}
            </div>
            <TextField
              label={t.t("designs.capexOther")}
              optionalLabel={t.t("common.optional")}
              value={d.capexOther}
              onChange={(e) => set("capexOther", e.target.value)}
              error={errors["capexExVat.other"]}
              inputMode="decimal"
              dir="ltr"
            />
          </>
        )}
      </fieldset>

      <Checkbox
        label={t.t("designs.loan")}
        checked={d.loan}
        onChange={(e) => set("loan", e.target.checked)}
      />
      {d.loan ? (
        <div className="sp-form__row">
          <TextField
            label={t.t("designs.loanFraction")}
            value={d.loanFraction}
            onChange={(e) => set("loanFraction", e.target.value)}
            error={errors["loan.fraction"]}
            inputMode="decimal"
            dir="ltr"
          />
          <TextField
            label={t.t("designs.loanRate")}
            value={d.loanRate}
            onChange={(e) => set("loanRate", e.target.value)}
            error={errors["loan.rate"]}
            inputMode="decimal"
            dir="ltr"
          />
          <TextField
            label={t.t("designs.loanYears")}
            value={d.loanYears}
            onChange={(e) => set("loanYears", e.target.value)}
            error={errors["loan.years"]}
            inputMode="numeric"
            dir="ltr"
          />
        </div>
      ) : null}
      {failure ? <Alert title={failure} /> : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="primary" busy={busy}>
          {busy ? t.t("designs.evaluating") : t.t("designs.evaluate")}
        </Button>
        <Button variant="quiet" onClick={onCancel}>
          {t.t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
