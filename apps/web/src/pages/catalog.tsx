import type { CatalogItemDto, PriceListDto } from "@spark/api-client";
import {
  CatalogCategory,
  CatalogItemInput,
  CatalogUnit,
  CapexGroup,
  DEFAULT_CAPEX_GROUP,
  PriceInput,
  PriceListInput,
  type CatalogCategory as Category,
} from "@spark/domain";
import { isolate, type MessageKey } from "@spark/i18n";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  Loading,
  PageHeader,
  SelectField,
  TableScroll,
  TextAreaField,
  TextField,
  useToast,
} from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { safeFileName, saveBlob } from "../components/document-frame";
import { errorMessage, useApp } from "../lib/context";
import { ImageLibrary, ItemPicture, ItemPictureField } from "./catalog-images";
import { CatalogImport } from "./catalog-import";

type Kind = "number" | "int" | "percent" | "text" | "list" | "select" | "textarea";
interface FieldDef {
  key: string;
  label: MessageKey;
  kind: Kind;
  required?: boolean;
  hint?: MessageKey;
  options?: { value: string; label: MessageKey | string }[];
}

/** The spec fields of each category (CAT-02); percentages are typed as % and kept as shares. */
const SPEC_FIELDS: Partial<Record<Category, FieldDef[]>> = {
  panel: [
    { key: "powerW", label: "spec.powerW", kind: "number", required: true },
    { key: "lengthMm", label: "spec.lengthMm", kind: "number", required: true },
    { key: "widthMm", label: "spec.widthMm", kind: "number", required: true },
    { key: "spacingM2", label: "spec.spacingM2", kind: "number", hint: "spec.spacingHint" },
    { key: "efficiency", label: "spec.efficiency", kind: "percent" },
    { key: "degradationFirstYear", label: "spec.degradationFirstYear", kind: "percent" },
    { key: "degradationAnnual", label: "spec.degradationAnnual", kind: "percent" },
    { key: "warrantyYears", label: "spec.warrantyYears", kind: "int" },
  ],
  inverter: [
    {
      key: "type",
      label: "spec.type",
      kind: "select",
      required: true,
      options: [
        { value: "grid", label: "spec.type.grid" },
        { value: "hybrid", label: "spec.type.hybrid" },
        { value: "offgrid", label: "spec.type.offgrid" },
      ],
    },
    { key: "acKw", label: "spec.acKw", kind: "number", required: true },
    { key: "mpptCount", label: "spec.mpptCount", kind: "int", required: true },
    {
      key: "phases",
      label: "spec.phases",
      kind: "select",
      required: true,
      options: [
        { value: "3", label: "3" },
        { value: "1", label: "1" },
      ],
    },
    { key: "dcMinV", label: "spec.dcMinV", kind: "number" },
    { key: "dcMaxV", label: "spec.dcMaxV", kind: "number" },
    { key: "maxDcAcRatio", label: "spec.maxDcAcRatio", kind: "number" },
    { key: "batteryGroups", label: "spec.batteryGroups", kind: "list", hint: "spec.batteryGroupsHint" },
    { key: "warrantyYears", label: "spec.warrantyYears", kind: "int" },
  ],
  battery: [
    { key: "nominalKwh", label: "spec.nominalKwh", kind: "number", required: true },
    { key: "depthOfDischarge", label: "spec.depthOfDischarge", kind: "percent", required: true },
    { key: "cRate", label: "spec.cRate", kind: "number", required: true },
    { key: "roundTripEfficiency", label: "spec.roundTripEfficiency", kind: "percent" },
    { key: "voltageV", label: "spec.voltageV", kind: "number" },
    { key: "warrantyYears", label: "spec.warrantyYears", kind: "int" },
    { key: "warrantyCycles", label: "spec.warrantyCycles", kind: "int" },
    { key: "warrantyCapacityShare", label: "spec.warrantyCapacityShare", kind: "percent" },
    { key: "degradationAnnual", label: "spec.degradationAnnual", kind: "percent" },
  ],
};
const GENERAL_FIELDS: FieldDef[] = [{ key: "description", label: "spec.description", kind: "textarea" }];
const RULE_FIELDS: Partial<Record<Category, FieldDef[]>> = {
  inverter: [{ key: "maxParallel", label: "rule.maxParallel", kind: "int" }],
  battery: [
    { key: "compatGroup", label: "rule.compatGroup", kind: "text", hint: "rule.compatGroupHint" },
    { key: "maxParallel", label: "rule.maxParallel", kind: "int" },
    { key: "maxPerInverter", label: "rule.maxPerInverter", kind: "int" },
  ],
};
const specFields = (c: Category) => SPEC_FIELDS[c] ?? GENERAL_FIELDS;

