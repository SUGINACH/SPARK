import { createTranslator, type Translator } from "@spark/i18n";
import type { ProposalData, Section, ShowIf, SignatureMark, Template } from "./model";

/**
 * Renders a proposal to one self-contained HTML document laid out for A4 (Q-01, Q-04). The output is a pure
 * function of the template, the frozen proposal data and the signature mark, so the same version always gives
 * the same document and the same fingerprint. Every value is HTML-escaped.
 */

const he: Translator = createTranslator("he");

const LABELS = {
  documentTitle: "הצעת מחיר",
  number: "מספר הצעה",
  version: "גרסה",
  date: "תאריך",
  validUntil: "בתוקף עד",
  customer: "לקוח",
  project: "פרויקט",
  site: "אתר",
  kwp: "הספק המערכת הסולארית",
  battery: "קיבולת אגירה",
  metering: "אופן ההתחשבנות",
  annualPv: "ייצור שנתי צפוי, שנה ראשונה",
  selfConsumption: "שימוש עצמי בייצור",
  holyBackup: "גיבוי לשבת וחג",
  equipment: "רכיבים עיקריים",
  component: "רכיב",
  quantity: "כמות",
  warranty: "אחריות יצרן",
  yes: "כן",
  item: "פריט",
  amount: 'סכום (₪, לפני מע"מ)',
  subtotal: 'סה"כ לפני הנחה',
  discount: "הנחה",
  net: 'סה"כ לפני מע"מ',
  vat: 'מע"מ',
  total: 'סה"כ לתשלום',
  npv: "ערך נוכחי נקי",
  npvNote: "בשיעור היוון",
  irr: "תשואה פנימית",
  payback: "החזר ההשקעה",
  years: "שנים",
  none: "אין החזר בתקופה",
  year1: "תועלת בשנה הראשונה",
  totalProfit: "רווח מצטבר",
  investment: "השקעה",
  withVat: 'כולל מע"מ',
  withoutVat: 'לפני מע"מ',
  chart: "מצב מצטבר לפי שנה",
  year: "שנה",
  cashFlow: "תזרים בשנה",
  cumulative: "מצטבר",
  estimate:
    "החישוב מבוסס על פרופיל צריכה טיפוסי לסוג הנכס ולא על נתוני מונה, ולכן הוא הערכה. התוצאה בפועל עשויה להיות שונה.",
  notAPromise: "הנתונים הכלכליים הם הערכה לפי ההנחות שלהלן, ואינם התחייבות לתשואה.",
  engine: "מנוע חישוב",
  regulation: "ערכת רגולציה",
  name: "שם",
  signature: "חתימה",
  signedBy: "ההצעה אושרה ונחתמה על ידי",
  signedAt: "בתאריך",
  fingerprint: "טביעת המסמך",
  businessId: "ח.פ./ע.מ.",
} as const;

const METERING: Record<ProposalData["system"]["metering"], string> = {
  fullSale: "מכירת כל הייצור",
  selfConsumptionSurplus: "צריכה עצמית ומכירת עודפים",
  zeroExport: "ללא הזרמה לרשת",
};

export function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const isoDate = (d: string) => `${d.slice(0, 10)}T12:00:00Z`;

/** Merge fields a template may use. A closed list: unknown fields render empty and are reported. */
export const MERGE_FIELDS: Record<string, (d: ProposalData) => string> = {
  "company.name": (d) => d.company.name,
  "customer.name": (d) => d.customer.name,
  "customer.address": (d) => d.customer.address ?? "",
  "project.title": (d) => d.project.title,
  "site.name": (d) => d.site?.name ?? "",
  "site.address": (d) => d.site?.address ?? "",
  "proposal.number": (d) => d.proposal.number,
  "proposal.version": (d) => String(d.proposal.version),
  "proposal.date": (d) => he.date(isoDate(d.proposal.date)),
  "proposal.validUntil": (d) => he.date(isoDate(d.proposal.validUntil)),
  "system.kwp": (d) => he.number(d.system.kwp, 1),
  "system.batteryKwh": (d) => he.number(d.system.batteryKwh, 0),
  "system.annualPvKwh": (d) => he.kwh(d.system.annualPvKwh),
  "pricing.netExVat": (d) => he.ils(d.pricing.netExVat),
  "pricing.totalInclVat": (d) => he.ils(d.pricing.totalInclVat),
  "economics.horizonYears": (d) => String(d.economics.horizonYears),
  "economics.paybackYears": (d) =>
    d.economics.paybackYears === null ? LABELS.none : he.number(d.economics.paybackYears, 1),
  "economics.irr": (d) => (d.economics.irr === null ? "—" : he.percent(d.economics.irr)),
  "economics.npv": (d) => he.ils(d.economics.npvIls),
};

