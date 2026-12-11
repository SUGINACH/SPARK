import { ProposalInput, type ProposalStatus } from "@spark/domain";
import { createTranslator } from "@spark/i18n";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { audit } from "../../audit/audit";
import { companyForMail } from "../../email/company";
import { enqueueMail } from "../../email/mailer";
import { proposalLinkMail } from "../../email/templates";
import type { Tx } from "../../db/database";
import {
  customers,
  projects,
  proposalEvents,
  proposalLinks,
  proposals,
  proposalVersions,
} from "../../db/schema";
import { HttpError, notFound } from "../../http/errors";
import { IdParams, routeFactory, type AppDeps, type RouteRegistry } from "../../http/route";
import { todayInIsrael } from "../../util/today";

const he = createTranslator("he");

/** A share link, optionally emailed to the customer with a short note (B-10). */
const ShareLinkInput = z
  .object({
    email: z.email().max(320).optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .default({});
import { loadProjectContext } from "../designs/routes";
import { loadCompanySettings } from "../settings/routes";
import { withFonts } from "./fonts";
import {
  buildVersion,
  currentVersion,
  documentHtml,
  isExpired,
  loadProposal,
  nextNumber,
  recordEvent,
  sha256,
  signatureOf,
  type ProposalRow,
  type VersionRow,
  type VersionSnapshot,
} from "./service";

const VersionParams = z.object({ id: z.uuid(), versionId: z.uuid() });
const LinkParams = z.object({ id: z.uuid(), linkId: z.uuid() });

export function versionDto(v: VersionRow) {
  const snap = v.snapshot as VersionSnapshot;
  return {
    id: v.id,
    version: v.version,
    status: v.status as ProposalStatus,
    designId: v.designId,
    templateId: v.templateId,
    validUntil: v.validUntil,
    expired: isExpired(v),
    htmlSha256: v.htmlSha256,
    approvedAt: v.approvedAt?.toISOString() ?? null,
    createdAt: v.createdAt.toISOString(),
    input: v.input,
    pricing: snap.data.pricing,
    summary: snap.summary,
    /** The whole discount off the price list (the bill of quantities' and the proposal's); null without one. */
    effectiveDiscountPct: snap.effectiveDiscountPct ?? null,
  };
}

function proposalDto(p: ProposalRow, v: VersionRow) {
  return {
    id: p.id,
    projectId: p.projectId,
    number: p.number,
    createdAt: p.createdAt.toISOString(),
    current: versionDto(v),
  };
}

/** End of the validity day in Israel, with a margin: links stop working the day after. */
const linkExpiry = (validUntil: string) => new Date(`${validUntil}T23:59:59+02:00`);

async function versionOf(t: Tx, proposalId: string, versionId: string): Promise<VersionRow> {
  const [v] = await t
    .select()
    .from(proposalVersions)
    .where(and(eq(proposalVersions.id, versionId), eq(proposalVersions.proposalId, proposalId)));
  if (!v) throw notFound("Proposal version");
  return v;
}

function invalidState(status: string, action: string): HttpError {
  return new HttpError(409, "INVALID_STATE", `A proposal in status '${status}' cannot be ${action}.`, {
    status,
  });
}

/** Proposals (Q-01..Q-08): versions, approval of discounts, documents, PDF and share links. */
export function registerProposalRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "POST",
      url: "/v1/projects/:id/proposals",
      summary: "Create a proposal from a design (version 1, draft)",
      tag: "Proposals",
      permission: "proposals:write",
      params: IdParams,
      body: ProposalInput,
      successStatus: 201,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        await loadProjectContext(t, params.id);
        // one number at a time per company
        await t.execute(sql`select pg_advisory_xact_lock(hashtext(${principal.tenantId}))`);
        const number = await nextNumber(t, Number(todayInIsrael().slice(0, 4)));
        const built = await buildVersion(t, principal.tenantId, params.id, body, number, 1);
        const [p] = await t
          .insert(proposals)
          .values({ tenantId: principal.tenantId, projectId: params.id, number, createdBy: principal.userId })
          .returning();
        const [v] = await t
          .insert(proposalVersions)
          .values({
            tenantId: principal.tenantId,
            proposalId: p!.id,
            version: 1,
            designId: body.designId,
            templateId: built.snapshot.templateId,
            input: body,
            snapshot: built.snapshot,
            html: built.html,
            htmlSha256: built.sha,
            status: "draft",
            validUntil: built.validUntil,
            createdBy: principal.userId,
          })
          .returning();
        await t.update(proposals).set({ currentVersionId: v!.id }).where(eq(proposals.id, p!.id));
        await recordEvent(t, {
          tenantId: principal.tenantId,
          proposalId: p!.id,
          versionId: v!.id,
          kind: "created",
          actorUserId: principal.userId,
          documentSha256: built.sha,
        });
        await audit(t, principal, req.id, "create", "proposal", p!.id, {
          number: { from: null, to: number },
          designId: { from: null, to: body.designId },
          discountPct: { from: null, to: body.discountPct },
        });
        return proposalDto(p!, v!);
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/projects/:id/proposals",
      summary: "Proposals of a project with their current version",
      tag: "Proposals",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, tx }) =>
      tx(async (t) => {
        await loadProjectContext(t, params.id);
        const rows = await t
          .select({ p: proposals, v: proposalVersions })
          .from(proposals)
          .innerJoin(proposalVersions, eq(proposalVersions.id, proposals.currentVersionId))
          .where(eq(proposals.projectId, params.id))
          .orderBy(desc(proposals.createdAt));
        return { items: rows.map((r) => proposalDto(r.p, r.v)) };
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/proposals/:id",
      summary: "A proposal with its versions, share links and evidence log",
      tag: "Proposals",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, tx }) =>
      tx(async (t) => {
        const p = await loadProposal(t, params.id);
        const cur = await currentVersion(t, p);
        const versions = await t
          .select()
          .from(proposalVersions)
          .where(eq(proposalVersions.proposalId, p.id))
          .orderBy(desc(proposalVersions.version));
        const links = await t
          .select()
          .from(proposalLinks)
          .where(eq(proposalLinks.proposalId, p.id))
          .orderBy(desc(proposalLinks.createdAt));
        const events = await t
          .select()
          .from(proposalEvents)
          .where(eq(proposalEvents.proposalId, p.id))
          .orderBy(proposalEvents.occurredAt, proposalEvents.id);
        const [proj] = await t.select().from(projects).where(eq(projects.id, p.projectId));
        const [cust] = proj ? await t.select().from(customers).where(eq(customers.id, proj.customerId)) : [];
        const now = Date.now();
        return {
          ...proposalDto(p, cur),
          projectTitle: proj?.title ?? null,
          customerName: cust?.name ?? null,
          customerEmail: cust?.email ?? null,
          versions: versions.map(versionDto),
          links: links.map((l) => ({
            id: l.id,
            createdAt: l.createdAt.toISOString(),
            expiresAt: l.expiresAt.toISOString(),
            revokedAt: l.revokedAt?.toISOString() ?? null,
            active: !l.revokedAt && l.expiresAt.getTime() > now,
          })),
          events: events.map((e) => {
            const details = { ...((e.details ?? {}) as Record<string, unknown>) };
            // the drawn signature stays in the log; the API returns its fingerprint only
            delete details.signaturePng;
            return {
              id: e.id,
              kind: e.kind,
              versionId: e.versionId,
              occurredAt: e.occurredAt.toISOString(),
              actorUserId: e.actorUserId,
              ip: e.ip,
              userAgent: e.userAgent,
              documentSha256: e.documentSha256,
              details,
            };
          }),
        };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/proposals/:id/versions",
      summary: "Create a new version (the current one is superseded and its share links stop working)",
      tag: "Proposals",
      permission: "proposals:write",
      params: IdParams,
      body: ProposalInput,
      successStatus: 201,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        const p = await loadProposal(t, params.id);
        const cur = await currentVersion(t, p);
        if (cur.status === "signed") {
          throw new HttpError(
            409,
            "PROPOSAL_SIGNED",
            "A signed proposal is final. Create a new proposal instead.",
          );
        }
        const built = await buildVersion(t, principal.tenantId, p.projectId, body, p.number, cur.version + 1);
        const [v] = await t
          .insert(proposalVersions)
          .values({
            tenantId: principal.tenantId,
            proposalId: p.id,
            version: cur.version + 1,
            designId: body.designId,
            templateId: built.snapshot.templateId,
            input: body,
            snapshot: built.snapshot,
            html: built.html,
            htmlSha256: built.sha,
            status: "draft",
            validUntil: built.validUntil,
            createdBy: principal.userId,
          })
          .returning();
        await t.update(proposalVersions).set({ status: "superseded" }).where(eq(proposalVersions.id, cur.id));
        await t.update(proposals).set({ currentVersionId: v!.id }).where(eq(proposals.id, p.id));
        const revoked = await t
          .update(proposalLinks)
          .set({ revokedAt: new Date() })
          .where(and(eq(proposalLinks.proposalId, p.id), isNull(proposalLinks.revokedAt)))
          .returning({ id: proposalLinks.id });
        await recordEvent(t, {
          tenantId: principal.tenantId,
          proposalId: p.id,
          versionId: v!.id,
          kind: "versionCreated",
          actorUserId: principal.userId,
          documentSha256: built.sha,
          details: { version: cur.version + 1, revokedLinks: revoked.length },
        });
        await audit(t, principal, req.id, "update", "proposal", p.id, {
          version: { from: cur.version, to: cur.version + 1 },
        });
        return proposalDto(p, v!);
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/proposals/:id/submit",
      summary:
        "Submit the current version: approved at once, or sent for approval when the discount needs it",
      tag: "Proposals",
      permission: "proposals:write",
      params: IdParams,
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        const p = await loadProposal(t, params.id);
        const cur = await currentVersion(t, p);
        if (cur.status !== "draft") throw invalidState(cur.status, "submitted");
        const settings = await loadCompanySettings(t, principal.tenantId);
        // the whole discount off the price list, when the design has a bill of quantities
        const discount =
          (cur.snapshot as VersionSnapshot).effectiveDiscountPct ??
          (cur.input as { discountPct?: number }).discountPct ??
          0;
        const needsApproval = discount > settings.proposals.discountApprovalThreshold;
        const status: ProposalStatus = needsApproval ? "pendingApproval" : "approved";
        const [v] = await t
          .update(proposalVersions)
          .set(needsApproval ? { status } : { status, approvedAt: new Date() })
          .where(eq(proposalVersions.id, cur.id))
          .returning();
        await recordEvent(t, {
          tenantId: principal.tenantId,
          proposalId: p.id,
          versionId: cur.id,
          kind: needsApproval ? "submitted" : "approved",
          actorUserId: principal.userId,
          details: needsApproval ? { discountPct: discount } : { automatic: true, discountPct: discount },
        });
        await audit(t, principal, req.id, "update", "proposal", p.id, {
          status: { from: cur.status, to: status },
        });
        return proposalDto(p, v!);
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/proposals/:id/approve",
      summary: "Approve a version whose discount needs approval",
      tag: "Proposals",
      permission: "proposals:approve",
      params: IdParams,
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        const p = await loadProposal(t, params.id);
        const cur = await currentVersion(t, p);
        if (cur.status !== "pendingApproval") throw invalidState(cur.status, "approved");
        const [v] = await t
          .update(proposalVersions)
          .set({ status: "approved", approvedBy: principal.userId, approvedAt: new Date() })
          .where(eq(proposalVersions.id, cur.id))
          .returning();
        await recordEvent(t, {
          tenantId: principal.tenantId,
          proposalId: p.id,
          versionId: cur.id,
          kind: "approved",
          actorUserId: principal.userId,
        });
        await audit(t, principal, req.id, "update", "proposal", p.id, {
          status: { from: "pendingApproval", to: "approved" },
        });
        return proposalDto(p, v!);
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/proposals/:id/links",
      summary:
        "Create a share link for the customer portal (the token is returned once), and optionally email it to the customer",
      tag: "Proposals",
      permission: "proposals:write",
      params: IdParams,
      body: ShareLinkInput,
      successStatus: 201,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        const p = await loadProposal(t, params.id);
        const cur = await currentVersion(t, p);
        if (!["approved", "sent", "viewed"].includes(cur.status)) throw invalidState(cur.status, "shared");
        if (isExpired(cur))
          throw new HttpError(409, "PROPOSAL_EXPIRED", "The proposal has expired. Create a new version.");
        const token = randomBytes(32).toString("base64url");
        const expiresAt = linkExpiry(cur.validUntil);
        const [link] = await t
          .insert(proposalLinks)
          .values({
            tenantId: principal.tenantId,
            proposalId: p.id,
            tokenSha256: sha256(token),
            expiresAt,
            createdBy: principal.userId,
          })
          .returning();
        if (cur.status === "approved") {
          await t.update(proposalVersions).set({ status: "sent" }).where(eq(proposalVersions.id, cur.id));
        }
        await recordEvent(t, {
          tenantId: principal.tenantId,
          proposalId: p.id,
          versionId: cur.id,
          kind: "linkCreated",
          actorUserId: principal.userId,
          details: { linkId: link!.id, expiresAt: expiresAt.toISOString() },
        });
        let emailed = false;
        if (body.email) {
          if (!deps.mailer) throw new HttpError(409, "MAIL_OFF", "This deployment does not send email.");
          const company = await companyForMail(t, principal.tenantId);
          await enqueueMail(
            t,
            principal.tenantId,
            "proposalLink",
            proposalLinkMail(he, {
              to: body.email,
              company: company.name,
              number: p.number,
              url: `${deps.mailer.appUrl}/p/${token}`,
              validUntil: cur.validUntil,
              note: body.note ?? null,
              replyTo: company.replyTo,
              accent: company.accent,
            }),
            principal.userId,
          );
          emailed = true;
        }
        await audit(
          t,
          principal,
          req.id,
          "create",
          "proposal_link",
          link!.id,
          emailed ? { emailedTo: body.email } : null,
        );
        return { id: link!.id, token, path: `/p/${token}`, expiresAt: expiresAt.toISOString(), emailed };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/proposals/:id/links/:linkId/revoke",
      summary: "Stop a share link from working",
      tag: "Proposals",
      permission: "proposals:write",
      params: LinkParams,
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        const p = await loadProposal(t, params.id);
        const [link] = await t
          .update(proposalLinks)
          .set({ revokedAt: new Date() })
          .where(
            and(
              eq(proposalLinks.id, params.linkId),
              eq(proposalLinks.proposalId, p.id),
              isNull(proposalLinks.revokedAt),
            ),
          )
          .returning();
        if (!link) throw notFound("Active link");
        await recordEvent(t, {
          tenantId: principal.tenantId,
          proposalId: p.id,
          versionId: p.currentVersionId,
          kind: "linkRevoked",
          actorUserId: principal.userId,
          details: { linkId: link.id },
        });
        await audit(t, principal, req.id, "update", "proposal_link", link.id, {
          revoked: { from: false, to: true },
        });
        return { id: link.id, revokedAt: link.revokedAt!.toISOString() };
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/proposals/:id/versions/:versionId/document",
      summary: "The version's document (HTML, A4) as the customer sees it",
      tag: "Proposals",
      permission: "projects:read",
      params: VersionParams,
    },
    async ({ params, tx }) =>
      tx(async (t) => {
        const v = await versionOf(t, params.id, params.versionId);
        const sig = await signatureOf(t, v);
        return { html: withFonts(documentHtml(v, sig)), sha256: v.htmlSha256, signed: sig };
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/proposals/:id/versions/:versionId/pdf",
      summary: "The version's document as PDF",
      tag: "Proposals",
      permission: "projects:read",
      params: VersionParams,
    },
    async ({ params, reply, tx }) => {
      if (!deps.pdf)
        throw new HttpError(503, "PDF_UNAVAILABLE", "PDF rendering is not configured on this server.");
      const { html, file } = await tx(async (t) => {
        const p = await loadProposal(t, params.id);
        const v = await versionOf(t, p.id, params.versionId);
        const sig = await signatureOf(t, v);
        return { html: withFonts(documentHtml(v, sig)), file: `proposal-${p.number}-v${v.version}.pdf` };
      });
      const pdf = await deps.pdf.render(html);
      reply.type("application/pdf").header("content-disposition", `attachment; filename="${file}"`);
      return pdf;
    },
  );
}
