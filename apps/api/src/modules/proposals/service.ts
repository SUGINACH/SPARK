import type { ProposalStatus } from "@spark/domain";
import { DesignInput, type DesignSummary, type ProposalInputParsed } from "@spark/domain";
import { createTranslator, type MessageKey } from "@spark/i18n";
import {
  defaultTemplate,
  renderProposal,
  type ProposalData,
  type SignatureMark,
  type Template,
} from "@spark/templates";
import { desc, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "../../db/database";
import { catalogItems, proposalEvents, proposals, proposalVersions, tenants } from "../../db/schema";
import { HttpError, notFound } from "../../http/errors";
import { sha256 } from "../../util/hash";
import { todayInIsrael } from "../../util/today";
import { componentsFromBom, type StoredBom } from "../designs/bom";
import { evaluateProjectDesign, type StoredDesignResult } from "../designs/evaluate";
import { designContext, loadDesign, loadProjectContext, loadContextFor } from "../designs/routes";
import { loadCompanySettings } from "../settings/routes";
import { imageDataUrls } from "../images/routes";
import { libraryImageIds, loadTemplate } from "../templates/routes";
import { regulationFor } from "../../util/regulation";

export { sha256 };

const he = createTranslator("he");
const agorot = (v: number) => Math.round(v * 100) / 100;

export type ProposalRow = typeof proposals.$inferSelect;
export type VersionRow = typeof proposalVersions.$inferSelect;
export type EventKind = (typeof proposalEvents.$inferInsert)["kind"];

/** What a version stores besides its document: the data it was rendered from. */
export interface VersionSnapshot {
  data: ProposalData;
  templateId: string;
  /** The template itself, frozen with the version (absent in versions made before company templates). */
  template?: Template;
  /** Economics at the proposal's price (the design's when there is no discount). */
  summary: DesignSummary;
  /**
   * The whole discount off the price list: the bill of quantities' discounts and the proposal's together.
   * It decides whether the version needs approval. Absent in versions made before bills of quantities.
   */
  effectiveDiscountPct?: number;
}

/** The main components of a bill of quantities, for the proposal: panels, inverters, then batteries. */
type Equipment = NonNullable<ProposalData["system"]["equipment"]>[number] & { itemId: string };

export function equipmentOf(b: StoredBom | null): Equipment[] {
  if (!b) return [];
  const order = ["panel", "inverter", "battery"] as const;
  const units = new Map<string, number>();
  for (const l of b.priced.lines) {
    if (l.itemId && l.count !== null && order.includes(l.category as (typeof order)[number])) {
      units.set(l.itemId, (units.get(l.itemId) ?? 0) + l.count);
    }
  }
  return order.flatMap((category) =>
    [...units].flatMap(([id, quantity]) => {
      const item = b.items[id];
      if (!item || item.category !== category) return [];
      const w = item.specs.warrantyYears;
      return [
        {
          itemId: id,
          description: `${item.manufacturer} ${item.model}`,
          quantity,
          warrantyYears: typeof w === "number" ? w : null,
        },
      ];
    }),
  );
}

/**
 * The catalog pictures of the main components (CAT-06), only when the template shows them: copied into the
 * version, so a later change in the catalog does not change the document.
 */
async function withPictures(
  t: Tx,
  b: StoredBom | null,
  equipment: Equipment[],
  template: Template,
): Promise<NonNullable<ProposalData["system"]["equipment"]>> {
  const shown = template.sections.some((s) => s.kind === "image" && s.source === "equipment");
  // the item id is for finding the picture only; the document does not keep it
  const plain = equipment.map(({ itemId: _, ...e }) => e);
  if (!b || !shown || !equipment.length) return plain;
  const ids = equipment.map((e) => e.itemId);
  const rows = await t
    .select({ id: catalogItems.id, imageId: catalogItems.imageId })
    .from(catalogItems)
    .where(inArray(catalogItems.id, ids));
  const imageOf = new Map(rows.flatMap((r) => (r.imageId ? [[r.id, r.imageId] as const] : [])));
  const pictures = await imageDataUrls(t, [...imageOf.values()]);
  return equipment.map(({ itemId, ...e }) => {
    const imageId = imageOf.get(itemId);
    return { ...e, imageDataUrl: imageId ? (pictures.get(imageId)?.dataUrl ?? null) : null };
  });
}

/** The discount off the price list once the proposal's discount is added to the bill of quantities' own. */
export function effectiveDiscount(b: StoredBom | null, proposalDiscount: number): number {
  if (!b || b.priced.listIls <= 0) return proposalDiscount;
  const share = 1 - (b.priced.netIls * (1 - proposalDiscount)) / b.priced.listIls;
  return Math.round(share * 1e6) / 1e6;
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function loadProposal(t: Tx, id: string): Promise<ProposalRow> {
  const [row] = await t.select().from(proposals).where(eq(proposals.id, id));
  if (!row) throw notFound("Proposal");
  return row;
}

export async function currentVersion(t: Tx, p: ProposalRow): Promise<VersionRow> {
  if (!p.currentVersionId) throw notFound("Proposal version");
  const [v] = await t.select().from(proposalVersions).where(eq(proposalVersions.id, p.currentVersionId));
  if (!v) throw notFound("Proposal version");
  return v;
}

export async function recordEvent(
  t: Tx,
  e: {
    tenantId: string;
    proposalId: string;
    versionId: string | null;
    kind: EventKind;
    actorUserId?: string | null;
    ip?: string | null;
    userAgent?: string | null;
    documentSha256?: string | null;
    details?: Record<string, unknown> | null;
  },
): Promise<void> {
  await t.insert(proposalEvents).values({
    tenantId: e.tenantId,
    proposalId: e.proposalId,
    versionId: e.versionId,
    kind: e.kind,
    actorUserId: e.actorUserId ?? null,
    ip: e.ip ?? null,
    userAgent: e.userAgent ? e.userAgent.slice(0, 500) : null,
    documentSha256: e.documentSha256 ?? null,
    details: e.details ?? null,
  });
}

/** Next proposal number for the company in the current year: 2026-0001, 2026-0002… */
export async function nextNumber(t: Tx, year: number): Promise<string> {
  const [r] = await t
    .select({ n: sql<number>`count(*)::int` })
    .from(proposals)
    .where(sql`${proposals.number} like ${`${year}-%`}`);
  return `${year}-${String((r?.n ?? 0) + 1).padStart(4, "0")}`;
}

function assumptionText(a: { code: string; params?: Record<string, string | number> }): string {
  const params: Record<string, string | number> = { ...a.params };
  if (typeof params.propertyType === "string") {
    params.propertyType = he.t(`propertyType.${params.propertyType}` as MessageKey);
  }
  for (const k of ["from", "to"] as const) {
    if (typeof params[k] === "string") params[k] = he.date(`${params[k]}T12:00:00Z`);
  }
  const key = `assumption.${a.code}` as MessageKey;
  const text = he.t(key, params);
  return text === key ? a.code : text;
}

/**
 * Builds a version: prices from the design's investment (so price and economics agree), the economics at that
 * price, and the document rendered from the frozen data. The document's SHA-256 identifies what the customer
 * sees and signs.
 */
export async function buildVersion(
  t: Tx,
  tenantId: string,
  projectId: string,
  input: ProposalInputParsed,
  number: string,
  version: number,
): Promise<{
  snapshot: VersionSnapshot;
  html: string;
  sha: string;
  validUntil: string;
  needsApproval: boolean;
}> {
  const design = await loadDesign(t, input.designId);
  if (design.projectId !== projectId) {
    throw new HttpError(400, "DESIGN_NOT_IN_PROJECT", "The design belongs to another project.");
  }
  const { project, customer, site } = await loadProjectContext(t, projectId);
  const settings = await loadCompanySettings(t, tenantId);
  const [tenant] = await t.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, tenantId));
  const found = await loadTemplate(t, input.templateId ?? settings.proposals.defaultTemplateId);
  // a default that was archived since falls back to the first built-in
  const template = found?.template ?? (input.templateId ? undefined : defaultTemplate("standard"));
  if (!template) throw new HttpError(400, "UNKNOWN_TEMPLATE", "The template does not exist.");

  const designInput = DesignInput.parse(design.input);
  const stored = design.result as StoredDesignResult;
  const bom = (design.bom as StoredBom | null) ?? null;
  let summary = design.summary as DesignSummary;
  let result = stored;
  if (input.discountPct > 0) {
    const f = 1 - input.discountPct;
    const loadCtx = await loadContextFor(t, designInput, projectId);
    const evaluated = evaluateProjectDesign(
      {
        ...designInput,
        capexExVat: {
          pv: designInput.capexExVat.pv * f,
          storage: designInput.capexExVat.storage * f,
          other: designInput.capexExVat.other * f,
        },
      },
      {
        ...designContext(customer, site, stored.settings ?? settings, todayInIsrael(design.createdAt)),
        ...loadCtx,
        replacementBaseExVat: { pv: designInput.capexExVat.pv, storage: designInput.capexExVat.storage },
        components: componentsFromBom(bom),
      },
    );
    summary = evaluated.summary;
    result = evaluated.result;
  }

  const today = todayInIsrael();
  const validUntil = addDays(today, input.validityDays ?? settings.proposals.validityDays);
  const vatRate = regulationFor(settings).vat(today, { nearest: true }).value.rate;
  const capex = designInput.capexExVat;
  const lines = [
    {
      description: input.lineDescriptions.pv ?? `מערכת סולארית ${he.number(designInput.system.kwp, 1)} קוו"ט`,
      amountExVat: capex.pv,
    },
    ...(capex.storage > 0
      ? [
          {
            description:
              input.lineDescriptions.storage ??
              `מערכת אגירה ${he.number(designInput.system.batteryKwh, 0)} קוט"ש`,
            amountExVat: capex.storage,
          },
        ]
      : []),
    ...(capex.other > 0
      ? [{ description: input.lineDescriptions.other ?? "עבודות ורכיבים נוספים", amountExVat: capex.other }]
      : []),
  ].map((l) => ({ ...l, amountExVat: agorot(l.amountExVat) }));
  const subtotal = agorot(lines.reduce((s, l) => s + l.amountExVat, 0));
  const discount = agorot(subtotal * input.discountPct);
  const net = agorot(subtotal - discount);
  const vat = agorot(net * vatRate);

  const rows = result.finance.rows;
  const year0 = -(result.finance.capex0 - result.finance.loanAmount);
  const data: ProposalData = {
    company: {
      name: tenant?.name ?? "",
      legalName: settings.profile.legalName ?? null,
      businessId: settings.profile.businessId ?? null,
      address: settings.profile.address ?? null,
      phone: settings.profile.phone ?? null,
      email: settings.profile.email ?? null,
      website: settings.profile.website ?? null,
      logoDataUrl: settings.branding.logoDataUrl ?? null,
      accent: settings.branding.accent,
    },
    customer: { name: customer.name, address: customer.address, vatReclaim: customer.vatReclaim },
    project: { title: project.title },
    site: site ? { name: site.name, address: site.address } : null,
    proposal: { number, version, date: today, validUntil },
    system: {
      kwp: designInput.system.kwp,
      batteryKwh: designInput.system.batteryKwh,
      metering: designInput.metering,
      annualPvKwh: summary.annualPvKwh,
      selfConsumptionShare: summary.selfConsumptionShare,
      holyBackup: designInput.holyBackup,
      equipment: await withPictures(t, bom, equipmentOf(bom), template),
    },
    pricing: {
      lines,
      subtotalExVat: subtotal,
      discountPct: input.discountPct,
      discountExVat: discount,
      netExVat: net,
      vatRate,
      vatIls: vat,
      totalInclVat: agorot(net + vat),
    },
    economics: {
      npvIls: summary.npvIls,
      irr: summary.irr,
      paybackYears: summary.paybackYears,
      year1BenefitIls: summary.year1BenefitIls,
      totalProfitIls: summary.totalProfitIls,
      investmentIls: summary.investmentIls,
      horizonYears: summary.horizonYears,
      discountRate: summary.discountRate,
      years: [
        { year: 0, cashFlowIls: year0, cumulativeIls: year0 },
        ...rows.map((r) => ({ year: r.opYear, cashFlowIls: r.equityCf, cumulativeIls: r.cumulativeEquity })),
      ],
    },
    assumptions: result.assumptions.map(assumptionText),
    estimate: summary.estimate,
    versions: { engine: design.engineVersion, regulation: design.regulationVersion },
    // the library pictures the template shows, copied into the version (PRO-05)
    images: Object.fromEntries(await imageDataUrls(t, libraryImageIds(template))),
  };
  const html = renderProposal(template, data).html;
  const effectiveDiscountPct = effectiveDiscount(bom, input.discountPct);
  return {
    snapshot: { data, templateId: template.id, template, summary, effectiveDiscountPct },
    html,
    sha: sha256(html),
    validUntil,
    needsApproval: effectiveDiscountPct > settings.proposals.discountApprovalThreshold,
  };
}

