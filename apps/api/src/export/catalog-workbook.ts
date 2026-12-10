import { CatalogCategory, panelFootprintM2, type PanelSpecs } from "@spark/domain";
import type { MessageKey, Translator } from "@spark/i18n";
import type { Cell, Column, SheetSpec, StyleName } from "./xlsx";

interface Item {
  category: string;
  manufacturer: string;
  model: string;
  sku: string | null;
  unit: string;
  capexGroup: string;
  active: boolean;
  specs: Record<string, unknown>;
  rules: Record<string, unknown>;
  price: { saleIls: number; costIls: number | null; supplier: string | null } | null;
}

interface List {
  name: string;
  validFrom: string;
  current: boolean;
  items: number;
}

type Spec = {
  key: string;
  label: MessageKey;
  style?: StyleName;
  kind?: "percent" | "list" | "type" | "bool";
};

const SPECS: Partial<Record<string, Spec[]>> = {
  panel: [
    { key: "powerW", label: "spec.powerW", style: "int" },
    { key: "lengthMm", label: "spec.lengthMm", style: "int" },
    { key: "widthMm", label: "spec.widthMm", style: "int" },
    { key: "footprintM2", label: "spec.footprintM2", style: "dec2" },
    { key: "efficiency", label: "spec.efficiency", style: "pct" },
    { key: "degradationFirstYear", label: "spec.degradationFirstYear", style: "pct" },
    { key: "degradationAnnual", label: "spec.degradationAnnual", style: "pct" },
    { key: "warrantyYears", label: "spec.warrantyYears", style: "int" },
  ],
  inverter: [
    { key: "type", label: "spec.type", kind: "type" },
    { key: "acKw", label: "spec.acKw", style: "dec1" },
    { key: "dcMinV", label: "spec.dcMinV", style: "int" },
    { key: "dcMaxV", label: "spec.dcMaxV", style: "int" },
    { key: "mpptCount", label: "spec.mpptCount", style: "int" },
    { key: "maxDcAcRatio", label: "spec.maxDcAcRatio", style: "dec2" },
    { key: "phases", label: "spec.phases", style: "int" },
    { key: "batteryGroups", label: "spec.batteryGroups", kind: "list" },
    { key: "warrantyYears", label: "spec.warrantyYears", style: "int" },
  ],
  battery: [
    { key: "nominalKwh", label: "spec.nominalKwh", style: "dec1" },
    { key: "depthOfDischarge", label: "spec.depthOfDischarge", style: "pct" },
    { key: "roundTripEfficiency", label: "spec.roundTripEfficiency", style: "pct" },
    { key: "cRate", label: "spec.cRate", style: "dec2" },
    { key: "voltageV", label: "spec.voltageV", style: "int" },
    { key: "warrantyYears", label: "spec.warrantyYears", style: "int" },
    { key: "warrantyCycles", label: "spec.warrantyCycles", style: "int" },
    { key: "warrantyCapacityShare", label: "spec.warrantyCapacityShare", style: "pct" },
    { key: "degradationAnnual", label: "spec.degradationAnnual", style: "pct" },
  ],
};
const GENERAL: Spec[] = [{ key: "description", label: "spec.description" }];
const RULES: Partial<Record<string, Spec[]>> = {
  inverter: [{ key: "maxParallel", label: "rule.maxParallel", style: "int" }],
  battery: [
    { key: "compatGroup", label: "rule.compatGroup" },
    { key: "maxParallel", label: "rule.maxParallel", style: "int" },
    { key: "maxPerInverter", label: "rule.maxPerInverter", style: "int" },
    { key: "bmsIncluded", label: "rule.bmsIncluded", kind: "bool" },
  ],
};