/** A number typed with either decimal mark; empty means "not given". */
const parseNumber = (s: string): number | undefined => {
  const v = s.trim().replace(/,/g, ".");
  return v === "" ? undefined : Number(v);
};

/** The form's text values for a field, from what is stored. */
function toText(f: FieldDef, v: unknown): string {
  if (v === undefined || v === null) return "";
  if (f.kind === "percent") return String(Math.round((v as number) * 10_000) / 100);
  if (f.kind === "list") return (v as string[]).join(", ");
  return String(v);
}

function fromText(f: FieldDef, s: string): unknown {
  switch (f.kind) {
    case "number":
    case "int": {
      const n = parseNumber(s);
      return n === undefined ? undefined : n;
    }
    case "percent": {
      const n = parseNumber(s);
      return n === undefined ? undefined : n / 100;
    }
    case "list":
      return s
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
    case "select":
      return f.key === "phases" ? Number(s) : s || undefined;
    default:
      return s.trim() || undefined;
  }
}

/** One line on what the item is, for the table. */
function specSummary(t: ReturnType<typeof useApp>["t"], i: CatalogItemDto): string {
  const s = i.specs;
  switch (i.category) {
    case "panel":
      return `${t.number(s.powerW as number)} וואט, ${t.number(i.footprintM2 ?? 0, 2)} מ"ר על הגג`;
    case "inverter":
      return `${t.t(`spec.type.${s.type as string}` as MessageKey)}, ${t.number(s.acKw as number, 1)} קוו"ט AC, ${t.number(s.mpptCount as number)} MPPT`;
    case "battery":
      return `${t.kwh(s.nominalKwh as number)}, עומק פריקה ${t.percent(s.depthOfDischarge as number)}`;
    default:
      return ((s.description as string | undefined) ?? "").slice(0, 80);
  }
}

