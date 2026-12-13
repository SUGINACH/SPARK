import {
  SizingWizardAnswers,
  normalizeWizard,
  nextQuestion,
  type WizardAssumption,
  type WizardConfidence,
  type WizardErrorCode,
  type WizardFlag,
  type WizardLimits,
  type WizardProject,
  type WizardRegulation,
} from "@spark/domain";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { audit } from "../../audit/audit";
import { catalogItems, jobs, loadProfiles, prices, sizingWizards } from "../../db/schema";
import type { Tx } from "../../db/database";
import { HttpError } from "../../http/errors";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { QUEUED_STALE_MS } from "../../jobs/runner";
import { regulationFor } from "../../util/regulation";
import { todayInIsrael } from "../../util/today";
import { priceListOn } from "../catalog/routes";
import { itemFactsFrom } from "../designs/bom";
import { designContext, loadContextFor, loadProjectContext } from "../designs/routes";
import { loadCompanySettings } from "../settings/routes";
import { jobDto, sizingCatalog } from "../sizing/routes";

/** Open sizing jobs a company may have at once, including the wizard's. */
const OPEN_JOBS_PER_COMPANY = 2;

export interface WizardCatalog {
  available: boolean;
  panelId: string | null;
  batteryId: string | null;
  priceListId: string | null;
  panelName: string | null;
  batteryName: string | null;
  priceListName: string | null;
}

export interface WizardDto {
  answers: SizingWizardAnswers;
  assumptions: WizardAssumption[];
  confidence: WizardConfidence;
  flags: WizardFlag[];
  limits: WizardLimits;
  ready: boolean;
  missing: WizardErrorCode | null;
  catalog: WizardCatalog;
  vatRate: number;
  vatReclaim: boolean;
  lastJobId: string | null;
  profiles: { id: string; name: string }[];
}

/**
 * The catalog models a wizard can size from: the price list in force, the active panel with the lowest sale
 * price per watt, and the active battery with the lowest sale price per kWh. When anything is missing, the
 * wizard asks for the costs instead of inventing them.
 */
async function catalogAvailability(t: Tx): Promise<WizardCatalog> {
  const empty: WizardCatalog = {
    available: false,
    panelId: null,
    batteryId: null,
    priceListId: null,
    panelName: null,
    batteryName: null,
    priceListName: null,
  };
  const today = todayInIsrael();
  const list = await priceListOn(t, today);
  if (!list) return empty;
  const rows = await t
    .select()
    .from(catalogItems)
    .where(
      and(eq(catalogItems.active, true), inArray(catalogItems.category, ["panel", "battery", "inverter"])),
    );
  const priceRows = rows.length
    ? await t
        .select()
        .from(prices)
        .where(
          and(
            eq(prices.priceListId, list.id),
            inArray(
              prices.itemId,
              rows.map((r) => r.id),
            ),
          ),
        )
    : [];
  const facts = [...itemFactsFrom(rows, priceRows).values()];
  const panel = facts
    .filter(
      (f) =>
        f.category === "panel" &&
        f.active &&
        f.price &&
        typeof f.specs.powerW === "number" &&
        f.specs.powerW > 0,
    )
    .sort(
      (a, b) => a.price!.saleIls / (a.specs.powerW as number) - b.price!.saleIls / (b.specs.powerW as number),
    )[0];
  const battery = facts
    .filter(
      (f) =>
        f.category === "battery" &&
        f.active &&
        f.price &&
        typeof f.specs.nominalKwh === "number" &&
        f.specs.nominalKwh > 0,
    )
    .sort(
      (a, b) =>
        a.price!.saleIls / (a.specs.nominalKwh as number) - b.price!.saleIls / (b.specs.nominalKwh as number),
    )[0];
  const inverter = facts.some(
    (f) => f.category === "inverter" && f.active && f.price && typeof f.specs.acKw === "number",
  );
  return {
    available: !!panel && inverter,
    panelId: panel?.id ?? null,
    batteryId: battery?.id ?? null,
    priceListId: list.id,
    panelName: panel ? `${panel.manufacturer} ${panel.model}` : null,
    batteryName: battery ? `${battery.manufacturer} ${battery.model}` : null,
    priceListName: list.name,
  };
}

function billTariffOf(reg: ReturnType<typeof regulationFor>): WizardRegulation["billTariff"] {
  try {
    const flat = reg.flatTariff("residential", todayInIsrael(), { nearest: true });
    return {
      agorotPerKwh: flat.value.price,
      source: flat.provenance.sources[0] ?? "",
      confidence: flat.provenance.confidence,
    };
  } catch {
    return null;
  }
}