/** Fields whose values must stay on one line (numbers, dates, amounts: "2026-0001" must not break at the hyphen). */
const NO_WRAP = new Set([
  "proposal.number",
  "proposal.version",
  "proposal.date",
  "proposal.validUntil",
  "system.kwp",
  "system.batteryKwh",
  "system.annualPvKwh",
  "pricing.netExVat",
  "pricing.totalInclVat",
  "economics.horizonYears",
  "economics.paybackYears",
  "economics.irr",
  "economics.npv",
]);

const FIELD = /\{\{\s*([a-zA-Z0-9.]+)\s*\}\}/g;

/**
 * Template text → HTML: the literal text is escaped, and each field value is escaped and isolated in its own
 * <bdi>, so a value never reorders the sentence around it (and numbers do not break across lines).
 */
export function mergeFieldsHtml(text: string, data: ProposalData): { html: string; unknown: string[] } {
  const unknown: string[] = [];
  let html = "";
  let last = 0;
  for (const m of text.matchAll(FIELD)) {
    html += escapeHtml(text.slice(last, m.index));
    const name = m[1]!;
    const f = MERGE_FIELDS[name];
    if (f) html += `<bdi class="mf${NO_WRAP.has(name) ? " nb" : ""}">${escapeHtml(f(data))}</bdi>`;
    else unknown.push(name);
    last = m.index + m[0].length;
  }
  html += escapeHtml(text.slice(last));
  return { html, unknown };
}

/** Replaces {{field}} with its value as plain text; returns the text and the unknown field names. */
export function mergeFields(text: string, data: ProposalData): { text: string; unknown: string[] } {
  const unknown: string[] = [];
  const out = text.replace(/\{\{\s*([a-zA-Z0-9.]+)\s*\}\}/g, (_, name: string) => {
    const f = MERGE_FIELDS[name];
    if (!f) {
      unknown.push(name);
      return "";
    }
    return f(data);
  });
  return { text: out, unknown };
}

function shown(cond: ShowIf | undefined, d: ProposalData): boolean {
  switch (cond) {
    case undefined:
      return true;
    case "hasBattery":
      return d.system.batteryKwh > 0;
    case "hasDiscount":
      return d.pricing.discountPct > 0;
    case "holyBackup":
      return d.system.holyBackup;
    case "estimate":
      return d.estimate;
    case "notEstimate":
      return !d.estimate;
  }
}