export function CatalogPage() {
  const { api, t } = useApp();
  const toast = useToast();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const canWrite = !!me.data?.permissions.includes("catalog:write");
  const [category, setCategory] = useState<Category | "">("");
  const [q, setQ] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [priceListId, setPriceListId] = useState<string | undefined>(undefined);
  const [editing, setEditing] = useState<CatalogItemDto | "new" | null>(null);
  const [pricing, setPricing] = useState<CatalogItemDto | null>(null);
  const [newList, setNewList] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pictures, setPictures] = useState(false);
  const lists = useQuery({ queryKey: ["price-lists"], queryFn: api.catalog.priceLists });
  const items = useQuery({
    queryKey: ["catalog", category, q, showInactive, priceListId],
    queryFn: () =>
      api.catalog.items({
        ...(category ? { category } : {}),
        ...(q.trim() ? { q: q.trim() } : {}),
        active: showInactive ? "all" : "true",
        ...(priceListId ? { priceListId } : {}),
      }),
  });
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["catalog"] });
    await qc.invalidateQueries({ queryKey: ["price-lists"] });
  };
  const duplicate = useMutation({
    mutationFn: (id: string) => api.catalog.duplicate(id),
    onSuccess: async () => {
      await refresh();
      toast.show(t.t("catalog.duplicated"));
    },
  });
  const xlsx = useMutation({
    mutationFn: async () =>
      saveBlob(await api.catalog.exportXlsx(priceListId), safeFileName(t.t("catalog.title"), "xlsx")),
  });

  const page = items.data;
  const list = page?.priceList ?? null;
  const name = (i: CatalogItemDto) => `${i.manufacturer} ${i.model}`;
  const listLabel = (l: PriceListDto) =>
    `${t.t("catalog.priceListOption", { name: l.name, date: t.date(`${l.validFrom}T12:00:00Z`) })}${
      l.current ? ` (${t.t("catalog.current")})` : ""
    }`;

  return (
    <>
      <PageHeader
        title={t.t("catalog.title")}
        lead={t.t("catalog.lead")}
        action={
          <div className="sp-cluster">
            {canWrite ? (
              <Button variant="primary" onClick={() => setEditing("new")}>
                {t.t("catalog.newItem")}
              </Button>
            ) : null}
            <Button variant="secondary" busy={xlsx.isPending} onClick={() => xlsx.mutate()}>
              {t.t("export.xlsx")}
            </Button>
            {canWrite ? (
              <Button variant="secondary" onClick={() => setImporting(true)}>
                {t.t("catalog.import")}
              </Button>
            ) : null}
            <Button variant="secondary" onClick={() => setPictures(true)}>
              {t.t("images.title")}
            </Button>
          </div>
        }
      />

      <div className="catalog-bar">
        {(lists.data?.items.length ?? 0) > 0 ? (
          <SelectField
            label={t.t("catalog.priceList")}
            value={priceListId ?? list?.id ?? ""}
            onChange={(e) => setPriceListId(e.target.value || undefined)}
            options={(lists.data?.items ?? []).map((l) => ({ value: l.id, label: listLabel(l) }))}
          />
        ) : (
          <p className="sp-muted">{t.t("catalog.noPriceList")}</p>
        )}
        {canWrite ? (
          <Button variant="secondary" onClick={() => setNewList(true)}>
            {t.t("catalog.newPriceList")}
          </Button>
        ) : null}
      </div>

      <div className="catalog-filters">
        <SelectField
          label={t.t("catalog.category")}
          value={category}
          onChange={(e) => setCategory(e.target.value as Category | "")}
          options={[
            { value: "", label: t.t("catalog.all") },
            ...CatalogCategory.options.map((c) => ({ value: c, label: t.t(`catalog.category.${c}`) })),
          ]}
        />
        <TextField
          label={t.t("catalog.search")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          type="search"
        />
        <Checkbox
          label={t.t("catalog.showInactive")}
          checked={showInactive}
          onChange={(e) => setShowInactive(e.target.checked)}
        />
      </div>

      {items.isLoading ? <Loading label={t.t("common.loading")} /> : null}
      {items.error ? <Alert title={errorMessage(t, items.error)} /> : null}
      {duplicate.error ? <Alert title={errorMessage(t, duplicate.error)} /> : null}
      {xlsx.error ? <Alert title={errorMessage(t, xlsx.error)} /> : null}
      {page && page.items.length === 0 ? <EmptyState title={t.t("catalog.empty")} /> : null}
      {page && page.items.length > 0 ? (
        <TableScroll label={t.t("common.table", { name: t.t("catalog.title") })}>
          <table className="sp-table">
            <thead>
              <tr>
                <th scope="col">{t.t("catalog.item")}</th>
                <th scope="col">{t.t("catalog.category")}</th>
                <th scope="col">{t.t("catalog.spec")}</th>
                <th scope="col">{t.t("catalog.unit")}</th>
                <th scope="col" className="sp-num">
                  {t.t("catalog.sale")}
                </th>
                {page.costVisible ? (
                  <>
                    <th scope="col" className="sp-num">
                      {t.t("catalog.cost")}
                    </th>
                    <th scope="col" className="sp-num">
                      {t.t("catalog.margin")}
                    </th>
                  </>
                ) : null}
                {canWrite ? <th scope="col">{t.t("team.actions")}</th> : null}
              </tr>
            </thead>
            <tbody>
              {page.items.map((i) => (
                <tr key={i.id}>
                  <th scope="row">
                    {i.imageId ? <ItemPicture imageId={i.imageId} /> : null}
                    {/* a Latin model keeps its own order inside a Hebrew line */}
                    {i.manufacturer} <bdi>{i.model}</bdi>{" "}
                    {i.active ? null : <Badge tone="warn">{t.t("catalog.inactive")}</Badge>}
                    {i.sku ? (
                      <div className="sp-muted">
                        <bdi dir="ltr">{i.sku}</bdi>
                      </div>
                    ) : null}
                  </th>
                  <td>{t.t(`catalog.category.${i.category}`)}</td>
                  <td>{specSummary(t, i)}</td>
                  <td>{t.t(`catalog.unit.${i.unit}`)}</td>
                  <td className="sp-num">{i.price ? t.ils(i.price.saleIls) : t.t("catalog.noPrice")}</td>
                  {page.costVisible ? (
                    <>
                      <td className="sp-num">
                        {i.price?.costIls !== undefined && i.price?.costIls !== null
                          ? t.ils(i.price.costIls)
                          : "—"}
                      </td>
                      <td className="sp-num">
                        {i.price?.marginShare !== undefined && i.price?.marginShare !== null
                          ? t.percent(i.price.marginShare)
                          : "—"}
                      </td>
                    </>
                  ) : null}
                  {canWrite ? (
                    <td>
                      <div className="sp-cluster">
                        <Button
                          variant="quiet"
                          onClick={() => setEditing(i)}
                          aria-label={`${t.t("catalog.edit")}: ${name(i)}`}
                        >
                          {t.t("catalog.edit")}
                        </Button>
                        <Button
                          variant="quiet"
                          busy={duplicate.isPending && duplicate.variables === i.id}
                          onClick={() => duplicate.mutate(i.id)}
                          aria-label={`${t.t("catalog.duplicate")}: ${name(i)}`}
                        >
                          {t.t("catalog.duplicate")}
                        </Button>
                        {list ? (
                          <Button
                            variant="quiet"
                            onClick={() => setPricing(i)}
                            aria-label={`${t.t("catalog.setPrice")}: ${name(i)}`}
                          >
                            {t.t("catalog.setPrice")}
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : null}
      {page && !page.costVisible ? <p className="sp-muted">{t.t("catalog.costHidden")}</p> : null}

      <Dialog
        open={editing !== null}
        title={
          editing === "new"
            ? t.t("catalog.newItem")
            : editing
              ? t.t("catalog.editItem", { name: name(editing) })
              : ""
        }
        onClose={() => setEditing(null)}
      >
        {editing !== null ? (
          <ItemForm
            item={editing === "new" ? null : editing}
            defaultCategory={category || "panel"}
            onDone={async () => {
              await refresh();
              setEditing(null);
              toast.show(t.t("catalog.saved"));
            }}
            onClose={() => setEditing(null)}
          />
        ) : null}
      </Dialog>
      <Dialog
        open={!!pricing && !!list}
        title={pricing ? t.t("catalog.priceFor", { name: name(pricing) }) : ""}
        onClose={() => setPricing(null)}
      >
        {pricing && list ? (
          <PriceForm
            item={pricing}
            list={list}
            costVisible={!!page?.costVisible}
            onDone={async (removed) => {
              await refresh();
              setPricing(null);
              toast.show(removed ? t.t("catalog.priceRemoved") : t.t("catalog.priceSaved"));
            }}
            onClose={() => setPricing(null)}
          />
        ) : null}
      </Dialog>
      <Dialog open={importing} title={t.t("catalog.importTitle")} onClose={() => setImporting(false)}>
        {importing ? (
          <CatalogImport
            lists={lists.data?.items ?? []}
            defaultListId={priceListId ?? list?.id ?? null}
            onCancel={() => setImporting(false)}
            onDone={async () => {
              setImporting(false);
              await refresh();
            }}
          />
        ) : null}
      </Dialog>
      <Dialog open={pictures} title={t.t("images.title")} onClose={() => setPictures(false)}>
        {pictures ? (
          <>
            <ImageLibrary canWrite={canWrite} />
            <div className="sp-form__actions">
              <Button variant="quiet" onClick={() => setPictures(false)}>
                {t.t("common.close")}
              </Button>
            </div>
          </>
        ) : null}
      </Dialog>
      <Dialog open={newList} title={t.t("catalog.newPriceList")} onClose={() => setNewList(false)}>
        {newList ? (
          <PriceListForm
            onDone={async (created) => {
              await refresh();
              setPriceListId(created.id);
              setNewList(false);
              toast.show(t.t("catalog.priceListCreated"));
            }}
            onClose={() => setNewList(false)}
          />
        ) : null}
      </Dialog>
    </>
  );
}

function FieldInput({
  f,
  value,
  error,
  onChange,
}: {
  f: FieldDef;
  value: string;
  error: string | undefined;
  onChange: (v: string) => void;
}) {
  const { t } = useApp();
  const label = t.t(f.label);
  const hint = f.hint ? t.t(f.hint) : undefined;
  const common = {
    label,
    error,
    ...(hint ? { hint } : {}),
    ...(f.required ? {} : { optionalLabel: t.t("common.optional") }),
  };
  if (f.kind === "select") {
    return (
      <SelectField
        {...common}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        options={(f.options ?? []).map((o) => ({
          value: o.value,
          label: o.label.includes(".") ? t.t(o.label as MessageKey) : o.label,
        }))}
      />
    );
  }
  if (f.kind === "textarea") {
    return <TextAreaField {...common} value={value} onChange={(e) => onChange(e.target.value)} rows={3} />;
  }
  return (
    <TextField
      {...common}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      inputMode={f.kind === "text" || f.kind === "list" ? undefined : "decimal"}
      dir={f.kind === "text" || f.kind === "list" ? undefined : "ltr"}
    />
  );
}

function ItemForm({
  item,
  defaultCategory,
  onDone,
  onClose,
}: {
  item: CatalogItemDto | null;
  defaultCategory: Category;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const { api, t } = useApp();
  const [category, setCategory] = useState<Category>(item?.category ?? defaultCategory);
  const [base, setBase] = useState({
    manufacturer: item?.manufacturer ?? "",
    model: item?.model ?? "",
    sku: item?.sku ?? "",
    unit: item?.unit ?? "unit",
    capexGroup: item?.capexGroup ?? "",
    active: item?.active ?? true,
  });
  const initial = (fields: FieldDef[], from: Record<string, unknown> | undefined) =>
    Object.fromEntries(
      fields.map((f) => [
        f.key,
        from ? toText(f, from[f.key]) : f.kind === "select" ? (f.options?.[0]?.value ?? "") : "",
      ]),
    );
  const [specs, setSpecs] = useState<Record<string, string>>(() =>
    initial(specFields(item?.category ?? defaultCategory), item?.specs),
  );
  const [rules, setRules] = useState<Record<string, string>>(() =>
    initial(RULE_FIELDS[item?.category ?? defaultCategory] ?? [], item?.rules),
  );
  const [bms, setBms] = useState<boolean>(item?.rules.bmsIncluded === true);
  const [imageId, setImageId] = useState<string | null>(item?.imageId ?? null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (input: CatalogItemInput) =>
      item ? api.catalog.update(item.id, input) : api.catalog.create(input),
    onSuccess: onDone,
  });

  function pick(c: Category) {
    setCategory(c);
    setSpecs(initial(specFields(c), undefined));
    setRules(initial(RULE_FIELDS[c] ?? [], undefined));
    setErrors({});
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const values = (fields: FieldDef[], text: Record<string, string>) =>
      Object.fromEntries(
        fields.flatMap((f) => {
          const v = fromText(f, text[f.key] ?? "");
          return v === undefined ? [] : [[f.key, v]];
        }),
      );
    const candidate = {
      category,
      manufacturer: base.manufacturer,
      model: base.model,
      sku: base.sku.trim() || null,
      unit: base.unit,
      capexGroup: base.capexGroup || null,
      active: base.active,
      specs: values(specFields(category), specs),
      rules: {
        ...values(RULE_FIELDS[category] ?? [], rules),
        ...(category === "battery" ? { bmsIncluded: bms } : {}),
      },
      imageId,
    };
    const parsed = CatalogItemInput.safeParse(candidate);
    if (!parsed.success) {
      const out: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".");
        out[key] ??= t.t("errors.invalid");
      }
      setErrors(out);
      return;
    }
    setErrors({});
    save.mutate(candidate as CatalogItemInput);
  }

  const err = (k: string) => errors[k];
  return (
    <form className="sp-form" onSubmit={submit} noValidate>
      {item ? null : (
        <SelectField
          label={t.t("catalog.category")}
          value={category}
          onChange={(e) => pick(e.target.value as Category)}
          options={CatalogCategory.options.map((c) => ({ value: c, label: t.t(`catalog.category.${c}`) }))}
        />
      )}
      <div className="settings-grid">
        <TextField
          label={t.t("catalog.manufacturer")}
          value={base.manufacturer}
          onChange={(e) => setBase({ ...base, manufacturer: e.target.value })}
          error={err("manufacturer")}
          required
        />
        <TextField
          label={t.t("catalog.model")}
          value={base.model}
          onChange={(e) => setBase({ ...base, model: e.target.value })}
          error={err("model")}
          required
        />
        <TextField
          label={t.t("catalog.sku")}
          value={base.sku}
          onChange={(e) => setBase({ ...base, sku: e.target.value })}
          optionalLabel={t.t("common.optional")}
          dir="ltr"
        />
        <SelectField
          label={t.t("catalog.unit")}
          value={base.unit}
          onChange={(e) => setBase({ ...base, unit: e.target.value as typeof base.unit })}
          options={CatalogUnit.options.map((u) => ({ value: u, label: t.t(`catalog.unit.${u}`) }))}
        />
        <SelectField
          label={t.t("catalog.group")}
          hint={t.t("catalog.group.hint")}
          value={base.capexGroup || DEFAULT_CAPEX_GROUP[category]}
          onChange={(e) => setBase({ ...base, capexGroup: e.target.value as typeof base.capexGroup })}
          options={CapexGroup.options.map((g) => ({ value: g, label: t.t(`catalog.group.${g}`) }))}
        />
      </div>
      <ItemPictureField imageId={imageId} onChange={setImageId} />
      <fieldset className="settings-group">
        <legend>{t.t("catalog.spec")}</legend>
        <div className="settings-grid">
          {specFields(category).map((f) => (
            <FieldInput
              key={f.key}
              f={f}
              value={specs[f.key] ?? ""}
              error={err(`specs.${f.key}`)}
              onChange={(v) => setSpecs({ ...specs, [f.key]: v })}
            />
          ))}
        </div>
      </fieldset>
      {RULE_FIELDS[category] ? (
        <fieldset className="settings-group">
          <legend>{t.t("catalog.rules")}</legend>
          <div className="settings-grid">
            {(RULE_FIELDS[category] ?? []).map((f) => (
              <FieldInput
                key={f.key}
                f={f}
                value={rules[f.key] ?? ""}
                error={err(`rules.${f.key}`)}
                onChange={(v) => setRules({ ...rules, [f.key]: v })}
              />
            ))}
          </div>
          {category === "battery" ? (
            <Checkbox
              label={t.t("rule.bmsIncluded")}
              checked={bms}
              onChange={(e) => setBms(e.target.checked)}
            />
          ) : null}
        </fieldset>
      ) : null}
      <Checkbox
        label={t.t("catalog.activeLabel")}
        checked={base.active}
        onChange={(e) => setBase({ ...base, active: e.target.checked })}
      />
      {Object.keys(errors).length > 0 ? <Alert title={t.t("errors.validation")} /> : null}
      {save.error ? <Alert title={errorMessage(t, save.error)} /> : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="primary" busy={save.isPending}>
          {t.t("common.save")}
        </Button>
        <Button variant="quiet" onClick={onClose}>
          {t.t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

function PriceForm({
  item,
  list,
  costVisible,
  onDone,
  onClose,
}: {
  item: CatalogItemDto;
  list: PriceListDto;
  costVisible: boolean;
  onDone: (removed: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const { api, t } = useApp();
  const [sale, setSale] = useState(item.price ? String(item.price.saleIls) : "");
  const [cost, setCost] = useState(
    item.price?.costIls !== undefined && item.price?.costIls !== null ? String(item.price.costIls) : "",
  );
  const [supplier, setSupplier] = useState(item.price?.supplier ?? "");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (input: PriceInput) => api.catalog.setPrice(list.id, item.id, input),
    onSuccess: () => onDone(false),
  });
  const remove = useMutation({
    mutationFn: () => api.catalog.removePrice(list.id, item.id),
    onSuccess: () => onDone(true),
  });
  const saleN = parseNumber(sale);
  const costN = parseNumber(cost);
  const margin = saleN && costN !== undefined && saleN > 0 ? (saleN - costN) / saleN : null;

  function submit(e: FormEvent) {
    e.preventDefault();
    const candidate = {
      saleIls: saleN,
      ...(costVisible ? { costIls: costN ?? null, supplier: supplier.trim() || null } : {}),
    };
    if (!PriceInput.safeParse(candidate).success) {
      setError(t.t("errors.invalid"));
      return;
    }
    setError(null);
    save.mutate(candidate as PriceInput);
  }

  return (
    <form className="sp-form" onSubmit={submit} noValidate>
      <p className="sp-muted">{t.t("catalog.priceIn", { name: list.name })}</p>
      <TextField
        label={t.t("catalog.sale")}
        value={sale}
        onChange={(e) => setSale(e.target.value)}
        inputMode="decimal"
        dir="ltr"
        error={error ?? undefined}
        required
      />
      {costVisible ? (
        <>
          <TextField
            label={t.t("catalog.cost")}
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            inputMode="decimal"
            dir="ltr"
            optionalLabel={t.t("common.optional")}
            hint={
              margin !== null
                ? `${t.t("catalog.margin")}: ${isolate(`${(margin * 100).toFixed(1)}%`)}`
                : undefined
            }
          />
          <TextField
            label={t.t("catalog.supplier")}
            value={supplier}
            onChange={(e) => setSupplier(e.target.value)}
            optionalLabel={t.t("common.optional")}
          />
        </>
      ) : null}
      {save.error ? <Alert title={errorMessage(t, save.error)} /> : null}
      {remove.error ? <Alert title={errorMessage(t, remove.error)} /> : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="primary" busy={save.isPending}>
          {t.t("common.save")}
        </Button>
        {item.price ? (
          <Button variant="quiet" busy={remove.isPending} onClick={() => remove.mutate()}>
            {t.t("catalog.removePrice")}
          </Button>
        ) : null}
        <Button variant="quiet" onClick={onClose}>
          {t.t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

function PriceListForm({
  onDone,
  onClose,
}: {
  onDone: (l: PriceListDto) => Promise<void>;
  onClose: () => void;
}) {
  const { api, t } = useApp();
  const [name, setName] = useState("");
  const [validFrom, setValidFrom] = useState("");
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: (input: PriceListInput) => api.catalog.createPriceList(input),
    onSuccess: onDone,
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = PriceListInput.safeParse({ name, validFrom });
    if (!parsed.success) {
      setError(t.t("errors.invalid"));
      return;
    }
    setError(null);
    create.mutate({ name, validFrom });
  }
  return (
    <form className="sp-form" onSubmit={submit} noValidate>
      <p className="sp-muted">{t.t("catalog.priceListHelp")}</p>
      <TextField
        label={t.t("catalog.priceListName")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={error && !name.trim() ? error : undefined}
        required
      />
      <TextField
        label={t.t("catalog.validFrom")}
        type="date"
        value={validFrom}
        onChange={(e) => setValidFrom(e.target.value)}
        error={error && !validFrom ? error : undefined}
        required
      />
      {create.error ? <Alert title={errorMessage(t, create.error)} /> : null}
      <div className="sp-form__actions">
        <Button type="submit" variant="primary" busy={create.isPending}>
          {t.t("catalog.newPriceList")}
        </Button>
        <Button variant="quiet" onClick={onClose}>
          {t.t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
