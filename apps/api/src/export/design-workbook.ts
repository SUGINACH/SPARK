import type { DesignInputParsed, DesignSummary } from "@spark/domain";
import type { Translator, MessageKey } from "@spark/i18n";
import type { StoredBom } from "../modules/designs/bom";
import type { StoredDesignResult } from "../modules/designs/evaluate";
import type { Cell, SheetSpec } from "./xlsx";

/** A family of regulation values in words ("retail.touPrices.LV" → its Hebrew name and part). */
export function familyLabel(t: Translator, family: string): string {
  const parts = family.split(".");
  for (let n = parts.length; n > 0; n--) {
    const key = `family.${parts.slice(0, n).join(".")}` as MessageKey;
    const label = t.t(key);
    if (label !== key) {
      if (n === parts.length) return label;
      const rest = parts.slice(n).join(".");
      const partKey = `familyPart.${rest}` as MessageKey;
      const part = t.t(partKey);
      return `${label} (${part === partKey ? rest : part})`;
    }
  }
  return family;
}

const dateOf = (t: Translator, iso: string) => t.date(`${iso}T12:00:00Z`);

/** What the server assumed for a design, in the same words as the design page. */
export function assumptionText(
  t: Translator,
  a: { code: string; params?: Record<string, string | number> },
): string {
  const p = a.params ?? {};
  return t.t(`assumption.${a.code}` as MessageKey, {
    ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, String(v)])),
    ...(typeof p.from === "string" ? { from: dateOf(t, p.from) } : {}),
    ...(typeof p.to === "string" ? { to: dateOf(t, p.to) } : {}),
    ...(p.propertyType ? { propertyType: t.t(`propertyType.${p.propertyType}` as MessageKey) } : {}),
  });
}

export interface DesignForExport {
  name: string;
  projectTitle: string;
  customerName: string;
  vatReclaim: boolean;
  createdAt: Date;
  engineVersion: string;
  regulationVersion: string;
  input: DesignInputParsed;
  summary: DesignSummary;
  result: StoredDesignResult;
  meterName: string | null;
  /** The bill of quantities; cost and margin columns only when the reader may see them. */
  bom: { stored: StoredBom; costVisible: boolean } | null;
}

/** A check in words; names are plain here (the workbook drops directional marks anyway). */
export function checkText(
  t: Translator,
  c: { code: string; params: Record<string, string | number> },
): string {
  return t.t(`check.${c.code}` as MessageKey, c.params);
}

