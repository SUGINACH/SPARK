import {
  PortalDeclineInput,
  PortalOtpInput,
  PortalSignInput,
  STAGE_TRANSITIONS,
  type ProjectStage,
} from "@spark/domain";
import { createTranslator } from "@spark/i18n";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { randomInt } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { auditSystem } from "../../audit/audit";
import { withTenant, type Tx } from "../../db/database";
import {
  activities,
  customers,
  projects,
  proposalVersions,
  signatureOtps,
  tenants,
  users,
} from "../../db/schema";
import { companyForMail } from "../../email/company";
import { deliverOutbox, enqueueMail } from "../../email/mailer";
import { otpMail, signedMail } from "../../email/templates";
import { loadCompanySettings } from "../settings/routes";
import { HttpError } from "../../http/errors";
import { definePublicRoute, type AppDeps, type RouteRegistry } from "../../http/route";
import { withFonts } from "./fonts";

const he = createTranslator("he");
import {
  currentVersion,
  documentHtml,
  isExpired,
  loadProposal,
  OPEN_FOR_CUSTOMER,
  recordEvent,
  sha256,
  signatureOf,
  type ProposalRow,
  type VersionRow,
} from "./service";

const TokenParams = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
type TokenParams = z.infer<typeof TokenParams>;

/** Statuses the customer can see; draft and in-approval versions are internal. */
const VISIBLE = new Set(["sent", "viewed", "signed", "declined"]);

const linkNotFound = () =>
  new HttpError(
    404,
    "LINK_NOT_FOUND",
    "This link is not valid. It may have expired or been replaced by a newer one.",
  );

interface PortalContext {
  t: Tx;
  tenantId: string;
  p: ProposalRow;
  v: VersionRow;
}

/**
 * Resolves a link token (only its hash is stored) to the company and proposal through a narrow
 * security-definer function, then works inside that company's row-level-security context.
 */
async function withPortal<T>(deps: AppDeps, token: string, fn: (c: PortalContext) => Promise<T>): Promise<T> {
  const rows = await deps.database.queryRaw<{ tenant_id: string; proposal_id: string }>(
    "select tenant_id, proposal_id from app_resolve_portal_link($1)",
    [sha256(token)],
  );
  const hit = rows[0];
  if (!hit) throw linkNotFound();
  return withTenant(deps.database, hit.tenant_id, async (t) => {
    const p = await loadProposal(t, hit.proposal_id);
    const v = await currentVersion(t, p);
    if (!VISIBLE.has(v.status)) throw linkNotFound();
    return fn({ t, tenantId: hit.tenant_id, p, v });
  });
}

/** How long a signing code is valid, how many tries it allows, and how many codes a version may get. */
const OTP_TTL_MS = 10 * 60_000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_PER_15_MIN = 3;

/** "dana@example.com" → "d***@example.com": enough for the signer to know where to look. */
export const maskEmail = (email: string) => {
  const [user = "", domain = ""] = email.split("@");
  return `${user.slice(0, 1)}***@${domain}`;
};
const otpHash = (versionId: string, code: string) => sha256(`${versionId}:${code}`);

/** Whether this company asks for a code before signing, and where it would go (Q-08). */
async function otpPolicy(deps: AppDeps, t: Tx, tenantId: string, projectId: string) {
  const settings = await loadCompanySettings(t, tenantId);
  const required = settings.proposals.signatureOtp === "email" && deps.mailer !== null;
  const [row] = await t
    .select({ email: customers.email })
    .from(projects)
    .innerJoin(customers, eq(customers.id, projects.customerId))
    .where(eq(projects.id, projectId));
  return { required, email: row?.email?.trim() || null };
}

const visitor = (req: FastifyRequest) => ({
  ip: req.ip,
  userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null,
});

