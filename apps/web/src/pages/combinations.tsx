import {
  suggestCombinations,
  type BomItemFacts,
  type Combination,
  type CombinationResult,
} from "@spark/domain";
import { Alert, Button, TableScroll, TextField } from "@spark/ui";
import { useState } from "react";
import { useApp } from "../lib/context";

const str = (v: number | null | undefined) => (v === null || v === undefined || v === 0 ? "" : String(v));
const num = (v: string): number | null => {
  const t = v.replace(/[,\s]/g, "");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : Number.NaN;
};

/** The design's sizes when the panel opens: the starting targets. */
export interface CombinationDefaults {
  kwp: number | null;
  roofAreaM2: number | null;
  storageKwh: number | null;
}

/**
 * "Suggest combinations" (DES-03): targets in, combinations of panels, inverters and batteries out, from the
 * catalog's priced items and its combination rules, cheapest first. Choosing one puts its parts into the bill
 * of quantities in place of the panels, inverters and batteries there.
 */
export function SuggestCombinations({
  facts,
  defaults,
  onUse,
}: {
  facts: ReadonlyMap<string, BomItemFacts>;
  defaults: CombinationDefaults;
  onUse: (c: Combination) => void;
}) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ kwp: "", roof: "", storage: "", inverterKw: "", ratio: "1.3" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<CombinationResult | null>(null);

  if (!open) {
    return (
      <Button
        variant="secondary"
        onClick={() => {
          setV({
            kwp: str(defaults.kwp),
            roof: str(defaults.roofAreaM2),
            storage: str(defaults.storageKwh),
            inverterKw: "",
            ratio: "1.3",
          });
          setResult(null);
          setErrors({});
          setOpen(true);
        }}
      >
        {t.t("combo.open")}
      </Button>
    );
  }

  function search() {
    const values = {
      kwp: num(v.kwp),
      roof: num(v.roof),
      storage: num(v.storage),
      inverterKw: num(v.inverterKw),
      ratio: num(v.ratio),
    };
    const next: Record<string, string> = {};
    for (const [k, x] of Object.entries(values)) {
      if (x !== null && !(x >= 0)) next[k] = t.t("errors.invalid");
    }
    if (values.ratio === null || !(values.ratio >= 1 && values.ratio <= 3))
      next.ratio = t.t("combo.ratioRange");
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setResult(
      suggestCombinations([...facts.values()], {
        kwp: values.kwp,
        roofAreaM2: values.roof,
        storageKwh: values.storage,
        inverterKw: values.inverterKw,
        defaultMaxDcAcRatio: values.ratio!,
      }),
    );
  }

  const name = (id: string) => {
    const it = facts.get(id);
    return it ? `${it.manufacturer} ${it.model}` : id;
  };
  const part = (p: { itemId: string; count: number } | null) =>
    p ? (
      <span className="combo-part">
        {t.number(p.count)} × <bdi>{name(p.itemId)}</bdi>
      </span>
    ) : null;

  return (
    <fieldset className="settings-group combo">
      <legend>{t.t("combo.title")}</legend>
      <p className="sp-muted">{t.t("combo.lead")}</p>
      <div className="sp-form__row">
        <TextField
          label={t.t("combo.kwp")}
          value={v.kwp}
          onChange={(e) => setV({ ...v, kwp: e.target.value })}
          error={errors.kwp}
          inputMode="decimal"
          dir="ltr"
        />
        <TextField
          label={t.t("combo.roof")}
          value={v.roof}
          onChange={(e) => setV({ ...v, roof: e.target.value })}
          error={errors.roof}
          inputMode="decimal"
          dir="ltr"
        />
        <TextField
          label={t.t("combo.storage")}
          value={v.storage}
          onChange={(e) => setV({ ...v, storage: e.target.value })}
          error={errors.storage}
          inputMode="decimal"
          dir="ltr"
        />
        <TextField
          label={t.t("combo.inverterKw")}
          optionalLabel={t.t("common.optional")}
          value={v.inverterKw}
          onChange={(e) => setV({ ...v, inverterKw: e.target.value })}
          error={errors.inverterKw}
          inputMode="decimal"
          dir="ltr"
        />
        <TextField
          label={t.t("combo.dcAc")}
          hint={t.t("combo.dcAcHint")}
          value={v.ratio}
          onChange={(e) => setV({ ...v, ratio: e.target.value })}
          error={errors.ratio}
          inputMode="decimal"
          dir="ltr"
        />
      </div>
      <p className="sp-muted bom-note">{t.t("combo.rule")}</p>
      <div className="sp-form__actions">
        <Button variant="primary" onClick={search}>
          {t.t("combo.search")}
        </Button>
        <Button variant="quiet" onClick={() => setOpen(false)}>
          {t.t("combo.close")}
        </Button>
      </div>
      <div aria-live="polite">
        {result && result.shortfall ? (
          <Alert tone="info" title={t.t(`combo.none.${result.shortfall}`)} />
        ) : null}
        {result && result.combinations.length > 0 ? (
          <p>{t.t("combo.found", { n: result.combinations.length })}</p>
        ) : null}
      </div>
      {result && result.combinations.length > 0 ? (
        <TableScroll label={t.t("common.table", { name: t.t("combo.title") })}>
          <table className="sp-table combo-table">
            <thead>
              <tr>
                <th scope="col">{t.t("combo.col.rank")}</th>
                <th scope="col">{t.t("combo.col.panels")}</th>
                <th scope="col">{t.t("combo.col.inverters")}</th>
                <th scope="col">{t.t("combo.col.batteries")}</th>
                <th scope="col" className="sp-num">
                  {t.t("combo.col.kwp")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("combo.col.kwh")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("combo.col.ratio")}
                </th>
                <th scope="col" className="sp-num">
                  {t.t("combo.col.price")}
                </th>
                <th scope="col">
                  <span className="sp-visually-hidden">{t.t("bom.col.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {result.combinations.map((c, i) => (
                <tr key={i}>
                  <th scope="row" className="sp-num">
                    {t.number(i + 1)}
                  </th>
                  <td>{part(c.panel)}</td>
                  <td>
                    {part(c.inverter)}
                    {part(c.storageInverter)}
                  </td>
                  <td>{part(c.battery)}</td>
                  <td className="sp-num">{c.kwp > 0 ? t.number(c.kwp, 2) : ""}</td>
                  <td className="sp-num">{c.batteryKwh > 0 ? t.number(c.batteryKwh, 1) : ""}</td>
                  <td className="sp-num">{c.dcAcRatio === null ? "" : t.number(c.dcAcRatio, 2)}</td>
                  <td className="sp-num">{t.ils(c.priceIls)}</td>
                  <td>
                    <Button
                      variant="secondary"
                      aria-label={t.t("combo.useFor", { n: i + 1 })}
                      onClick={() => {
                        onUse(c);
                        setOpen(false);
                      }}
                    >
                      {t.t("combo.use")}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : null}
    </fieldset>
  );
}