/** The bill of quantities sheet (DES-02): every line, then the totals, the checks under the title. */
function bomSheet(t: Translator, name: string, b: StoredBom, costVisible: boolean): SheetSpec {
  const p = b.priced;
  const label = (k: MessageKey): Cell => ({ v: t.t(k), s: "label" });
  const lineRows = p.lines.map((l): Cell[] => [
    l.category ? t.t(`catalog.category.${l.category}` as MessageKey) : t.t("bom.customTag"),
    l.description,
    l.sku,
    t.t(`catalog.unit.${l.unit}` as MessageKey),
    l.count === null ? null : { v: l.count, s: "dec2" },
    { v: l.quantity, s: "dec2" },
    { v: l.unitPriceIls, s: "ils2" },
    l.discountPct > 0 ? { v: l.discountPct, s: "pct" } : null,
    { v: l.netIls, s: "ils2" },
    ...(costVisible
      ? [
          l.costIls === null ? null : ({ v: l.costIls, s: "ils2" } as Cell),
          l.costIls === null ? null : ({ v: l.netIls - l.costIls, s: "ils2" } as Cell),
        ]
      : []),
  ]);
  const total = (k: MessageKey, v: number | null, style: "ils2" | "pct" = "ils2"): Cell[] => [
    null,
    label(k),
    null,
    null,
    null,
    null,
    null,
    null,
    v === null ? null : { v, s: style },
  ];
  const totals: Cell[][] = [
    [],
    total("bom.listTotal", p.listIls),
    ...(p.linesNetIls < p.listIls ? [total("bom.lineDiscounts", -(p.listIls - p.linesNetIls))] : []),
    ...(p.discountPct > 0 ? [total("bom.discountAllAmount", -p.discountIls)] : []),
    total("bom.net", p.netIls),
    ...(["pv", "storage", "other"] as const)
      .filter((g) => p.byGroup[g] > 0)
      .map((g) => total(`bom.group.${g}`, p.byGroup[g])),
    ...(costVisible && p.costIls !== null ? [total("bom.cost", p.costIls)] : []),
    ...(costVisible && p.marginIls !== null ? [total("bom.margin", p.marginIls)] : []),
  ];
  const notes = [
    ...(b.priceList
      ? [t.t("bom.priceListUsed", { name: b.priceList.name, date: dateOf(t, b.priceList.validFrom) })]
      : []),
    ...(costVisible && p.marginIls === null && p.linesWithoutCost > 0
      ? [t.t("bom.marginMissing", { n: String(p.linesWithoutCost) })]
      : []),
    ...(b.checks.length > 0
      ? [`${t.t("bom.checks")}: ${b.checks.map((c) => checkText(t, c)).join(" ")}`]
      : [t.t("bom.checksOk")]),
    t.t("bom.checksNote"),
  ];
  return {
    name: t.t("export.bom"),
    title: `${name}: ${t.t("export.bom")}`,
    notes,
    columns: [
      { header: t.t("catalog.category"), width: 16 },
      { header: t.t("bom.col.item"), width: 36 },
      { header: t.t("catalog.sku"), width: 14 },
      { header: t.t("catalog.unit"), width: 12 },
      { header: t.t("bom.col.count"), width: 10 },
      { header: t.t("bom.col.billed"), width: 12 },
      { header: t.t("bom.col.unitPrice"), width: 14 },
      { header: t.t("bom.col.discount"), width: 10 },
      { header: t.t("bom.col.amount"), width: 16 },
      ...(costVisible
        ? [
            { header: t.t("bom.col.cost"), width: 16 },
            { header: t.t("bom.col.margin"), width: 16 },
          ]
        : []),
    ],
    rows: [...lineRows, ...totals],
    filter: false,
  };
}