/** Customer portal (Q-09, Q-10): view, sign or decline a proposal through its share link. */
export function registerPortalRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  definePublicRoute<undefined, TokenParams>(
    app,
    registry,
    {
      method: "GET",
      url: "/v1/portal/:token",
      summary: "The proposal behind a share link (records the view)",
      tag: "Portal",
      params: TokenParams,
    },
    async ({ params, req }) =>
      withPortal(deps, params.token, async ({ t, tenantId, p, v }) => {
        await recordEvent(t, {
          tenantId,
          proposalId: p.id,
          versionId: v.id,
          kind: "viewed",
          ...visitor(req),
          documentSha256: v.htmlSha256,
        });
        let status = v.status;
        if (status === "sent") {
          await t.update(proposalVersions).set({ status: "viewed" }).where(eq(proposalVersions.id, v.id));
          status = "viewed";
        }
        const [tenant] = await t.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, tenantId));
        const sig = await signatureOf(t, v);
        const otp = await otpPolicy(deps, t, tenantId, p.projectId);
        // the company's look on the page around the document (F-01)
        const { branding } = await loadCompanySettings(t, tenantId);
        return {
          companyName: tenant?.name ?? "",
          branding: { accent: branding.accent, logoDataUrl: branding.logoDataUrl ?? null },
          signatureOtp: otp.required ? ("email" as const) : ("off" as const),
          otpTo: otp.required && otp.email ? maskEmail(otp.email) : null,
          number: p.number,
          version: v.version,
          status,
          validUntil: v.validUntil,
          expired: isExpired(v),
          html: withFonts(documentHtml(v, sig)),
          documentSha256: v.htmlSha256,
          signed: sig ? { name: sig.name, at: sig.at } : null,
        };
      }),
  );

  definePublicRoute<PortalSignInput, TokenParams>(
    app,
    registry,
    {
      method: "POST",
      url: "/v1/portal/:token/sign",
      summary: "Accept and sign the proposal (simple electronic signature with an evidence record)",
      tag: "Portal",
      params: TokenParams,
      body: PortalSignInput,
      bodyLimit: 400 * 1024,
      rateLimitPerMinute: 10,
    },
    async ({ params, body, req }) =>
      withPortal(deps, params.token, async ({ t, tenantId, p, v }) => {
        if (!OPEN_FOR_CUSTOMER.includes(v.status as (typeof OPEN_FOR_CUSTOMER)[number])) {
          throw new HttpError(409, "PROPOSAL_CLOSED", "This proposal can no longer be signed.", {
            status: v.status,
          });
        }
        if (isExpired(v)) throw new HttpError(410, "PROPOSAL_EXPIRED", "This proposal has expired.");
        // Q-08: the code sent by email, when the company asks for one
        const otp = await otpPolicy(deps, t, tenantId, p.projectId);
        let otpEvidence: { channel: "email"; to: string; sentAt: string; verifiedAt: string } | null = null;
        if (otp.required) {
          if (!body.otp) throw new HttpError(400, "OTP_REQUIRED", "Enter the code sent by email.");
          const [code] = await t
            .select()
            .from(signatureOtps)
            .where(
              and(
                eq(signatureOtps.versionId, v.id),
                isNull(signatureOtps.verifiedAt),
                gt(signatureOtps.expiresAt, new Date()),
              ),
            )
            .orderBy(desc(signatureOtps.createdAt))
            .limit(1);
          if (!code) throw new HttpError(400, "OTP_EXPIRED", "The code has expired. Ask for a new one.");
          if (code.attempts >= OTP_MAX_ATTEMPTS) {
            throw new HttpError(429, "OTP_LOCKED", "Too many wrong codes. Ask for a new one.");
          }
          if (otpHash(v.id, body.otp) !== code.codeSha256) {
            await t
              .update(signatureOtps)
              .set({ attempts: code.attempts + 1 })
              .where(eq(signatureOtps.id, code.id));
            throw new HttpError(400, "OTP_INVALID", "The code is not correct.", {
              attemptsLeft: OTP_MAX_ATTEMPTS - code.attempts - 1,
            });
          }
          const verifiedAt = new Date();
          await t.update(signatureOtps).set({ verifiedAt }).where(eq(signatureOtps.id, code.id));
          otpEvidence = {
            channel: "email",
            to: maskEmail(code.email),
            sentAt: code.createdAt.toISOString(),
            verifiedAt: verifiedAt.toISOString(),
          };
        }
        // the stored document must still be the one its fingerprint names
        if (sha256(v.html) !== v.htmlSha256) {
          throw new HttpError(500, "DOCUMENT_INTEGRITY", "The document does not match its fingerprint.");
        }
        const signedAt = new Date();
        await t.update(proposalVersions).set({ status: "signed" }).where(eq(proposalVersions.id, v.id));
        await recordEvent(t, {
          tenantId,
          proposalId: p.id,
          versionId: v.id,
          kind: "signed",
          ...visitor(req),
          documentSha256: v.htmlSha256,
          details: {
            name: body.name,
            consent: true,
            ...(otpEvidence ? { otp: otpEvidence } : {}),
            ...(body.signaturePng
              ? { signatureSha256: sha256(body.signaturePng), signaturePng: body.signaturePng }
              : {}),
          },
        });
        await auditSystem(t, tenantId, req.id, "update", "proposal", p.id, {
          status: { from: v.status, to: "signed" },
          signedBy: { from: null, to: body.name },
        });
        // a signed proposal wins the project when the pipeline allows it
        const [project] = await t.select().from(projects).where(eq(projects.id, p.projectId));
        if (project && STAGE_TRANSITIONS[project.stage as ProjectStage].includes("won")) {
          await t.update(projects).set({ stage: "won" }).where(eq(projects.id, project.id));
          await t.insert(activities).values({
            tenantId,
            projectId: project.id,
            kind: "stageChange",
            text: `${project.stage} → won: ${p.number}`,
          });
          await auditSystem(t, tenantId, req.id, "update", "project", project.id, {
            stage: { from: project.stage, to: "won" },
          });
        }
        // the person who made the proposal hears about it (B-10)
        if (deps.mailer && p.createdBy) {
          const [creator] = await t
            .select({ email: users.email })
            .from(users)
            .where(eq(users.id, p.createdBy));
          if (creator) {
            await enqueueMail(
              t,
              tenantId,
              "proposalSigned",
              signedMail(he, {
                to: creator.email,
                signer: body.name,
                number: p.number,
                url: `${deps.mailer.appUrl}/proposals/${p.id}`,
              }),
              null,
            );
          }
        }
        return { status: "signed", signedAt: signedAt.toISOString(), documentSha256: v.htmlSha256 };
      }),
  );

  definePublicRoute<z.input<typeof PortalOtpInput>, TokenParams>(
    app,
    registry,
    {
      method: "POST",
      url: "/v1/portal/:token/otp",
      summary:
        "Send a one-time signing code by email (Q-08): to the customer's address on file, or the one given",
      tag: "Portal",
      params: TokenParams,
      body: PortalOtpInput,
      rateLimitPerMinute: 5,
    },
    async ({ params, body: raw, req }) => {
      const body = PortalOtpInput.parse(raw);
      const out = await withPortal(deps, params.token, async ({ t, tenantId, p, v }) => {
        if (!OPEN_FOR_CUSTOMER.includes(v.status as (typeof OPEN_FOR_CUSTOMER)[number]) || isExpired(v)) {
          throw new HttpError(409, "PROPOSAL_CLOSED", "This proposal can no longer be signed.");
        }
        const otp = await otpPolicy(deps, t, tenantId, p.projectId);
        if (!otp.required || !deps.mailer) {
          throw new HttpError(409, "OTP_OFF", "Signing does not need a code.");
        }
        const to = otp.email ?? body.email;
        if (!to) throw new HttpError(400, "OTP_EMAIL_REQUIRED", "Enter an email address for the code.");
        const recent = await t
          .select({ id: signatureOtps.id })
          .from(signatureOtps)
          .where(
            and(
              eq(signatureOtps.versionId, v.id),
              gt(signatureOtps.createdAt, new Date(Date.now() - 15 * 60_000)),
            ),
          );
        if (recent.length >= OTP_PER_15_MIN) {
          throw new HttpError(
            429,
            "TOO_MANY_CODES",
            "Several codes were sent already. Try again in a few minutes.",
          );
        }
        const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
        const expiresAt = new Date(Date.now() + OTP_TTL_MS);
        await t.insert(signatureOtps).values({
          tenantId,
          versionId: v.id,
          email: to,
          codeSha256: otpHash(v.id, code),
          expiresAt,
        });
        const company = await companyForMail(t, tenantId);
        await enqueueMail(
          t,
          tenantId,
          "signatureOtp",
          otpMail(he, { to, code, company: company.name, number: p.number, replyTo: company.replyTo }),
          null,
        );
        await recordEvent(t, {
          tenantId,
          proposalId: p.id,
          versionId: v.id,
          kind: "otpSent",
          ...visitor(req),
          documentSha256: v.htmlSha256,
          details: { to: maskEmail(to) },
        });
        return { sentTo: maskEmail(to), expiresAt: expiresAt.toISOString() };
      });
      // sent now rather than at the next round of the outbox: the signer is waiting for it
      if (deps.mailer) void deliverOutbox(deps.database, deps.mailer, 5).catch(() => undefined);
      return out;
    },
  );

  definePublicRoute<z.infer<typeof PortalDeclineInput>, TokenParams>(
    app,
    registry,
    {
      method: "POST",
      url: "/v1/portal/:token/decline",
      summary: "Decline the proposal",
      tag: "Portal",
      params: TokenParams,
      body: PortalDeclineInput,
      rateLimitPerMinute: 10,
    },
    async ({ params, body, req }) =>
      withPortal(deps, params.token, async ({ t, tenantId, p, v }) => {
        if (!OPEN_FOR_CUSTOMER.includes(v.status as (typeof OPEN_FOR_CUSTOMER)[number])) {
          throw new HttpError(409, "PROPOSAL_CLOSED", "This proposal can no longer be declined.", {
            status: v.status,
          });
        }
        await t.update(proposalVersions).set({ status: "declined" }).where(eq(proposalVersions.id, v.id));
        await recordEvent(t, {
          tenantId,
          proposalId: p.id,
          versionId: v.id,
          kind: "declined",
          ...visitor(req),
          documentSha256: v.htmlSha256,
          details: body.reason ? { reason: body.reason } : null,
        });
        await auditSystem(t, tenantId, req.id, "update", "proposal", p.id, {
          status: { from: v.status, to: "declined" },
        });
        return { status: "declined" };
      }),
  );

  definePublicRoute<undefined, TokenParams>(
    app,
    registry,
    {
      method: "GET",
      url: "/v1/portal/:token/pdf",
      summary: "The proposal as PDF",
      tag: "Portal",
      params: TokenParams,
      rateLimitPerMinute: 10,
    },
    async ({ params, reply }) => {
      if (!deps.pdf)
        throw new HttpError(503, "PDF_UNAVAILABLE", "PDF rendering is not configured on this server.");
      const { html, file } = await withPortal(deps, params.token, async ({ t, p, v }) => ({
        html: withFonts(documentHtml(v, await signatureOf(t, v))),
        file: `proposal-${p.number}-v${v.version}.pdf`,
      }));
      const pdf = await deps.pdf.render(html);
      reply.type("application/pdf").header("content-disposition", `attachment; filename="${file}"`);
      return pdf;
    },
  );
}
