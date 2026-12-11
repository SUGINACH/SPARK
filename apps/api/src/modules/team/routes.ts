import {
  INVITATION_DAYS,
  InvitationInput,
  InvitationToken,
  MemberPatch,
  MemberTransfer,
  Role,
} from "@spark/domain";
import { createTranslator } from "@spark/i18n";
import { and, asc, desc, eq, isNull, ne, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { audit } from "../../audit/audit";
import { companyForMail } from "../../email/company";
import { enqueueMail } from "../../email/mailer";
import { invitationMail } from "../../email/templates";
import type { Tx } from "../../db/database";
import { invitations, memberships, projects, users } from "../../db/schema";
import { HttpError, notFound } from "../../http/errors";
import {
  defineIdentityRoute,
  IdParams,
  routeFactory,
  type AppDeps,
  type Principal,
  type RouteRegistry,
} from "../../http/route";
import { sha256 } from "../../util/hash";

const he = createTranslator("he");

/**
 * The team (IAM-06): members and their roles, invitations by link, immediate deactivation and handing a
 * member's projects to a colleague; and the companies a signed-in person belongs to (IAM-04).
 */

const UserParams = z.object({ userId: z.uuid() });

type InvitationRow = typeof invitations.$inferSelect;
type MembershipRow = typeof memberships.$inferSelect;

export type InvitationStatus = "open" | "accepted" | "revoked" | "expired";

function invitationStatus(r: InvitationRow, now = new Date()): InvitationStatus {
  if (r.acceptedAt) return "accepted";
  if (r.revokedAt) return "revoked";
  if (r.expiresAt <= now) return "expired";
  return "open";
}

function invitationDto(r: InvitationRow) {
  return {
    id: r.id,
    email: r.email,
    roles: r.roles,
    status: invitationStatus(r),
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
    acceptedAt: r.acceptedAt?.toISOString() ?? null,
  };
}

const roleList = (roles: string[]): Role[] => roles.filter((r): r is Role => Role.safeParse(r).success);

/** Member changes are serialised per company, so two of them cannot leave it without an owner. */
async function lockMembers(t: Tx, tenantId: string): Promise<void> {
  await t.execute(sql`select pg_advisory_xact_lock(hashtext(${`members:${tenantId}`}))`);
}

async function loadMember(t: Tx, userId: string): Promise<MembershipRow> {
  const [m] = await t.select().from(memberships).where(eq(memberships.userId, userId));
  if (!m) throw notFound("Member");
  return m;
}

/** Only an owner may touch an owner, or make someone one. */
function checkOwnerRule(principal: Principal, touchesOwner: boolean): void {
  if (touchesOwner && !principal.roles.includes("owner")) {
    throw new HttpError(403, "OWNER_ONLY", "Only an owner can change an owner or make someone an owner.");
  }
}

/** The ids of the company's active members (an owner of a project must be one). */
export async function isActiveMember(t: Tx, userId: string): Promise<boolean> {
  const [m] = await t
    .select({ id: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.userId, userId), isNull(memberships.disabledAt)));
  return !!m;
}