/** Template text with blank-line paragraphs → <p> elements (single newlines become <br>), fields merged. */
function paragraphs(text: string, merge: (t: string) => string): string {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${merge(p).replaceAll("\n", "<br>")}</p>`)
    .join("");
}

const row = (label: string, value: string) =>
  `<tr><th scope="row">${escapeHtml(label)}</th><td class="num">${escapeHtml(value)}</td></tr>`;

/** The company's name with its logo, when it has one (data URLs only: documents never load anything). */
function companyMark(d: ProposalData): string {
  const logo =
    d.company.logoDataUrl && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(d.company.logoDataUrl)
      ? `<img class="logo" src="${d.company.logoDataUrl}" alt="${escapeHtml(d.company.name)}">`
      : "";
  return `<div class="brand">${logo}<p class="company">${escapeHtml(d.company.name)}</p></div>`;
}

/** Legal name, business id and contact details, on one line. */
function contactLine(d: ProposalData): string {
  const c = d.company;
  const parts = [
    c.legalName && c.legalName !== c.name ? c.legalName : null,
    c.businessId ? `${LABELS.businessId} ${c.businessId}` : null,
    c.address,
    c.phone,
    c.email,
    c.website,
  ].filter((x): x is string => !!x && x.trim() !== "");
  return parts.length
    ? `<p class="contact">${parts.map((p) => `<bdi>${escapeHtml(p)}</bdi>`).join(" | ")}</p>`
    : "";
}

function metaList(d: ProposalData): string {
  const items: [string, string][] = [
    [LABELS.customer, d.customer.name],
    [LABELS.project, d.project.title],
    ...(d.site
      ? ([[LABELS.site, d.site.address ? `${d.site.name}, ${d.site.address}` : d.site.name]] as [
          string,
          string,
        ][])
      : []),
    [LABELS.number, `${d.proposal.number}, ${LABELS.version} ${d.proposal.version}`],
    [LABELS.date, he.date(isoDate(d.proposal.date))],
    [LABELS.validUntil, he.date(isoDate(d.proposal.validUntil))],
  ];
  return `<dl class="meta">${items.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join("")}</dl>`;
}

function cumulativeChart(years: ProposalData["economics"]["years"]): string {
  const w = 600;
  const h = 190;
  const pad = { top: 16, bottom: 22, side: 6 };
  const values = years.map((y) => y.cumulativeIls);
  const hi = Math.max(0, ...values);
  const lo = Math.min(0, ...values);
  const span = hi - lo || 1;
  const y = (v: number) => pad.top + (h - pad.top - pad.bottom) * ((hi - v) / span);
  const slot = (w - pad.side * 2) / Math.max(1, years.length);
  const bw = Math.max(2, slot * 0.62);
  // right to left: year 0 at the right edge
  const cx = (i: number) => w - pad.side - slot * (i + 0.5);
  const bars = years
    .map((yr, i) => {
      const top = Math.min(y(0), y(yr.cumulativeIls));
      const height = Math.max(0.5, Math.abs(y(0) - y(yr.cumulativeIls)));
      const fill = yr.cumulativeIls < 0 ? "#b42318" : "#18705d";
      const label =
        yr.year % 5 === 0 || i === years.length - 1
          ? `<text x="${cx(i).toFixed(1)}" y="${h - 6}" text-anchor="middle" font-size="10" fill="#5b6b7c">${yr.year}</text>`
          : "";
      return `<rect x="${(cx(i) - bw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${height.toFixed(1)}" fill="${fill}" rx="1"/>${label}`;
    })
    .join("");
  const zero = `<line x1="${pad.side}" x2="${w - pad.side}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" stroke="#8a97a6" stroke-width="0.75"/>`;
  return `<figure class="chart"><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeHtml(LABELS.chart)}" style="direction: rtl">${zero}${bars}</svg><figcaption class="small">${escapeHtml(LABELS.chart)}</figcaption></figure>`;
}

function figures(items: [string, string, string?][]): string {
  return `<div class="figures">${items
    .map(
      ([label, value, note]) =>
        `<div class="figure"><div class="v">${escapeHtml(value)}</div><div class="l">${escapeHtml(label)}${note ? `<br>${escapeHtml(note)}` : ""}</div></div>`,
    )
    .join("")}</div>`;
}

