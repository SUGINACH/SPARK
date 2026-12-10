import type { CatalogItemDto, DesignBomDto } from "@spark/api-client";
import {
  bomNeedsCount,
  bomQuantitySource,
  CapexGroup,
  CatalogUnit,
  type BomCheck,
  type BomItemFacts,
  type BomProblem,
  type CatalogCategory,
  type Combination,
  type PricedBom,
} from "@spark/domain";
import type { MessageKey } from "@spark/i18n";
import { Alert, Button, SelectField, TableScroll, TextField } from "@spark/ui";
import { useId, useState } from "react";
import { useApp } from "../lib/context";
import { SuggestCombinations, type CombinationDefaults } from "./combinations";

type T = ReturnType<typeof useApp>["t"];

/** A line of the bill of quantities as the form holds it (text, so a half-typed number stays as typed). */
export type BomDraftLine =
  | { key: string; kind: "item"; itemId: string; quantity: string; discount: string }
  | {
      key: string;
      kind: "custom";
      description: string;
      unit: CatalogUnit;
      capexGroup: CapexGroup;
      quantity: string;
      unitPrice: string;
      unitCost: string;
    };

export interface BomDraft {
  lines: BomDraftLine[];
  /** Percent off the whole. */
  discount: string;
}

/** What the pricing knows about each catalog item, from the catalog answer. */
export function itemFacts(items: readonly CatalogItemDto[]): Map<string, BomItemFacts> {
  return new Map(
    items.map((i) => [
      i.id,
      {
        id: i.id,
        category: i.category,
        manufacturer: i.manufacturer,
        model: i.model,
        sku: i.sku,
        unit: i.unit,
        capexGroup: i.capexGroup,
        active: i.active,
        specs: i.specs,
        rules: i.rules,
        price: i.price ? { saleIls: i.price.saleIls, costIls: i.price.costIls ?? null } : null,
      },
    ]),
  );
}

/** First strong isolate around a name inside a sentence, so a Latin model does not reorder the Hebrew. */
export const isolate = (s: string) => `⁨${s}⁩`;

export function checkText(t: T, c: BomCheck): string {
  const params = { ...c.params };
  if (typeof params.model === "string") params.model = isolate(params.model);
  if (typeof params.group === "string") params.group = isolate(params.group);
  return t.t(`check.${c.code}` as MessageKey, params);
}

/** The engineering checks and the note that they rest on the catalog's data. */
export function BomChecks({ checks }: { checks: readonly BomCheck[] }) {
  const { t } = useApp();
  return (
    <div className="bom-checks">
      {checks.length > 0 ? (
        <Alert tone="warn" title={t.t("bom.checks")}>
          <ul className="plain-list">
            {checks.map((c, i) => (
              <li key={`${c.code}-${i}`}>{checkText(t, c)}</li>
            ))}
          </ul>
        </Alert>
      ) : (
        <p>{t.t("bom.checksOk")}</p>
      )}
      <p className="sp-muted bom-note">{t.t("bom.checksNote")}</p>
    </div>
  );
}