async function wizardState(
  t: Tx,
  customer: { kind: string; vatReclaim: boolean },
  site: {
    roofAreaM2: number | null;
    existingKwp: number;
    connectionAmps: number | null;
    connectionPhases: number | null;
  } | null,
  settings: Awaited<ReturnType<typeof loadCompanySettings>>,
  stored: unknown,
  lastJobId: string | null,
  profiles: { id: string; name: string }[],
): Promise<WizardDto> {
  const reg = regulationFor(settings);
  const vatRate = reg.vat(todayInIsrael(), { nearest: true }).value.rate;
  const catalog = await catalogAvailability(t);
  const parsed = SizingWizardAnswers.safeParse(stored);
  const answers = parsed.success ? parsed.data : SizingWizardAnswers.parse({ v: 1 });
  const project: WizardProject = {
    customer: {
      kind: customer.kind === "individual" || customer.kind === "nonProfit" ? customer.kind : "business",
      vatReclaim: customer.vatReclaim,
    },
    site: site
      ? {
          roofAreaM2: site.roofAreaM2,
          existingKwp: site.existingKwp,
          connectionAmps: site.connectionAmps,
          connectionPhases: site.connectionPhases,
        }
      : null,
    settings: {
      m2PerKwp: settings.production.m2PerKwp,
      battery: settings.battery,
    },
    profiles,
    catalog: {
      available: catalog.available,
      panelId: catalog.panelId,
      batteryId: catalog.batteryId,
      priceListId: catalog.priceListId,
    },
  };
  const plan = normalizeWizard(answers, project, { vatRate, billTariff: billTariffOf(reg) });
  return {
    answers,
    assumptions: plan.assumptions,
    confidence: plan.confidence,
    flags: plan.flags,
    limits: plan.limits,
    ready: plan.ok,
    missing: plan.ok ? null : plan.code,
    catalog,
    vatRate,
    vatReclaim: answers.vat === "yes" ? true : answers.vat === "no" ? false : customer.vatReclaim,
    lastJobId,
    profiles,
  };
}