function renderSection(
  s: Section,
  d: ProposalData,
  signature: SignatureMark | null,
  unknown: string[],
): string {
  /** Template text → safe HTML with the field values merged. */
  const merge = (text: string) => {
    const r = mergeFieldsHtml(text, d);
    unknown.push(...r.unknown);
    return r.html;
  };
  switch (s.kind) {
    case "cover":
      return `<section class="cover"><div>${companyMark(d)}<h1>${merge(s.title)}</h1>${metaList(d)}</div><div>${contactLine(d)}<p class="small">${escapeHtml(LABELS.documentTitle)} ${escapeHtml(d.proposal.number)}</p></div></section>`;
    case "header":
      return `<header class="head">${companyMark(d)}${contactLine(d)}<h1>${merge(s.title)}</h1>${metaList(d)}</header>`;
    case "text":
      return `<section>${s.heading ? `<h2>${merge(s.heading)}</h2>` : ""}${paragraphs(s.body, merge)}</section>`;
    case "system": {
      const rows = [
        row(LABELS.kwp, `${he.number(d.system.kwp, 1)} קוו"ט`),
        ...(d.system.batteryKwh > 0
          ? [row(LABELS.battery, `${he.number(d.system.batteryKwh, 0)} קוט"ש`)]
          : []),
        row(LABELS.metering, METERING[d.system.metering]),
        row(LABELS.annualPv, he.kwh(d.system.annualPvKwh)),
        ...(d.system.selfConsumptionShare !== null
          ? [row(LABELS.selfConsumption, he.percent(d.system.selfConsumptionShare))]
          : []),
        ...(d.system.holyBackup ? [row(LABELS.holyBackup, LABELS.yes)] : []),
      ];
      const equipment = d.system.equipment ?? [];
      const parts = equipment.length
        ? `<h3>${escapeHtml(LABELS.equipment)}</h3><table><thead><tr><th scope="col">${escapeHtml(LABELS.component)}</th><th scope="col" class="num">${escapeHtml(LABELS.quantity)}</th><th scope="col" class="num">${escapeHtml(LABELS.warranty)}</th></tr></thead><tbody>${equipment
            .map(
              (e) =>
                `<tr><td><bdi>${escapeHtml(e.description)}</bdi></td><td class="num">${escapeHtml(he.number(e.quantity, 0))}</td><td class="num">${e.warrantyYears === null ? "" : escapeHtml(`${he.number(e.warrantyYears, 0)} ${LABELS.years}`)}</td></tr>`,
            )
            .join("")}</tbody></table>`
        : "";
      return `<section><h2>${merge(s.heading)}</h2><table><tbody>${rows.join("")}</tbody></table>${parts}</section>`;
    }
    case "pricing": {
      const p = d.pricing;
      const lines = p.lines
        .map(
          (l) =>
            `<tr><td>${escapeHtml(l.description)}</td><td class="num">${escapeHtml(he.ils(l.amountExVat))}</td></tr>`,
        )
        .join("");
      const discount =
        p.discountPct > 0
          ? `<tr><td>${escapeHtml(LABELS.subtotal)}</td><td class="num">${escapeHtml(he.ils(p.subtotalExVat))}</td></tr><tr><td>${escapeHtml(`${LABELS.discount} (${he.percent(p.discountPct, 1)})`)}</td><td class="num">${escapeHtml(he.ils(-p.discountExVat))}</td></tr>`
          : "";
      return `<section><h2>${merge(s.heading)}</h2><table><thead><tr><th scope="col">${escapeHtml(LABELS.item)}</th><th scope="col" class="num">${escapeHtml(LABELS.amount)}</th></tr></thead><tbody>${lines}${discount}<tr class="sub"><td>${escapeHtml(LABELS.net)}</td><td class="num">${escapeHtml(he.ils(p.netExVat))}</td></tr><tr><td>${escapeHtml(`${LABELS.vat} (${he.percent(p.vatRate, 0)})`)}</td><td class="num">${escapeHtml(he.ils(p.vatIls))}</td></tr><tr class="total"><td>${escapeHtml(LABELS.total)}</td><td class="num">${escapeHtml(he.ils(p.totalInclVat))}</td></tr></tbody></table></section>`;
    }
    case "economics": {
      const e = d.economics;
      const head = figures([
        [LABELS.npv, he.ils(e.npvIls), `${LABELS.npvNote} ${he.percent(e.discountRate, 1)}`],
        [LABELS.irr, e.irr === null ? "—" : he.percent(e.irr, 1)],
        [
          LABELS.payback,
          e.paybackYears === null ? LABELS.none : `${he.number(e.paybackYears, 1)} ${LABELS.years}`,
        ],
        [
          LABELS.investment,
          he.ils(e.investmentIls),
          d.customer.vatReclaim ? LABELS.withoutVat : LABELS.withVat,
        ],
        [LABELS.year1, he.ils(e.year1BenefitIls)],
        [LABELS.totalProfit, he.ils(e.totalProfitIls), `${e.horizonYears} ${LABELS.years}`],
      ]);
      if (s.detail === "summary") return `<section><h2>${merge(s.heading)}</h2>${head}</section>`;
      const picked = e.years.filter((y, i) => y.year <= 1 || y.year % 5 === 0 || i === e.years.length - 1);
      const table = `<table><thead><tr><th scope="col">${escapeHtml(LABELS.year)}</th><th scope="col" class="num">${escapeHtml(LABELS.cashFlow)}</th><th scope="col" class="num">${escapeHtml(LABELS.cumulative)}</th></tr></thead><tbody>${picked
        .map(
          (y) =>
            `<tr><td>${y.year}</td><td class="num">${escapeHtml(he.ils(y.cashFlowIls))}</td><td class="num">${escapeHtml(he.ils(y.cumulativeIls))}</td></tr>`,
        )
        .join("")}</tbody></table>`;
      return `<section><h2>${merge(s.heading)}</h2>${head}${cumulativeChart(e.years)}${table}</section>`;
    }
    case "assumptions": {
      const est = d.estimate ? `<p class="estimate">${escapeHtml(LABELS.estimate)}</p>` : "";
      const list = d.assumptions.length
        ? `<ul>${d.assumptions.map((a) => `<li>${escapeHtml(a)}</li>`).join("")}</ul>`
        : "";
      return `<section><h2>${merge(s.heading)}</h2>${est}<p>${escapeHtml(LABELS.notAPromise)}</p>${list}<p class="small">${escapeHtml(`${LABELS.engine} ${d.versions.engine}, ${LABELS.regulation} ${d.versions.regulation}`)}</p></section>`;
    }
    case "signature": {
      const body = s.body ? paragraphs(s.body, merge) : "";
      const mark = signature
        ? `<div class="signed"><p>${escapeHtml(`${LABELS.signedBy} ${signature.name}, ${LABELS.signedAt} ${he.dateTime(signature.at)}.`)}</p><p class="small">${escapeHtml(LABELS.fingerprint)}: <span dir="ltr">${escapeHtml(signature.documentSha256.slice(0, 16))}</span></p></div>`
        : `<div class="sign"><div>${escapeHtml(LABELS.name)}</div><div>${escapeHtml(LABELS.date)}</div><div>${escapeHtml(LABELS.signature)}</div></div>`;
      return `<section class="keep"><h2>${merge(s.heading)}</h2>${body}${mark}</section>`;
    }
    case "pageBreak":
      return `<div class="page-break"></div>`;
    case "image": {
      const caption = s.caption ? `<figcaption>${merge(s.caption)}</figcaption>` : "";
      if (s.source === "library") {
        const img = s.imageId ? d.images?.[s.imageId] : undefined;
        if (!img || !isImageDataUrl(img.dataUrl)) return "";
        return `<figure class="picture picture--${s.size}"><img src="${img.dataUrl}" alt="${escapeHtml(img.alt)}">${caption}</figure>`;
      }
      const pictures = (d.system.equipment ?? []).filter(
        (e) => e.imageDataUrl && isImageDataUrl(e.imageDataUrl),
      );
      if (!pictures.length) return "";
      return `<section class="keep"><div class="pictures pictures--${s.size}">${pictures
        .map(
          (e) =>
            `<figure class="picture"><img src="${e.imageDataUrl}" alt="${escapeHtml(e.description)}"><figcaption>${escapeHtml(e.description)}</figcaption></figure>`,
        )
        .join("")}</div>${caption}</section>`;
    }
  }
}