/** The system the listed components make up: panels, roof area, inverters, DC/AC ratio, batteries. */
export function BomFacts({
  priced,
}: {
  priced: Pick<PricedBom, "system" | "panels" | "inverterAcKw" | "dcAcRatio">;
}) {
  const { t } = useApp();
  const rows: string[] = [];
  if (priced.system.kwpFromPanels) {
    rows.push(t.t("bom.facts.panels", { count: priced.panels.count, kwp: t.number(priced.system.kwp, 2) }));
    if (priced.panels.areaM2 !== null)
      rows.push(t.t("bom.facts.area", { m2: t.number(priced.panels.areaM2, 1) }));
  }
  if (priced.inverterAcKw > 0)
    rows.push(t.t("bom.facts.inverters", { kw: t.number(priced.inverterAcKw, 1) }));
  if (priced.dcAcRatio !== null) rows.push(t.t("bom.facts.ratio", { ratio: t.number(priced.dcAcRatio, 2) }));
  if (priced.system.kwhFromBatteries) {
    rows.push(t.t("bom.facts.batteries", { kwh: t.number(priced.system.batteryKwh, 1) }));
  }
  if (rows.length === 0) return null;
  return (
    <div className="bom-facts">
      <h4>{t.t("bom.facts")}</h4>
      <ul className="plain-list">
        {rows.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
    </div>
  );
}

type TotalsSource = Pick<
  PricedBom,
  "listIls" | "linesNetIls" | "discountIls" | "netIls" | "byGroup" | "costIls" | "marginIls" | "marginShare"
> & { linesWithoutCost: number | null };

/** List price, discounts, the price before VAT and its parts; cost and margin when the reader may see them. */
function Totals({
  p,
  costVisible,
  discountField,
}: {
  p: TotalsSource;
  costVisible: boolean;
  /** The form's field for the discount on the whole (read-only views show the amount only). */
  discountField?: React.ReactNode;
}) {
  const { t } = useApp();
  const rows: [string, string, boolean?][] = [[t.t("bom.listTotal"), t.ils(p.listIls)]];
  if (p.linesNetIls < p.listIls) rows.push([t.t("bom.lineDiscounts"), t.ils(-(p.listIls - p.linesNetIls))]);
  if (p.discountIls > 0) rows.push([t.t("bom.discountAllAmount"), t.ils(-p.discountIls)]);
  rows.push([t.t("bom.net"), t.ils(p.netIls), true]);
  for (const g of CapexGroup.options) {
    if (p.byGroup[g] > 0) rows.push([t.t(`bom.group.${g}` as MessageKey), t.ils(p.byGroup[g])]);
  }
  if (costVisible && p.costIls !== null) rows.push([t.t("bom.cost"), t.ils(p.costIls)]);
  if (costVisible && p.marginIls !== null) {
    rows.push([
      t.t("bom.margin"),
      `${t.ils(p.marginIls)} (${p.marginShare === null ? "" : t.percent(p.marginShare)})`,
    ]);
  }
  return (
    <div className="bom-totals">
      {discountField}
      <dl className="facts">
        {rows.map(([k, v, strong]) => (
          <div key={k} className={strong ? "bom-totals__net" : undefined}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {costVisible && p.marginIls === null && p.linesWithoutCost ? (
        <p className="sp-muted bom-note">{t.t("bom.marginMissing", { n: String(p.linesWithoutCost) })}</p>
      ) : null}
    </div>
  );
}

function quantityNote(t: T, source: string, quantity: number): string | null {
  switch (source) {
    case "panelKwp":
      return t.t("bom.billed.panelKwp", { n: t.number(quantity, 2) });
    case "batteryKwh":
      return t.t("bom.billed.batteryKwh", { n: t.number(quantity, 1) });
    case "systemKwp":
      return t.t("bom.follows.systemKwp", { n: t.number(quantity, 2) });
    case "systemKwh":
      return t.t("bom.follows.systemKwh", { n: t.number(quantity, 1) });
    default:
      return null;
  }
}

const label = (t: T, category: CatalogCategory | null) =>
  category ? t.t(`catalog.category.${category}`) : t.t("bom.customTag");

/** A saved design's bill of quantities, read only. */
export function BomView({ bom }: { bom: DesignBomDto }) {
  const { t } = useApp();
  const p = bom.priced;
  const cost = bom.costVisible;
  return (
    <>
      {bom.priceList ? (
        <p className="sp-muted">
          {t.t("bom.priceListUsed", {
            name: bom.priceList.name,
            date: t.date(`${bom.priceList.validFrom}T12:00:00Z`),
          })}
        </p>
      ) : null}
      <TableScroll label={t.t("common.table", { name: t.t("designs.bom") })}>
        <table className="sp-table bom-table">
          <thead>
            <tr>
              <th scope="col">{t.t("bom.col.item")}</th>
              <th scope="col" className="sp-num">
                {t.t("bom.col.quantity")}
              </th>
              <th scope="col" className="sp-num">
                {t.t("bom.col.unitPrice")}
              </th>
              <th scope="col" className="sp-num">
                {t.t("bom.col.discount")}
              </th>
              <th scope="col" className="sp-num">
                {t.t("bom.col.amount")}
              </th>
              {cost ? (
                <>
                  <th scope="col" className="sp-num">
                    {t.t("bom.col.cost")}
                  </th>
                  <th scope="col" className="sp-num">
                    {t.t("bom.col.margin")}
                  </th>
                </>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {p.lines.map((l, i) => {
              const note = quantityNote(t, l.quantitySource, l.quantity);
              return (
                <tr key={`${l.itemId ?? l.description}-${i}`}>
                  <th scope="row">
                    <bdi>{l.description}</bdi>
                    <span className="bom-table__category">{label(t, l.category)}</span>
                  </th>
                  <td className="sp-num">
                    {l.count !== null ? t.number(l.count, 2) : null}
                    {note ? <span className="bom-table__note">{note}</span> : null}
                  </td>
                  <td className="sp-num">{t.ils(l.unitPriceIls)}</td>
                  <td className="sp-num">{l.discountPct > 0 ? t.percent(l.discountPct, 1) : ""}</td>
                  <td className="sp-num">{t.ils(l.netIls)}</td>
                  {cost ? (
                    <>
                      <td className="sp-num">{(l.costIls ?? null) === null ? "" : t.ils(l.costIls!)}</td>
                      <td className="sp-num">
                        {(l.costIls ?? null) === null ? "" : t.ils(l.netIls - l.costIls!)}
                      </td>
                    </>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
      <div className="bom-summary">
        <Totals p={p} costVisible={cost} />
        <div>
          <BomFacts priced={p} />
          <BomChecks checks={bom.checks} />
        </div>
      </div>
    </>
  );
}

let keySeq = 0;
export const lineKey = () => `l${++keySeq}`;

/**
 * The bill of quantities in the design form: lines from the catalog or written for this design, their
 * quantities and discounts, the totals and the checks, all priced live with the same function as the server.
 */
export function BomEditor({
  draft,
  onChange,
  items,
  facts,
  priced,
  checks,
  costVisible,
  problems,
  errors,
  defaults,
}: {
  draft: BomDraft;
  onChange: (next: BomDraft) => void;
  /** Catalog items priced in the chosen price list (inactive ones included, to name old lines). */
  items: readonly CatalogItemDto[];
  facts: ReadonlyMap<string, BomItemFacts>;
  /** The live pricing; its lines follow the draft's lines minus the ones it could not price. */
  priced: PricedBom;
  checks: readonly BomCheck[];
  costVisible: boolean;
  problems: readonly BomProblem[];
  /** Field errors by path ("bom.lines.2.quantity", "bom.discountPct", "bom"). */
  errors: Record<string, string>;
  /** Starting targets for "suggest combinations". */
  defaults: CombinationDefaults;
}) {
  const { t } = useApp();
  const [announce, setAnnounce] = useState("");
  const setLine = (key: string, patch: Partial<BomDraftLine>) =>
    onChange({
      ...draft,
      lines: draft.lines.map((l) => (l.key === key ? ({ ...l, ...patch } as BomDraftLine) : l)),
    });
  const remove = (key: string) => onChange({ ...draft, lines: draft.lines.filter((l) => l.key !== key) });
  const add = (line: BomDraftLine) => onChange({ ...draft, lines: [...draft.lines, line] });
  /** A suggested combination replaces the panels, inverters and batteries; other lines stay. */
  const useCombination = (c: Combination) => {
    const main = new Set(["panel", "inverter", "battery"]);
    const keep = draft.lines.filter(
      (l) => l.kind === "custom" || !main.has(facts.get(l.itemId)?.category ?? ""),
    );
    const parts = [c.panel, c.inverter, c.storageInverter, c.battery].flatMap((p) =>
      p
        ? [
            {
              key: lineKey(),
              kind: "item" as const,
              itemId: p.itemId,
              quantity: String(p.count),
              discount: "",
            },
          ]
        : [],
    );
    onChange({ ...draft, lines: [...parts, ...keep] });
    setAnnounce(t.t("combo.used"));
  };

  // priced lines in draft order: problems remove a line from the pricing, so match them by index
  const failed = new Set(problems.filter((p) => p.code !== "ITEM_INACTIVE").map((p) => p.line));
  let next = 0;
  const pricedByIndex = draft.lines.map((_, i) => (failed.has(i) ? null : (priced.lines[next++] ?? null)));

  return (
    <div className="bom">
      {draft.lines.length === 0 ? (
        <p className="sp-muted">{t.t("bom.empty")}</p>
      ) : (
        <TableScroll label={t.t("common.table", { name: t.t("designs.bom") })}>
          <table className="sp-table bom-table">
            <thead>
              <tr>
                <th scope="col">{t.t("bom.col.item")}</th>
                <th scope="col">{t.t("bom.col.quantity")}</th>
                <th scope="col" className="sp-num">
                  {t.t("bom.col.unitPrice")}
                </th>
                <th scope="col">{t.t("bom.col.discount")}</th>
                <th scope="col" className="sp-num">
                  {t.t("bom.col.amount")}
                </th>
                {costVisible ? (
                  <>
                    <th scope="col" className="sp-num">
                      {t.t("bom.col.cost")}
                    </th>
                    <th scope="col" className="sp-num">
                      {t.t("bom.col.margin")}
                    </th>
                  </>
                ) : null}
                <th scope="col">
                  <span className="sp-visually-hidden">{t.t("bom.col.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {draft.lines.map((l, i) => {
                const item = l.kind === "item" ? facts.get(l.itemId) : undefined;
                const name =
                  l.kind === "custom"
                    ? l.description
                    : item
                      ? `${item.manufacturer} ${item.model}`
                      : t.t("bom.problem.ITEM_NOT_FOUND");
                const source = bomQuantitySource(
                  item?.category ?? null,
                  item?.unit ?? (l.kind === "custom" ? l.unit : "unit"),
                );
                const p = pricedByIndex[i];
                const lineProblems = problems.filter((x) => x.line === i);
                const qtyError = errors[`bom.lines.${i}.quantity`];
                const discountError = errors[`bom.lines.${i}.discountPct`];
                const note = p ? quantityNote(t, p.quantitySource, p.quantity) : null;
                return (
                  <tr key={l.key}>
                    <th scope="row">
                      <bdi>{name}</bdi>
                      <span className="bom-table__category">{label(t, item?.category ?? null)}</span>
                      {lineProblems.map((x) => (
                        <span key={x.code} className="sp-field__error">
                          {t.t(`bom.problem.${x.code}` as MessageKey)}
                        </span>
                      ))}
                    </th>
                    <td>
                      {bomNeedsCount(source) ? (
                        <input
                          className="sp-input bom-table__input"
                          aria-label={t.t("bom.quantityFor", { name: isolate(name) })}
                          aria-invalid={
                            qtyError || lineProblems.some((x) => x.code === "QUANTITY_REQUIRED")
                              ? true
                              : undefined
                          }
                          value={l.quantity}
                          onChange={(e) => setLine(l.key, { quantity: e.target.value })}
                          inputMode="decimal"
                          dir="ltr"
                        />
                      ) : null}
                      {note ? <span className="bom-table__note">{note}</span> : null}
                      {qtyError ? <span className="sp-field__error">{qtyError}</span> : null}
                    </td>
                    <td className="sp-num">{p ? t.ils(p.unitPriceIls) : ""}</td>
                    <td>
                      {l.kind === "item" ? (
                        <input
                          className="sp-input bom-table__input bom-table__input--narrow"
                          aria-label={t.t("bom.discountFor", { name: isolate(name) })}
                          aria-invalid={discountError ? true : undefined}
                          value={l.discount}
                          onChange={(e) => setLine(l.key, { discount: e.target.value })}
                          inputMode="decimal"
                          dir="ltr"
                        />
                      ) : null}
                      {discountError ? <span className="sp-field__error">{discountError}</span> : null}
                    </td>
                    <td className="sp-num">{p ? t.ils(p.netIls) : ""}</td>
                    {costVisible ? (
                      <>
                        <td className="sp-num">{p && p.costIls !== null ? t.ils(p.costIls) : ""}</td>
                        <td className="sp-num">
                          {p && p.costIls !== null ? t.ils(p.netIls - p.costIls) : ""}
                        </td>
                      </>
                    ) : null}
                    <td>
                      <Button
                        variant="quiet"
                        onClick={() => remove(l.key)}
                        aria-label={t.t("bom.removeFor", { name: isolate(name) })}
                      >
                        {t.t("bom.remove")}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      )}
      {errors.bom ? <p className="sp-field__error">{errors.bom}</p> : null}

      <p className="sp-visually-hidden" aria-live="polite">
        {announce}
      </p>
      <AddItem items={items} onAdd={add} />
      <AddCustom costVisible={costVisible} onAdd={add} />
      <SuggestCombinations facts={facts} defaults={defaults} onUse={useCombination} />

      {draft.lines.length > 0 ? (
        <div className="bom-summary">
          <Totals
            p={priced}
            costVisible={costVisible}
            discountField={
              <TextField
                label={t.t("bom.discountAll")}
                value={draft.discount}
                onChange={(e) => onChange({ ...draft, discount: e.target.value })}
                error={errors["bom.discountPct"]}
                inputMode="decimal"
                dir="ltr"
              />
            }
          />
          <div>
            <BomFacts priced={priced} />
            <BomChecks checks={checks} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Picks an active, priced catalog item by category and adds it with a quantity. */
function AddItem({ items, onAdd }: { items: readonly CatalogItemDto[]; onAdd: (l: BomDraftLine) => void }) {
  const { t } = useApp();
  const usable = items.filter((i) => i.active && i.price);
  const categories = [...new Set(usable.map((i) => i.category))];
  const [category, setCategory] = useState<string>("");
  const cat = categories.includes(category as CatalogCategory) ? category : (categories[0] ?? "");
  const inCategory = usable.filter((i) => i.category === cat);
  const [itemId, setItemId] = useState("");
  const chosen = inCategory.find((i) => i.id === itemId) ?? inCategory[0];
  const [quantity, setQuantity] = useState("1");
  const headingId = useId();
  if (usable.length === 0) return null;
  const needsCount = chosen ? bomNeedsCount(bomQuantitySource(chosen.category, chosen.unit)) : true;
  return (
    <div className="bom-add" role="group" aria-labelledby={headingId}>
      <h4 id={headingId}>{t.t("bom.add")}</h4>
      <div className="bom-add__row">
        <SelectField
          label={t.t("catalog.category")}
          value={cat}
          onChange={(e) => {
            setCategory(e.target.value);
            setItemId("");
          }}
          options={categories.map((c) => ({ value: c, label: t.t(`catalog.category.${c}`) }))}
        />
        <SelectField
          label={t.t("bom.addItem")}
          value={chosen?.id ?? ""}
          onChange={(e) => setItemId(e.target.value)}
          options={inCategory.map((i) => ({
            value: i.id,
            label: `${i.manufacturer} ${i.model}, ${t.ils(i.price!.saleIls)}${
              i.unit === "unit" ? "" : ` / ${t.t(`catalog.unit.${i.unit}`)}`
            }`,
          }))}
        />
        {needsCount ? (
          <TextField
            label={t.t("bom.addQuantity")}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            inputMode="decimal"
            dir="ltr"
          />
        ) : null}
        <Button
          variant="secondary"
          disabled={!chosen}
          onClick={() => {
            if (!chosen) return;
            onAdd({
              key: lineKey(),
              kind: "item",
              itemId: chosen.id,
              quantity: needsCount ? quantity : "",
              discount: "",
            });
            setQuantity("1");
          }}
        >
          {t.t("bom.addButton")}
        </Button>
      </div>
    </div>
  );
}

/** A line written for this design only: a description, its investment group, quantity and price. */
function AddCustom({ costVisible, onAdd }: { costVisible: boolean; onAdd: (l: BomDraftLine) => void }) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  const empty = {
    description: "",
    unit: "unit" as CatalogUnit,
    capexGroup: "other" as CapexGroup,
    quantity: "1",
    unitPrice: "",
    unitCost: "",
  };
  const [v, setV] = useState(empty);
  const [error, setError] = useState<Record<string, string>>({});
  if (!open) {
    return (
      <Button variant="quiet" onClick={() => setOpen(true)}>
        {t.t("bom.addCustom")}
      </Button>
    );
  }
  const followsSize = v.unit === "kwp" || v.unit === "kwh";
  const amount = (s: string) => {
    const n = Number(s.replace(/[,\s₪]/g, ""));
    return s.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : null;
  };
  return (
    <fieldset className="settings-group bom-custom">
      <legend>{t.t("bom.addCustom")}</legend>
      <div className="sp-form__row">
        <TextField
          label={t.t("bom.customDescription")}
          value={v.description}
          onChange={(e) => setV({ ...v, description: e.target.value })}
          error={error.description}
        />
        <SelectField
          label={t.t("catalog.group")}
          value={v.capexGroup}
          onChange={(e) => setV({ ...v, capexGroup: e.target.value as CapexGroup })}
          options={CapexGroup.options.map((g) => ({ value: g, label: t.t(`catalog.group.${g}`) }))}
        />
        <SelectField
          label={t.t("catalog.unit")}
          value={v.unit}
          onChange={(e) => setV({ ...v, unit: e.target.value as CatalogUnit })}
          options={CatalogUnit.options.map((u) => ({ value: u, label: t.t(`catalog.unit.${u}`) }))}
        />
        {followsSize ? null : (
          <TextField
            label={t.t("bom.addQuantity")}
            value={v.quantity}
            onChange={(e) => setV({ ...v, quantity: e.target.value })}
            error={error.quantity}
            inputMode="decimal"
            dir="ltr"
          />
        )}
        <TextField
          label={t.t("bom.customUnitPrice")}
          value={v.unitPrice}
          onChange={(e) => setV({ ...v, unitPrice: e.target.value })}
          error={error.unitPrice}
          inputMode="decimal"
          dir="ltr"
        />
        {costVisible ? (
          <TextField
            label={t.t("bom.customUnitCost")}
            optionalLabel={t.t("common.optional")}
            value={v.unitCost}
            onChange={(e) => setV({ ...v, unitCost: e.target.value })}
            error={error.unitCost}
            inputMode="decimal"
            dir="ltr"
          />
        ) : null}
      </div>
      <div className="sp-form__actions">
        <Button
          variant="secondary"
          onClick={() => {
            const next: Record<string, string> = {};
            if (!v.description.trim()) next.description = t.t("errors.required");
            if (!followsSize && !(amount(v.quantity) ?? 0)) next.quantity = t.t("errors.invalid");
            if (amount(v.unitPrice) === null) next.unitPrice = t.t("errors.required");
            if (v.unitCost.trim() !== "" && amount(v.unitCost) === null)
              next.unitCost = t.t("errors.invalid");
            setError(next);
            if (Object.keys(next).length > 0) return;
            onAdd({ key: lineKey(), kind: "custom", ...v, quantity: followsSize ? "" : v.quantity });
            setV(empty);
            setOpen(false);
          }}
        >
          {t.t("bom.customAdd")}
        </Button>
        <Button variant="quiet" onClick={() => setOpen(false)}>
          {t.t("common.cancel")}
        </Button>
      </div>
    </fieldset>
  );
}