export function registerWizardRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "GET",
      url: "/v1/projects/:id/sizing-wizard",
      summary: "The project's sizing wizard: saved answers, defaults, assumptions and confidence",
      tag: "Sizing",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, principal, tx }) =>
      tx(async (t) => {
        const { project, customer, site } = await loadProjectContext(t, params.id);
        const settings = await loadCompanySettings(t, principal.tenantId);
        const [row] = await t
          .select()
          .from(sizingWizards)
          .where(
            and(eq(sizingWizards.tenantId, principal.tenantId), eq(sizingWizards.projectId, project.id)),
          );
        const profiles = await t
          .select({ id: loadProfiles.id, name: loadProfiles.name })
          .from(loadProfiles)
          .where(eq(loadProfiles.projectId, project.id))
          .orderBy(desc(loadProfiles.createdAt))
          .limit(20);
        const state = await wizardState(
          t,
          customer,
          site,
          settings,
          row?.answers ?? { v: 1 },
          row?.lastJobId ?? null,
          profiles,
        );
        return state;
      }),
  );

  route(
    {
      method: "PUT",
      url: "/v1/projects/:id/sizing-wizard",
      summary: "Save the wizard's answers (partial answers are allowed)",
      tag: "Sizing",
      permission: "projects:write",
      params: IdParams,
      body: SizingWizardAnswers,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        const { project, customer, site } = await loadProjectContext(t, params.id);
        const settings = await loadCompanySettings(t, principal.tenantId);
        const [before] = await t
          .select()
          .from(sizingWizards)
          .where(
            and(eq(sizingWizards.tenantId, principal.tenantId), eq(sizingWizards.projectId, project.id)),
          );
        const [row] = await t
          .insert(sizingWizards)
          .values({
            tenantId: principal.tenantId,
            projectId: project.id,
            answers: body,
            createdBy: principal.userId,
            updatedBy: principal.userId,
          })
          .onConflictDoUpdate({
            target: [sizingWizards.tenantId, sizingWizards.projectId],
            set: { answers: body, updatedBy: principal.userId, updatedAt: new Date() },
          })
          .returning();
        await audit(t, principal, req.id, before ? "update" : "create", "sizing_wizard", project.id, {
          answers: { from: before?.answers ?? null, to: body },
        });
        const profiles = await t
          .select({ id: loadProfiles.id, name: loadProfiles.name })
          .from(loadProfiles)
          .where(eq(loadProfiles.projectId, project.id))
          .orderBy(desc(loadProfiles.createdAt))
          .limit(20);
        const state = await wizardState(
          t,
          customer,
          site,
          settings,
          row!.answers,
          row!.lastJobId ?? null,
          profiles,
        );
        return state;
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/projects/:id/sizing-wizard/run",
      summary: "Start a sizing run from the wizard's saved answers (background job)",
      tag: "Sizing",
      permission: "analysis:run",
      params: IdParams,
      successStatus: 202,
    },
    async ({ params, principal, req, tx }) => {
      const row = await tx(async (t) => {
        const { project, customer, site } = await loadProjectContext(t, params.id);
        const settings = await loadCompanySettings(t, principal.tenantId);
        const [wizard] = await t
          .select()
          .from(sizingWizards)
          .where(
            and(eq(sizingWizards.tenantId, principal.tenantId), eq(sizingWizards.projectId, project.id)),
          );
        if (!wizard) {
          throw new HttpError(400, "WIZARD_NOT_READY", "Save the wizard's answers first.", {
            code: "NOT_STARTED",
          });
        }
        const answers = SizingWizardAnswers.parse(wizard.answers);
        const missingQuestion = nextQuestion(answers);
        if (missingQuestion) {
          throw new HttpError(400, "WIZARD_NOT_READY", "Answer or skip every question first.", {
            code: "INCOMPLETE",
            question: missingQuestion,
          });
        }
        const today = todayInIsrael();
        const reg = regulationFor(settings);
        const vatRate = reg.vat(today, { nearest: true }).value.rate;
        const catalog = await catalogAvailability(t);
        const profiles = await t
          .select({ id: loadProfiles.id, name: loadProfiles.name })
          .from(loadProfiles)
          .where(eq(loadProfiles.projectId, project.id))
          .orderBy(desc(loadProfiles.createdAt))
          .limit(20);
        const plan = normalizeWizard(
          answers,
          {
            customer: {
              kind:
                customer.kind === "individual" || customer.kind === "nonProfit" ? customer.kind : "business",
              vatReclaim: customer.vatReclaim,
            },
            site: site
              ? {
                  roofAreaM2: site.roofAreaM2,
                  existingKwp: site.existingKwp,
                  connectionAmps: site.connectionAmps,
                  connectionPhases: site.connectionPhases,
                }
              : null,
            settings: {
              m2PerKwp: settings.production.m2PerKwp,
              battery: settings.battery,
            },
            profiles,
            catalog: {
              available: catalog.available,
              panelId: catalog.panelId,
              batteryId: catalog.batteryId,
              priceListId: catalog.priceListId,
            },
          },
          { vatRate, billTariff: billTariffOf(reg) },
        );
        if (!plan.ok) {
          throw new HttpError(400, "WIZARD_NOT_READY", plan.message, { code: plan.code });
        }
        const [open] = await t
          .select({ n: sql<number>`count(*)::int` })
          .from(jobs)
          .where(
            and(
              inArray(jobs.status, ["queued", "running"]),
              gt(jobs.createdAt, new Date(Date.now() - QUEUED_STALE_MS)),
            ),
          );
        if ((open?.n ?? 0) >= OPEN_JOBS_PER_COMPANY) {
          throw new HttpError(429, "TOO_MANY_JOBS", "Wait for a running calculation to finish.");
        }
        const context = designContext(customer, site, settings, today);
        if (context.site) {
          context.site = {
            ...context.site,
            existingKwp: plan.context.site.existingKwp,
            connectionAmps: plan.context.site.connectionAmps,
            connectionPhases: plan.context.site.connectionPhases,
          };
        }
        context.customer = { ...context.customer, vatReclaim: plan.context.customer.vatReclaim };
        Object.assign(context, await loadContextFor(t, plan.input, project.id));
        if (plan.input.catalog) context.catalog = await sizingCatalog(t, plan.input.catalog, today);
        const [job] = await t
          .insert(jobs)
          .values({
            tenantId: principal.tenantId,
            projectId: project.id,
            kind: "sizing",
            input: plan.input,
            status: "queued",
            // what a runner needs to run it, in any process: removed when the job ends
            payload: { kind: "sizing", input: plan.input, context },
            createdBy: principal.userId,
          })
          .returning();
        await t
          .update(sizingWizards)
          .set({ lastJobId: job!.id, updatedBy: principal.userId })
          .where(
            and(eq(sizingWizards.tenantId, principal.tenantId), eq(sizingWizards.projectId, project.id)),
          );
        await audit(t, principal, req.id, "create", "job", job!.id, {
          kind: { from: null, to: "sizing" },
          projectId: { from: null, to: project.id },
          wizard: { from: null, to: true },
        });
        return job!;
      });
      deps.jobs.notify();
      return jobDto(row);
    },
  );
}