/** Only pictures of the kinds a library keeps, embedded in the document (it loads nothing from elsewhere). */
function isImageDataUrl(v: string): boolean {
  return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v);
}

function css(accent: string, fontFaceCss: string): string {
  return `${fontFaceCss}
@page { size: A4; margin: 16mm 15mm 18mm; }
:root { --accent: ${accent}; --ink: #14243a; --muted: #5b6b7c; --line: #d9e0e8; }
* { box-sizing: border-box; }
html { font-family: "IBM Plex Sans Hebrew", "Noto Sans Hebrew", Arial, sans-serif; color: var(--ink); font-size: 10.5pt; line-height: 1.55; background: #fff; }
body { margin: 0; }
.doc { max-width: 180mm; margin: 0 auto; padding: 10mm 6mm; }
@media print { .doc { max-width: none; padding: 0; } }
h1 { font-size: 22pt; line-height: 1.2; margin: 0 0 6mm; color: var(--accent); }
h2 { font-size: 13pt; margin: 9mm 0 3mm; padding-block-end: 1.5mm; border-block-end: 1.5pt solid var(--accent); color: var(--accent); break-after: avoid; }
p { margin: 0 0 2.5mm; }
ul { margin: 0 0 3mm; padding-inline-start: 5mm; }
table { inline-size: 100%; border-collapse: collapse; break-inside: avoid; margin-block-end: 3mm; }
th, td { text-align: start; padding: 1.8mm 2mm; border-block-end: 0.5pt solid var(--line); vertical-align: top; font-weight: 400; }
thead th { color: var(--muted); font-size: 9pt; font-weight: 600; }
tbody th { color: var(--muted); }
.num { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; }
tr.sub td { font-weight: 600; }
tr.total td { font-weight: 700; font-size: 11.5pt; border-block-start: 1pt solid var(--ink); border-block-end: none; }
.brand { display: flex; align-items: center; gap: 4mm; margin-block-end: 10mm; }
.brand .company { margin: 0; }
.logo { max-block-size: 18mm; max-inline-size: 60mm; object-fit: contain; }
.company { font-size: 13pt; font-weight: 600; margin-block-end: 10mm; }
.contact { color: var(--muted); font-size: 8.5pt; margin-block-end: 2mm; }
.cover { display: flex; flex-direction: column; justify-content: space-between; gap: 10mm; break-after: page; padding-block: 6mm 8mm; border-block-end: 0.75pt solid var(--line); margin-block-end: 4mm; }
.cover h1 { font-size: 30pt; margin-block-end: 12mm; }
@media print { .cover { min-block-size: 235mm; padding-block: 30mm 0; border: none; margin: 0; } }
.nb { white-space: nowrap; }
.head { margin-block-end: 6mm; }
.head .brand { margin-block-end: 2mm; }
.meta { display: grid; grid-template-columns: max-content 1fr; gap: 1.5mm 8mm; margin: 0; }
.meta dt { color: var(--muted); }
.meta dd { margin: 0; }
.figures { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; margin-block: 2mm 4mm; break-inside: avoid; }
.figure { border: 0.5pt solid var(--line); border-radius: 2mm; padding: 2.5mm 3mm; }
.figure .v { font-size: 14pt; font-weight: 700; font-variant-numeric: tabular-nums; }
.figure .l { color: var(--muted); font-size: 8.5pt; }
.estimate { border: 1pt dashed #b58105; background: #fbf1d9; color: #5c3d00; padding: 2.5mm 3mm; border-radius: 2mm; break-inside: avoid; }
.chart { break-inside: avoid; margin: 2mm 0 3mm; }
.chart svg { inline-size: 100%; block-size: auto; display: block; }
.keep { break-inside: avoid; }
.sign { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8mm; margin-block-start: 14mm; }
.sign div { border-block-start: 0.75pt solid var(--ink); padding-block-start: 1.5mm; color: var(--muted); font-size: 9pt; }
.signed { border: 1pt solid #18705d; border-radius: 2mm; padding: 3mm 4mm; margin-block-start: 4mm; }
.page-break { break-before: page; }
.picture { margin: 0 0 4mm; break-inside: avoid; text-align: center; }
.picture img { max-inline-size: 100%; max-block-size: 110mm; object-fit: contain; }
.picture--half { max-inline-size: 50%; margin-inline: auto; }
.picture figcaption, .pictures + figcaption { color: var(--muted); font-size: 9pt; margin-block-start: 1.5mm; }
.pictures { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4mm; align-items: end; }
.pictures--half { grid-template-columns: repeat(4, 1fr); }
.pictures .picture img { max-block-size: 45mm; }
.small { font-size: 8.5pt; color: var(--muted); }`;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const accentOf = (t: Template, d: ProposalData) =>
  d.company.accent && HEX.test(d.company.accent) ? d.company.accent : t.accent;

export interface RenderOptions {
  signature?: SignatureMark | null;
  /** @font-face rules (e.g. with embedded font data) so the PDF does not depend on installed fonts. */
  fontFaceCss?: string;
}

export function renderProposal(
  template: Template,
  data: ProposalData,
  options: RenderOptions = {},
): { html: string; unknownFields: string[] } {
  const unknown: string[] = [];
  const body = template.sections
    .filter((s) => shown(s.showIf, data))
    .map((s) => renderSection(s, data, options.signature ?? null, unknown))
    .join("\n");
  const title = `${LABELS.documentTitle} ${data.proposal.number}`;
  const html = `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${css(accentOf(template, data), options.fontFaceCss ?? "")}</style>
</head>
<body><main class="doc">
${body}
</main></body>
</html>`;
  return { html, unknownFields: [...new Set(unknown)] };
}