/** The design workbook (F-07): summary with inputs and assumptions, the cash flow, the energy and the rules. */
export function designWorkbook(t: Translator, d: DesignForExport): SheetSpec[] {
  const s = d.summary;
  const r = d.result;
  const f = r.finance;
  const label = (k: MessageKey): Cell => ({ v: t.t(k), s: "label" });
  const none = t.t("designs.none");
  // a word, not a dash: a lone dash has no direction and would sit at the far side of a right-to-left cell
  const no = t.t("export.no");
  const vatNote = d.vatReclaim ? t.t("designs.withoutVat") : t.t("designs.withVat");
  const head = [
    t.t("export.projectLine", { project: d.projectTitle, customer: d.customerName }),
    t.t("export.calculated", {
      date: t.date(d.createdAt),
      engine: d.engineVersion,
      pack: d.regulationVersion,
    }),
    ...(s.estimate ? [t.t("designs.estimateNote")] : []),
  ];

  const input = d.input;
  const summaryRows: Cell[][] = [
    [
      label("designs.npv"),
      { v: s.npvIls, s: "ils" },
      t.t("designs.npvNote", { rate: t.percent(s.discountRate) }),
    ],
    [label("designs.irr"), s.irr === null ? none : { v: s.irr, s: "pct" }, null],
    [
      label("designs.payback"),
      s.paybackYears === null ? none : { v: s.paybackYears, s: "dec1" },
      s.paybackYears === null ? null : t.t("export.yearsUnit"),
    ],
    [label("designs.investment"), { v: s.investmentIls, s: "ils" }, vatNote],
    [label("designs.year1Benefit"), { v: s.year1BenefitIls, s: "ils" }, null],
    [label("designs.annualPv"), { v: s.annualPvKwh, s: "int" }, null],
    [
      label("designs.selfConsumption"),
      s.selfConsumptionShare === null ? no : { v: s.selfConsumptionShare, s: "pct" },
      null,
    ],
    [label("designs.lcoe"), s.lcoeIlsPerKwh === null ? no : { v: s.lcoeIlsPerKwh, s: "ils2" }, null],
    [
      label("designs.totalProfit"),
      { v: s.totalProfitIls, s: "ils" },
      t.t("designs.years", { n: String(s.horizonYears) }),
    ],
    [],
    [{ v: t.t("export.inputs"), s: "title" }],
    [label("designs.kwp"), { v: input.system.kwp, s: "dec1" }, null],
    [
      label("designs.batteryKwh"),
      input.system.batteryKwh > 0 ? { v: input.system.batteryKwh, s: "int" } : no,
      null,
    ],
    [label("designs.metering"), t.t(`metering.${input.metering}` as MessageKey), null],
    [label("designs.fitTrack"), t.t(`designs.fitTrack.${input.fitTrack ?? "staircase"}` as MessageKey), null],
    [label("designs.holyBackup"), input.holyBackup ? t.t("common.yes") : t.t("common.no"), null],
    [label("designs.urbanPremium"), input.urbanPremium ? t.t("common.yes") : t.t("common.no"), null],
    ...("propertyType" in input.load
      ? [
          [
            label("designs.propertyType"),
            t.t(`propertyType.${input.load.propertyType}` as MessageKey),
            null,
          ] as Cell[],
        ]
      : []),
    input.load.kind === "annual"
      ? [label("designs.annualKwh"), { v: input.load.annualKwh, s: "int" }, null]
      : [label("designs.loadSource"), d.meterName ?? t.t("profiles.title"), null],
    [label("designs.capexPv"), { v: input.capexExVat.pv, s: "ils" }, null],
    ...(input.system.batteryKwh > 0
      ? [[label("designs.capexStorage"), { v: input.capexExVat.storage, s: "ils" }, null] as Cell[]]
      : []),
    ...(input.capexExVat.other > 0
      ? [[label("designs.capexOther"), { v: input.capexExVat.other, s: "ils" }, null] as Cell[]]
      : []),
    ...(input.loan
      ? [
          [
            label("designs.loan"),
            { v: input.loan.fraction, s: "pct" },
            `${t.t("designs.loanRate")}: ${(input.loan.rate * 100).toFixed(2)}%, ${t.t("designs.years", { n: String(input.loan.years) })}`,
          ] as Cell[],
        ]
      : []),
    [],
    [{ v: t.t("export.assumptions"), s: "title" }],
    ...r.assumptions.map((a): Cell[] => [assumptionText(t, a)]),
    ...(r.warnings.length > 0
      ? [
          [],
          [{ v: t.t("export.warnings"), s: "title" }] as Cell[],
          ...r.warnings.map((w): Cell[] => {
            const key = `warning.${w.code}` as MessageKey;
            const text = t.t(key);
            return [text === key ? w.message : text];
          }),
        ]
      : []),
  ];

  const year0 = -(f.capex0 - f.loanAmount);
  const cash: Cell[][] = [
    [0, null, null, null, null, null, null, null, null, null, null, null, year0, year0],
    ...f.rows.map((row): Cell[] => [
      row.opYear,
      row.year,
      row.sales,
      row.premium,
      row.savings,
      row.generator,
      -row.opex,
      -row.replacement,
      row.depreciation,
      -row.interest,
      -row.principal,
      -row.tax,
      row.equityCf,
      row.cumulativeEquity,
    ]),
  ];
  const ils = { width: 14, style: "ils" as const };

  const energy: Cell[][] = r.energyByYear.map((e, i): Cell[] => [
    i + 1,
    r.firstYear + i,
    e.pvKwh,
    e.soldKwh,
    e.premiumKwh,
    e.billSavingsIls,
    e.avoidedGeneratorKwh,
    r.fitAgorotByYear[i] ?? null,
    r.premiumAgorotByYear[i] ?? null,
  ]);

  const seen = new Set<string>();
  const rules = r.provenance.filter((p) => {
    const k = `${p.family}|${p.validFrom}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  return [
    {
      name: t.t("export.summary"),
      title: d.name,
      notes: head,
      columns: [
        { header: t.t("export.metric"), width: 34 },
        { header: t.t("export.value"), width: 18 },
        { header: t.t("export.note"), width: 40 },
      ],
      rows: summaryRows,
      filter: false,
    },
    ...(d.bom ? [bomSheet(t, d.name, d.bom.stored, d.bom.costVisible)] : []),
    {
      name: t.t("export.cashflow"),
      title: `${d.name}: ${t.t("designs.cashflow")}`,
      notes: [t.t("export.cashflowNote")],
      columns: [
        { header: t.t("export.col.opYear"), width: 10, style: "int" },
        { header: t.t("export.col.year"), width: 8 },
        { header: t.t("designs.col.sales"), ...ils },
        { header: t.t("designs.col.premium"), ...ils },
        { header: t.t("designs.col.savings"), ...ils },
        { header: t.t("export.col.generator"), ...ils },
        { header: t.t("designs.col.opex"), ...ils },
        { header: t.t("designs.col.replacement"), ...ils },
        { header: t.t("export.col.depreciation"), ...ils },
        { header: t.t("export.col.interest"), ...ils },
        { header: t.t("export.col.principal"), ...ils },
        { header: t.t("designs.col.tax"), ...ils },
        { header: t.t("designs.col.cf"), ...ils },
        { header: t.t("designs.cumulative"), width: 16, style: "ils" },
      ],
      rows: cash,
    },
    {
      name: t.t("export.energy"),
      title: `${d.name}: ${t.t("export.energy")}`,
      notes: [t.t("export.energyNote")],
      columns: [
        { header: t.t("export.col.opYear"), width: 10, style: "int" },
        { header: t.t("export.col.year"), width: 8 },
        { header: t.t("export.col.pvKwh"), width: 14, style: "int" },
        { header: t.t("export.col.soldKwh"), width: 14, style: "int" },
        { header: t.t("export.col.premiumKwh"), width: 14, style: "int" },
        { header: t.t("export.col.savingsBase"), width: 18, style: "ils" },
        { header: t.t("export.col.holyKwh"), width: 16, style: "int" },
        { header: t.t("export.col.fit"), width: 14, style: "dec2" },
        { header: t.t("export.col.premiumRate"), width: 14, style: "dec2" },
      ],
      rows: energy,
      colorScale: [2],
    },
    {
      name: t.t("export.regulation"),
      title: t.t("export.regulation"),
      notes: [t.t("export.regulationNote")],
      columns: [
        { header: t.t("export.col.family"), width: 44 },
        { header: t.t("export.col.validFrom"), width: 12, style: "date" },
        { header: t.t("export.col.validTo"), width: 12, style: "date" },
        { header: t.t("export.col.confidence"), width: 14 },
        { header: t.t("export.note"), width: 40 },
      ],
      rows: rules.map((p): Cell[] => [
        familyLabel(t, p.family),
        { wall: Date.parse(`${p.validFrom}T00:00:00Z`) },
        p.validTo ? { wall: Date.parse(`${p.validTo}T00:00:00Z`) } : null,
        t.t(`confidence.${p.confidence}` as MessageKey),
        p.assumedForDate ? t.t("export.assumedFor", { date: dateOf(t, p.assumedForDate) }) : null,
      ]),
    },
  ];
}

/** A file name without characters that file systems refuse. */
export function fileName(name: string, ext: string): string {
  const clean = name
    // eslint-disable-next-line no-control-regex -- control characters are what is removed
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return `${clean || "export"}.${ext}`;
}