/** The document as the customer sees it now: with the signature mark once signed. */
export function documentHtml(v: VersionRow, signature: SignatureMark | null): string {
  if (!signature) return v.html;
  const snap = v.snapshot as VersionSnapshot;
  // the template as it was when the version was made (versions before Q-03 used a built-in one)
  const template = snap.template ?? defaultTemplate(snap.templateId);
  return template ? renderProposal(template, snap.data, { signature }).html : v.html;
}

export async function signatureOf(t: Tx, v: VersionRow): Promise<SignatureMark | null> {
  if (v.status !== "signed") return null;
  const [e] = await t
    .select()
    .from(proposalEvents)
    .where(sql`${proposalEvents.versionId} = ${v.id} and ${proposalEvents.kind} = 'signed'`)
    .orderBy(desc(proposalEvents.occurredAt))
    .limit(1);
  if (!e) return null;
  const details = (e.details ?? {}) as { name?: string };
  return {
    name: details.name ?? "",
    at: e.occurredAt.toISOString(),
    documentSha256: e.documentSha256 ?? v.htmlSha256,
  };
}

export function isExpired(v: VersionRow, today = todayInIsrael()): boolean {
  return v.validUntil < today;
}

export const OPEN_FOR_CUSTOMER: readonly ProposalStatus[] = ["sent", "viewed"];
