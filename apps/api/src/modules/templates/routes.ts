import { TemplateId } from "@spark/domain";
import {
  DEFAULT_TEMPLATES,
  MERGE_FIELDS,
  renderProposal,
  SAMPLE_PROPOSAL,
  Section,
  ShowIf,
  Template,
} from "@spark/templates";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit/audit";
import type { Tx } from "../../db/database";
import { proposalTemplates, tenants } from "../../db/schema";
import { HttpError, notFound } from "../../http/errors";
import { checkImagesExist, imageDataUrls } from "../images/routes";
import { routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { loadCompanySettings } from "../settings/routes";

/**
 * Proposal templates (Q-03): the built-in ones in code, read-only, and the company's own copies, which it
 * edits. A proposal version keeps a copy of the template it was rendered with, so editing a template never
 * changes a document that was sent or signed.
 */

type TemplateRow = typeof proposalTemplates.$inferSelect;

const BUILT_IN = new Set(DEFAULT_TEMPLATES.map((t) => t.id));
const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);

/** A template by id: built-in, or the company's (not archived unless asked). */
export async function loadTemplate(
  t: Tx,
  id: string,
  options: { archived?: boolean } = {},
): Promise<{ template: Template; builtIn: boolean; row: TemplateRow | null } | null> {
  const builtIn = DEFAULT_TEMPLATES.find((x) => x.id === id);
  if (builtIn) return { template: builtIn, builtIn: true, row: null };
  if (!isUuid(id)) return null;
  const [row] = await t
    .select()
    .from(proposalTemplates)
    .where(
      options.archived
        ? eq(proposalTemplates.id, id)
        : and(eq(proposalTemplates.id, id), isNull(proposalTemplates.archivedAt)),
    );
  if (!row) return null;
  return { template: Template.parse(row.template), builtIn: false, row };
}

/** What a user edits: the name, the accent and the sections (the id is the row's). */
const TemplateBody = z.object({
  name: z.string().trim().min(1).max(200),
  accent: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default("#14243a"),
  sections: z.array(Section).min(1).max(60),
});

/** Merge fields the renderer does not know, found by rendering with made-up data. */
function unknownFields(template: Template): string[] {
  return renderProposal(template, SAMPLE_PROPOSAL).unknownFields;
}

function summaryDto(
  x: { id: string; name: string; sections: number; updatedAt: string | null },
  builtIn: boolean,
  defaultId: string,
) {
  return { ...x, builtIn, isDefault: x.id === defaultId };
}