/** The catalog workbook (CAT-07): a sheet per category with its specs and the prices of one version. */
export function catalogWorkbook(
  t: Translator,
  d: { items: Item[]; list: (List & { id?: string }) | null; lists: List[]; costVisible: boolean },
): SheetSpec[] {
  const value = (s: Spec, v: unknown): Cell => {
    if (v === undefined || v === null || v === "") return null;
    if (s.kind === "list") return (v as string[]).join(", ");
    if (s.kind === "type") return t.t(`spec.type.${String(v)}` as MessageKey);
    if (s.kind === "bool") return v ? t.t("common.yes") : t.t("common.no");
    return typeof v === "number" ? v : String(v);
  };
  const listNote = d.list
    ? t.t("catalog.priceListOption", { name: d.list.name, date: t.date(`${d.list.validFrom}T12:00:00Z`) })
    : t.t("catalog.noPriceList");
  const sheets: SheetSpec[] = [];
  for (const category of CatalogCategory.options) {
    const items = d.items.filter((i) => i.category === category);
    if (items.length === 0) continue;
    const specs = SPECS[category] ?? GENERAL;
    const rules = RULES[category] ?? [];
    const columns: Column[] = [
      { header: t.t("catalog.manufacturer"), width: 18 },
      { header: t.t("catalog.model"), width: 22 },
      { header: t.t("catalog.sku"), width: 14 },
      { header: t.t("catalog.unit"), width: 10 },
      { header: t.t("catalog.group"), width: 14 },
      { header: t.t("catalog.active"), width: 8 },
      ...specs.map((s) => ({
        header: t.t(s.label),
        width: s.key === "description" ? 40 : 14,
        ...(s.style ? { style: s.style } : {}),
      })),
      ...rules.map((s) => ({ header: t.t(s.label), width: 14, ...(s.style ? { style: s.style } : {}) })),
      { header: t.t("catalog.sale"), width: 16, style: "ils2" },
      ...(d.costVisible
        ? [
            { header: t.t("catalog.cost"), width: 16, style: "ils2" as const },
            { header: t.t("catalog.margin"), width: 10, style: "pct" as const },
            { header: t.t("catalog.supplier"), width: 16 },
          ]
        : []),
    ];
    const rows: Cell[][] = items.map((i) => {
      const specValues =
        category === "panel"
          ? { ...i.specs, footprintM2: panelFootprintM2(i.specs as unknown as PanelSpecs) }
          : i.specs;
      const p = i.price;
      return [
        i.manufacturer,
        i.model,
        i.sku,
        t.t(`catalog.unit.${i.unit}` as MessageKey),
        t.t(`catalog.group.${i.capexGroup}` as MessageKey),
        i.active ? t.t("common.yes") : t.t("common.no"),
        ...specs.map((s) => value(s, specValues[s.key])),
        ...rules.map((s) => value(s, i.rules[s.key])),
        p ? p.saleIls : null,
        ...(d.costVisible
          ? [
              p?.costIls ?? null,
              p && p.costIls !== null && p.saleIls > 0 ? (p.saleIls - p.costIls) / p.saleIls : null,
              p?.supplier ?? null,
            ]
          : []),
      ];
    });
    sheets.push({
      name: t.t(`catalog.category.${category}` as MessageKey),
      title: t.t(`catalog.category.${category}` as MessageKey),
      notes: [listNote, ...(d.costVisible ? [] : [t.t("catalog.costHidden")])],
      columns,
      rows,
    });
  }
  sheets.push({
    name: t.t("export.priceLists"),
    title: t.t("export.priceLists"),
    columns: [
      { header: t.t("catalog.priceListName"), width: 26 },
      { header: t.t("catalog.validFrom"), width: 14, style: "date" },
      { header: t.t("catalog.current"), width: 12 },
      { header: t.t("catalog.item"), width: 10, style: "int" },
    ],
    rows: d.lists.map((l): Cell[] => [
      l.name,
      { wall: Date.parse(`${l.validFrom}T00:00:00Z`) },
      l.current ? t.t("common.yes") : null,
      l.items,
    ]),
  });
  return sheets;
}