export function registerTeamRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "GET",
      url: "/v1/members",
      summary: "Active members of the company, to assign work to (names and emails only)",
      tag: "Team",
      permission: "projects:read",
    },
    async ({ tx }) =>
      tx(async (t) => {
        const rows = await t
          .select({ id: users.id, email: users.email, displayName: users.displayName })
          .from(memberships)
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(isNull(memberships.disabledAt))
          .orderBy(asc(users.displayName), asc(users.email));
        return { items: rows.map((r) => ({ userId: r.id, email: r.email, displayName: r.displayName })) };
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/team",
      summary: "Members (with roles and status) and invitations of the company",
      tag: "Team",
      permission: "users:manage",
    },
    async ({ principal, tx }) =>
      tx(async (t) => {
        const rows = await t
          .select({ m: memberships, u: users })
          .from(memberships)
          .innerJoin(users, eq(users.id, memberships.userId))
          .orderBy(asc(users.displayName), asc(users.email));
        const owned = await t
          .select({ owner: projects.ownerUserId, n: sql<number>`count(*)::int` })
          .from(projects)
          .where(sql`${projects.ownerUserId} is not null`)
          .groupBy(projects.ownerUserId);
        const count = new Map(owned.map((o) => [o.owner, o.n]));
        const inv = await t.select().from(invitations).orderBy(desc(invitations.createdAt)).limit(100);
        return {
          members: rows.map(({ m, u }) => ({
            userId: u.id,
            email: u.email,
            displayName: u.displayName,
            roles: roleList(m.roles),
            active: m.disabledAt === null,
            joinedAt: m.createdAt.toISOString(),
            disabledAt: m.disabledAt?.toISOString() ?? null,
            self: u.id === principal.userId,
            projects: count.get(u.id) ?? 0,
          })),
          invitations: inv.map(invitationDto),
        };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/invitations",
      summary: "Invite someone by email; the answer holds the link's token, shown once",
      tag: "Team",
      permission: "users:manage",
      body: InvitationInput,
      successStatus: 201,
    },
    async ({ body, principal, req, tx }) =>
      tx(async (t) => {
        checkOwnerRule(principal, body.roles.includes("owner"));
        const [member] = await t
          .select({ id: users.id })
          .from(memberships)
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(and(sql`lower(${users.email}) = ${body.email}`, isNull(memberships.disabledAt)))
          .limit(1);
        if (member)
          throw new HttpError(409, "ALREADY_MEMBER", "Someone with this email is already a member.");
        // a new invitation replaces an open one for the same email: one live link per person
        const replaced = await t
          .update(invitations)
          .set({ revokedAt: new Date() })
          .where(
            and(
              eq(invitations.email, body.email),
              isNull(invitations.acceptedAt),
              isNull(invitations.revokedAt),
              sql`${invitations.expiresAt} > now()`,
            ),
          )
          .returning({ id: invitations.id });
        const token = randomBytes(32).toString("base64url");
        const [row] = await t
          .insert(invitations)
          .values({
            tenantId: principal.tenantId,
            email: body.email,
            roles: body.roles,
            tokenSha256: sha256(token),
            invitedBy: principal.userId,
            expiresAt: new Date(Date.now() + INVITATION_DAYS * 24 * 3600 * 1000),
          })
          .returning();
        let emailed = false;
        if (body.sendEmail) {
          if (!deps.mailer) throw new HttpError(409, "MAIL_OFF", "This deployment does not send email.");
          const company = await companyForMail(t, principal.tenantId);
          const [inviter] = await t
            .select({ name: users.displayName })
            .from(users)
            .where(eq(users.id, principal.userId));
          await enqueueMail(
            t,
            principal.tenantId,
            "invitation",
            invitationMail(he, {
              to: body.email,
              company: company.name,
              inviter: inviter?.name ?? null,
              url: `${deps.mailer.appUrl}/invite/${token}`,
              expiresAt: row!.expiresAt.toISOString(),
              replyTo: company.replyTo,
            }),
            principal.userId,
          );
          emailed = true;
        }
        await audit(t, principal, req.id, "create", "invitation", row!.id, {
          email: { from: null, to: body.email },
          roles: { from: null, to: body.roles },
          ...(replaced.length > 0 ? { replaces: { from: null, to: replaced.map((r) => r.id) } } : {}),
          ...(emailed ? { emailed: { from: null, to: true } } : {}),
        });
        return { invitation: invitationDto(row!), token, emailed };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/invitations/:id/revoke",
      summary: "Revoke an invitation that was not used yet",
      tag: "Team",
      permission: "users:manage",
      params: IdParams,
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        const [r] = await t.select().from(invitations).where(eq(invitations.id, params.id));
        if (!r) throw notFound("Invitation");
        checkOwnerRule(principal, r.roles.includes("owner"));
        const status = invitationStatus(r);
        if (status === "accepted")
          throw new HttpError(409, "INVITATION_USED", "The invitation was already used.");
        if (status === "revoked") return invitationDto(r);
        const [row] = await t
          .update(invitations)
          .set({ revokedAt: new Date() })
          .where(eq(invitations.id, r.id))
          .returning();
        await audit(t, principal, req.id, "revoke", "invitation", r.id, {
          status: { from: status, to: "revoked" },
        });
        return invitationDto(row!);
      }),
  );

  route(
    {
      method: "PATCH",
      url: "/v1/members/:userId",
      summary: "Change a member's roles, or deactivate (immediately) and reactivate them",
      tag: "Team",
      permission: "users:manage",
      params: UserParams,
      body: MemberPatch,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        await lockMembers(t, principal.tenantId);
        const m = await loadMember(t, params.userId);
        const wasActive = m.disabledAt === null;
        const nextRoles = body.roles ?? roleList(m.roles);
        const nextActive = body.active ?? wasActive;
        checkOwnerRule(principal, m.roles.includes("owner") || nextRoles.includes("owner"));
        if (params.userId === principal.userId && !nextActive) {
          throw new HttpError(409, "CANNOT_DISABLE_SELF", "You cannot deactivate yourself.");
        }
        const losesOwner =
          m.roles.includes("owner") && wasActive && (!nextActive || !nextRoles.includes("owner"));
        if (losesOwner) {
          const [others] = await t
            .select({ n: sql<number>`count(*)::int` })
            .from(memberships)
            .where(
              and(
                isNull(memberships.disabledAt),
                sql`'owner' = any(${memberships.roles})`,
                ne(memberships.userId, params.userId),
              ),
            );
          if (others!.n === 0) {
            throw new HttpError(409, "LAST_OWNER", "The company must keep at least one active owner.");
          }
        }
        const [row] = await t
          .update(memberships)
          .set({
            roles: nextRoles,
            disabledAt: nextActive ? null : (m.disabledAt ?? new Date()),
            disabledBy: nextActive ? null : (m.disabledBy ?? principal.userId),
          })
          .where(eq(memberships.userId, params.userId))
          .returning();
        const changes: Record<string, unknown> = {};
        if (JSON.stringify(roleList(m.roles)) !== JSON.stringify(nextRoles)) {
          changes.roles = { from: roleList(m.roles), to: nextRoles };
        }
        if (wasActive !== nextActive) changes.active = { from: wasActive, to: nextActive };
        if (Object.keys(changes).length > 0) {
          await audit(t, principal, req.id, "update", "membership", params.userId, changes);
        }
        return {
          userId: row!.userId,
          roles: roleList(row!.roles),
          active: row!.disabledAt === null,
          disabledAt: row!.disabledAt?.toISOString() ?? null,
        };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/members/:userId/transfer",
      summary: "Hand every project a member is responsible for to another active member",
      tag: "Team",
      permission: "users:manage",
      params: UserParams,
      body: MemberTransfer,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        await loadMember(t, params.userId);
        if (body.toUserId === params.userId) {
          throw new HttpError(400, "SAME_MEMBER", "Choose another member to hand the projects to.");
        }
        if (!(await isActiveMember(t, body.toUserId))) {
          throw new HttpError(400, "NOT_ACTIVE_MEMBER", "The projects can go only to an active member.");
        }
        const moved = await t
          .update(projects)
          .set({ ownerUserId: body.toUserId })
          .where(eq(projects.ownerUserId, params.userId))
          .returning({ id: projects.id });
        await audit(t, principal, req.id, "transfer", "membership", params.userId, {
          projects: { from: moved.length, to: 0 },
          toUserId: { from: null, to: body.toUserId },
        });
        return { projects: moved.length };
      }),
  );

  // ---- the signed-in person, before a company is chosen ----

  defineIdentityRoute(
    app,
    deps,
    registry,
    {
      method: "GET",
      url: "/v1/me/companies",
      summary: "The companies the signed-in person is an active member of",
      tag: "Identity",
      // the app asks on every page load, and an office is often one address for many people: the API's
      // general limit, not the stricter one of the routes that take a token from a link
      rateLimitPerMinute: 600,
    },
    async ({ identity }) => {
      const rows = await deps.database.queryRaw<{ tenant_id: string; name: string; roles: string[] }>(
        "select tenant_id, name, roles from app_identity_companies($1)",
        [identity.subject],
      );
      return { items: rows.map((r) => ({ tenantId: r.tenant_id, name: r.name, roles: roleList(r.roles) })) };
    },
  );

  defineIdentityRoute(
    app,
    deps,
    registry,
    {
      method: "POST",
      url: "/v1/invitations/preview",
      summary: "What an invitation link offers: the company, the email it is for, the roles",
      tag: "Identity",
      body: InvitationToken,
    },
    async ({ body }) => {
      const [r] = await deps.database.queryRaw<{
        status: string;
        company: string | null;
        email: string | null;
        roles: string[] | null;
        expires_at: Date | string | null;
      }>("select * from app_preview_invitation($1)", [sha256(body.token)]);
      if (!r || r.status === "not_found") {
        throw new HttpError(404, "INVITATION_NOT_FOUND", "The invitation link is not valid.");
      }
      return {
        status: r.status,
        company: r.company,
        email: r.email,
        roles: roleList(r.roles ?? []),
        expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
      };
    },
  );

  defineIdentityRoute(
    app,
    deps,
    registry,
    {
      method: "POST",
      url: "/v1/invitations/accept",
      summary: "Join the company of an invitation, as the signed-in person (the verified email must match)",
      tag: "Identity",
      body: InvitationToken,
      rateLimitPerMinute: 10,
    },
    async ({ body, identity }) => {
      if (!identity.email) {
        throw new HttpError(403, "EMAIL_REQUIRED", "Your sign-in does not include an email address.");
      }
      if (identity.emailVerified === false) {
        throw new HttpError(403, "EMAIL_NOT_VERIFIED", "Your email address is not verified.");
      }
      const [r] = await deps.database.queryRaw<{
        status: string;
        tenant_id: string | null;
        company: string | null;
        user_id: string | null;
        roles: string[] | null;
      }>("select * from app_accept_invitation($1, $2, $3, $4)", [
        sha256(body.token),
        identity.subject,
        identity.email.toLowerCase(),
        identity.name ?? null,
      ]);
      switch (r?.status) {
        case "accepted":
        case "already_member":
          return {
            tenantId: r.tenant_id,
            company: r.company,
            roles: roleList(r.roles ?? []),
            alreadyMember: r.status === "already_member",
          };
        case "revoked":
          throw new HttpError(410, "INVITATION_REVOKED", "The invitation was revoked.");
        case "used":
          throw new HttpError(409, "INVITATION_USED", "The invitation was already used.");
        case "expired":
          throw new HttpError(410, "INVITATION_EXPIRED", "The invitation has expired.");
        case "email_mismatch":
          throw new HttpError(
            403,
            "INVITATION_EMAIL_MISMATCH",
            "The invitation is for another email address than the one you signed in with.",
          );
        default:
          throw new HttpError(404, "INVITATION_NOT_FOUND", "The invitation link is not valid.");
      }
    },
  );
}