export function registerTemplateRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "GET",
      url: "/v1/proposal-templates",
      summary: "Proposal templates: the built-in ones and the company's, the company default marked",
      tag: "Templates",
      permission: "projects:read",
    },
    async ({ principal, tx }) =>
      tx(async (t) => {
        const settings = await loadCompanySettings(t, principal.tenantId);
        const rows = await t
          .select()
          .from(proposalTemplates)
          .where(isNull(proposalTemplates.archivedAt))
          .orderBy(asc(proposalTemplates.name));
        const own = rows.map((r) => ({
          id: r.id,
          name: r.name,
          sections: (r.template as { sections: unknown[] }).sections.length,
          updatedAt: r.updatedAt.toISOString(),
        }));
        // a default that no longer exists falls back to the first built-in
        const defaultId = [...BUILT_IN, ...own.map((o) => o.id)].includes(
          settings.proposals.defaultTemplateId,
        )
          ? settings.proposals.defaultTemplateId
          : "standard";
        return {
          items: [
            ...DEFAULT_TEMPLATES.map((d) =>
              summaryDto(
                { id: d.id, name: d.name, sections: d.sections.length, updatedAt: null },
                true,
                defaultId,
              ),
            ),
            ...own.map((o) => summaryDto(o, false, defaultId)),
          ],
          defaultId,
          mergeFields: Object.keys(MERGE_FIELDS),
          showIf: ShowIf.options,
        };
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/proposal-templates/:id",
      summary: "A proposal template with its sections",
      tag: "Templates",
      permission: "projects:read",
      params: z.object({ id: TemplateId }),
    },
    async ({ params, tx }) =>
      tx(async (t) => {
        const found = await loadTemplate(t, params.id);
        if (!found) throw notFound("Template");
        return { template: found.template, builtIn: found.builtIn };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/proposal-templates",
      summary: "A new company template, copied from a built-in or a company template",
      tag: "Templates",
      permission: "settings:write",
      body: z.object({ copyFrom: TemplateId, name: z.string().trim().min(1).max(200) }),
      successStatus: 201,
    },
    async ({ body, principal, req, tx }) =>
      tx(async (t) => {
        const source = await loadTemplate(t, body.copyFrom);
        if (!source) throw notFound("Template");
        const [row] = await t
          .insert(proposalTemplates)
          .values({
            tenantId: principal.tenantId,
            name: body.name,
            template: { ...source.template, id: "pending", name: body.name },
            createdBy: principal.userId,
          })
          .returning();
        // the template's id is its row's
        const template = { ...source.template, id: row!.id, name: body.name };
        await t.update(proposalTemplates).set({ template }).where(eq(proposalTemplates.id, row!.id));
        await audit(t, principal, req.id, "create", "proposal_template", row!.id, {
          name: { from: null, to: body.name },
          copyFrom: { from: null, to: body.copyFrom },
        });
        return { template, builtIn: false };
      }),
  );

  route(
    {
      method: "PUT",
      url: "/v1/proposal-templates/:id",
      summary: "Replace a company template's name, accent and sections (built-in templates are read-only)",
      tag: "Templates",
      permission: "settings:write",
      params: z.object({ id: TemplateId }),
      body: TemplateBody,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        if (BUILT_IN.has(params.id)) {
          throw new HttpError(400, "TEMPLATE_BUILT_IN", "A built-in template cannot change; copy it first.");
        }
        const found = await loadTemplate(t, params.id);
        if (!found?.row) throw notFound("Template");
        const template = Template.parse({ ...body, id: params.id });
        const unknown = unknownFields(template);
        if (unknown.length > 0) {
          throw new HttpError(400, "UNKNOWN_MERGE_FIELDS", "The template uses fields that do not exist.", {
            fields: unknown,
          });
        }
        // a library section names its picture, and the picture must be there (PRO-05)
        const unnamed = template.sections.flatMap((s, i) =>
          s.kind === "image" && s.source === "library" && !s.imageId ? [i] : [],
        );
        if (unnamed.length > 0) {
          throw new HttpError(400, "IMAGE_REQUIRED", "Choose the picture the section shows.", {
            sections: unnamed,
          });
        }
        await checkImagesExist(t, libraryImageIds(template));
        await t
          .update(proposalTemplates)
          .set({ name: template.name, template, updatedAt: new Date() })
          .where(eq(proposalTemplates.id, params.id));
        await audit(t, principal, req.id, "update", "proposal_template", params.id, {
          name: found.row.name === template.name ? undefined : { from: found.row.name, to: template.name },
          sections: { from: found.template.sections.length, to: template.sections.length },
        });
        return { template, builtIn: false };
      }),
  );

  route(
    {
      method: "DELETE",
      url: "/v1/proposal-templates/:id",
      summary: "Archive a company template (versions made with it keep their own copy)",
      tag: "Templates",
      permission: "settings:write",
      params: z.object({ id: TemplateId }),
      successStatus: 204,
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        if (BUILT_IN.has(params.id)) {
          throw new HttpError(400, "TEMPLATE_BUILT_IN", "A built-in template cannot be removed.");
        }
        const found = await loadTemplate(t, params.id);
        if (!found?.row) throw notFound("Template");
        await t
          .update(proposalTemplates)
          .set({ archivedAt: new Date(), updatedAt: new Date() })
          .where(eq(proposalTemplates.id, params.id));
        await audit(t, principal, req.id, "delete", "proposal_template", params.id, {
          name: { from: found.row.name, to: null },
        });
        return null;
      }),
  );

  route(
    {
      method: "PUT",
      url: "/v1/proposal-templates/:id/default",
      summary: "Make a template the one new proposals start from",
      tag: "Templates",
      permission: "settings:write",
      params: z.object({ id: TemplateId }),
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        if (!(await loadTemplate(t, params.id))) throw notFound("Template");
        const [row] = await t
          .select({ settings: tenants.settings })
          .from(tenants)
          .where(eq(tenants.id, principal.tenantId));
        const stored = (row?.settings ?? {}) as { company?: { proposals?: Record<string, unknown> } };
        const before = (await loadCompanySettings(t, principal.tenantId)).proposals.defaultTemplateId;
        const company = { ...(stored.company ?? {}) };
        company.proposals = { ...(company.proposals ?? {}), defaultTemplateId: params.id };
        await t
          .update(tenants)
          .set({ settings: { ...stored, company } })
          .where(eq(tenants.id, principal.tenantId));
        await audit(t, principal, req.id, "update", "company_settings", principal.tenantId, {
          defaultTemplateId: { from: before, to: params.id },
        });
        return { defaultId: params.id };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/proposal-templates/preview",
      summary: "Render a template with made-up data, to see it while it is edited or chosen",
      tag: "Templates",
      // made-up data only, so whoever may read templates may look at one
      permission: "projects:read",
      body: TemplateBody,
    },
    async ({ body, tx }) => {
      const template = Template.parse({ ...body, id: "preview" });
      // the made-up proposal, with the company's own library pictures the template shows
      const images = await tx(async (t) => imageDataUrls(t, libraryImageIds(template)));
      const r = renderProposal(template, { ...SAMPLE_PROPOSAL, images: Object.fromEntries(images) });
      return { html: r.html, unknownFields: r.unknownFields };
    },
  );
}

/** The library pictures a template shows (PRO-05). */
export function libraryImageIds(template: Template): string[] {
  return template.sections.flatMap((s) =>
    s.kind === "image" && s.source === "library" && s.imageId ? [s.imageId] : [],
  );
}
