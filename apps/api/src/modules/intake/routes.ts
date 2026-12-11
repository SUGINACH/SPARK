import {
  FileUploadInput,
  IntakeDraftInput,
  IntakeLinkInput,
  IntakeSubmission,
  MAX_INTAKE_FILES,
  type LoadEstimateData,
} from "@spark/domain";
import { createTranslator } from "@spark/i18n";
import { and, asc, count, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { audit, auditSystem } from "../../audit/audit";
import { withTenant, type Tx } from "../../db/database";
import { activities, customers, files, intakeLinks, loadEstimates, projects, users } from "../../db/schema";
import { companyForMail } from "../../email/company";
import { enqueueMail } from "../../email/mailer";
import { intakeMail, intakeSubmittedMail } from "../../email/templates";
import { FILE_COLUMNS, fileDto, putFile, readThumbnail, readUpload } from "../../files/store";
import { HttpError, notFound } from "../../http/errors";
import {
  definePublicRoute,
  IdParams,
  routeFactory,
  type AppDeps,
  type RouteRegistry,
} from "../../http/route";
import { sha256 } from "../../util/hash";
import { loadProjectContext } from "../designs/routes";

const he = createTranslator("he");
const TokenParams = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
type TokenParams = z.infer<typeof TokenParams>;
const TokenFileParams = TokenParams.extend({ fileId: z.uuid() });
type TokenFileParams = z.infer<typeof TokenFileParams>;
type LinkRow = typeof intakeLinks.$inferSelect;
type Status = "open" | "submitted" | "expired" | "revoked";

const statusOf = (l: LinkRow, now = new Date()): Status =>
  l.revokedAt ? "revoked" : l.submittedAt ? "submitted" : l.expiresAt <= now ? "expired" : "open";
const reference = (id: string) => id.slice(0, 8).toUpperCase();
const linkNotFound = () =>
  new HttpError(404, "LINK_NOT_FOUND", "This link is not valid. It may have expired or been cancelled.");
const notOpen = (s: Status) =>
  new HttpError(
    409,
    s === "submitted" ? "ALREADY_SUBMITTED" : "LINK_CLOSED",
    "The form can no longer be changed.",
  );

function linkDto(l: LinkRow, fileCount: number) {
  return {
    id: l.id,
    status: statusOf(l),
    reference: reference(l.id),
    createdAt: l.createdAt.toISOString(),
    expiresAt: l.expiresAt.toISOString(),
    submittedAt: l.submittedAt?.toISOString() ?? null,
    submission: (l.submission as Record<string, unknown> | null) ?? null,
    files: fileCount,
  };
}

/** The data form behind a token: only its hash is stored. Revoked links are not found at all. */
async function withIntake<T>(
  deps: AppDeps,
  token: string,
  fn: (c: { t: Tx; tenantId: string; link: LinkRow; status: Status }) => Promise<T>,
): Promise<T> {
  const rows = await deps.database.queryRaw<{ tenant_id: string; link_id: string }>(
    "select tenant_id, link_id from app_resolve_intake_link($1)",
    [sha256(token)],
  );
  const hit = rows[0];
  if (!hit) throw linkNotFound();
  return withTenant(deps.database, hit.tenant_id, async (t) => {
    const [link] = await t.select().from(intakeLinks).where(eq(intakeLinks.id, hit.link_id));
    if (!link || link.revokedAt) throw linkNotFound();
    return fn({ t, tenantId: hit.tenant_id, link, status: statusOf(link) });
  });
}

/** The customer's data form (Q-09, POR-01..POR-07): a link per project, answered without signing in. */
export function registerIntakeRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const route = routeFactory(app, deps, registry);

  route(
    {
      method: "POST",
      url: "/v1/projects/:id/intake-links",
      summary: "A link to a form where the customer gives consumption data and files (optionally emailed)",
      tag: "Data form",
      permission: "projects:write",
      params: IdParams,
      body: IntakeLinkInput,
      successStatus: 201,
    },
    async ({ params, body, principal, req, tx }) =>
      tx(async (t) => {
        const { project, customer } = await loadProjectContext(t, params.id);
        if (body.email && !deps.mailer) {
          throw new HttpError(409, "MAIL_OFF", "This deployment does not send email; copy the link instead.");
        }
        const token = randomBytes(32).toString("base64url");
        const expiresAt = new Date(Date.now() + body.days * 86_400_000);
        const [row] = await t
          .insert(intakeLinks)
          .values({
            tenantId: principal.tenantId,
            projectId: project.id,
            tokenSha256: sha256(token),
            createdBy: principal.userId,
            expiresAt,
          })
          .returning();
        await audit(t, principal, req.id, "create", "intake_link", row!.id, {
          expiresAt: { from: null, to: expiresAt.toISOString() },
        });
        let emailed = false;
        if (body.email && deps.mailer) {
          const company = await companyForMail(t, principal.tenantId);
          await enqueueMail(
            t,
            principal.tenantId,
            "intakeLink",
            intakeMail(he, {
              to: body.email,
              company: company.name,
              customer: customer.name,
              url: `${deps.mailer.appUrl}/d/${token}`,
              expiresAt: expiresAt.toISOString().slice(0, 10),
              note: body.note ?? null,
              replyTo: company.replyTo,
              ...(company.accent ? { accent: company.accent } : {}),
            }),
            principal.userId,
          );
          emailed = true;
        }
        return { ...linkDto(row!, 0), token, path: `/d/${token}`, emailed };
      }),
  );

  route(
    {
      method: "GET",
      url: "/v1/projects/:id/intake-links",
      summary: "Data-form links of a project, with what each customer sent",
      tag: "Data form",
      permission: "projects:read",
      params: IdParams,
    },
    async ({ params, tx }) =>
      tx(async (t) => {
        await loadProjectContext(t, params.id);
        const rows = await t
          .select()
          .from(intakeLinks)
          .where(eq(intakeLinks.projectId, params.id))
          .orderBy(desc(intakeLinks.createdAt));
        const counts = await t
          .select({ link: files.intakeLinkId, n: count() })
          .from(files)
          .where(eq(files.projectId, params.id))
          .groupBy(files.intakeLinkId);
        const n = new Map(counts.map((c) => [c.link, Number(c.n)]));
        return { items: rows.map((l) => linkDto(l, n.get(l.id) ?? 0)) };
      }),
  );

  route(
    {
      method: "POST",
      url: "/v1/intake-links/:id/revoke",
      summary: "Cancel a data-form link: it stops working at once",
      tag: "Data form",
      permission: "projects:write",
      params: IdParams,
    },
    async ({ params, principal, req, tx }) =>
      tx(async (t) => {
        const [l] = await t.select().from(intakeLinks).where(eq(intakeLinks.id, params.id));
        if (!l) throw notFound("Data-form link");
        if (!l.revokedAt) {
          await t.update(intakeLinks).set({ revokedAt: new Date() }).where(eq(intakeLinks.id, l.id));
          await audit(t, principal, req.id, "revoke", "intake_link", l.id, null);
        }
        return { id: l.id, status: "revoked" as const };
      }),
  );

  // ---- the customer's side: no sign-in, the token is the key ----

  definePublicRoute<undefined, TokenParams>(
    app,
    registry,
    {
      method: "GET",
      url: "/v1/intake/:token",
      summary: "The data form behind a link: the company, the saved draft and the files sent so far",
      tag: "Data form",
      params: TokenParams,
    },
    async ({ params }) =>
      withIntake(deps, params.token, async ({ t, tenantId, link, status }) => {
        const company = await companyForMail(t, tenantId);
        const [p] = await t
          .select({ title: projects.title, customerName: customers.name })
          .from(projects)
          .innerJoin(customers, eq(customers.id, projects.customerId))
          .where(eq(projects.id, link.projectId));
        const open = status === "open";
        const sent = open
          ? await t
              .select(FILE_COLUMNS)
              .from(files)
              .where(and(eq(files.intakeLinkId, link.id)))
              .orderBy(asc(files.createdAt))
          : [];
        return {
          status,
          reference: reference(link.id),
          company: { name: company.name, accent: company.accent ?? null, logoDataUrl: company.logoDataUrl },
          customerName: p?.customerName ?? "",
          projectTitle: p?.title ?? "",
          expiresAt: link.expiresAt.toISOString(),
          submittedAt: link.submittedAt?.toISOString() ?? null,
          // after the form is sent or closed, what was typed is not shown again
          draft: open ? (link.draft as Record<string, unknown>) : {},
          files: sent
            .map(fileDto)
            .map(({ id, name, sizeBytes, createdAt }) => ({ id, name, sizeBytes, createdAt })),
          maxFiles: MAX_INTAKE_FILES,
        };
      }),
  );

  definePublicRoute<z.infer<typeof IntakeDraftInput>, TokenParams>(
    app,
    registry,
    {
      method: "PUT",
      url: "/v1/intake/:token/draft",
      summary: "Save the form as it is, to come back to it later (POR-06)",
      tag: "Data form",
      params: TokenParams,
      body: IntakeDraftInput,
      bodyLimit: 256 * 1024,
      rateLimitPerMinute: 30,
    },
    async ({ params, body }) =>
      withIntake(deps, params.token, async ({ t, link, status }) => {
        if (status !== "open") throw notOpen(status);
        await t.update(intakeLinks).set({ draft: body.draft }).where(eq(intakeLinks.id, link.id));
        return { saved: true };
      }),
  );

  definePublicRoute<FileUploadInput, TokenParams>(
    app,
    registry,
    {
      method: "POST",
      url: "/v1/intake/:token/files",
      summary: "Add a file to the form: an IEC meter export, a bill, or a photo of one (POR-05)",
      tag: "Data form",
      params: TokenParams,
      body: FileUploadInput,
      successStatus: 201,
      bodyLimit: 15 * 1024 * 1024,
      rateLimitPerMinute: 20,
    },
    async ({ params, body, req }) => {
      const { bytes, type } = readUpload(body.name, body.base64);
      const thumbnail = readThumbnail(body.thumbnail, type);
      return withIntake(deps, params.token, async ({ t, tenantId, link, status }) => {
        if (status !== "open") throw notOpen(status);
        const [{ n } = { n: 0 }] = await t
          .select({ n: count() })
          .from(files)
          .where(eq(files.intakeLinkId, link.id));
        if (Number(n) >= MAX_INTAKE_FILES) {
          throw new HttpError(409, "TOO_MANY_FILES", `A form can hold up to ${MAX_INTAKE_FILES} files.`);
        }
        const dto = await putFile(
          t,
          {
            tenantId,
            projectId: link.projectId,
            name: body.name,
            origin: "portal",
            intakeLinkId: link.id,
            createdBy: null,
          },
          bytes,
          type,
          thumbnail,
        );
        await auditSystem(t, tenantId, req.id, "create", "file", dto.id, {
          name: { from: null, to: dto.name },
          via: { from: null, to: "intake" },
        });
        return { id: dto.id, name: dto.name, sizeBytes: dto.sizeBytes, createdAt: dto.createdAt };
      });
    },
  );

  definePublicRoute<undefined, TokenFileParams>(
    app,
    registry,
    {
      method: "DELETE",
      url: "/v1/intake/:token/files/:fileId",
      summary: "Remove a file the customer added, before the form is sent",
      tag: "Data form",
      params: TokenFileParams,
      successStatus: 204,
      rateLimitPerMinute: 30,
    },
    async ({ params }) =>
      withIntake(deps, params.token, async ({ t, link, status }) => {
        if (status !== "open") throw notOpen(status);
        const gone = await t
          .delete(files)
          .where(and(eq(files.id, params.fileId), eq(files.intakeLinkId, link.id)))
          .returning({ id: files.id });
        if (gone.length === 0) throw notFound("File");
        return undefined;
      }),
  );

  definePublicRoute<z.input<typeof IntakeSubmission>, TokenParams>(
    app,
    registry,
    {
      method: "POST",
      url: "/v1/intake/:token/submit",
      summary: "Send the form: its inventory and bills become estimates on the project (POR-06, POR-07)",
      tag: "Data form",
      params: TokenParams,
      body: IntakeSubmission,
      bodyLimit: 512 * 1024,
      rateLimitPerMinute: 10,
    },
    async ({ params, body: raw, req }) => {
      const body = IntakeSubmission.parse(raw);
      return withIntake(deps, params.token, async ({ t, tenantId, link, status }) => {
        if (status !== "open") throw notOpen(status);
        if (body.bills.length > 0 && !body.propertyType) {
          throw new HttpError(400, "PROPERTY_TYPE_REQUIRED", "Bills need the property type.");
        }
        const ref = reference(link.id);
        const created: string[] = [];
        const estimate = async (name: string, data: LoadEstimateData) => {
          const [row] = await t
            .insert(loadEstimates)
            .values({ tenantId, projectId: link.projectId, name, kind: data.kind, data, origin: "portal" })
            .returning({ id: loadEstimates.id });
          created.push(row!.id);
        };
        if (body.devices.length > 0) {
          await estimate(he.t("intake.inventoryName", { ref }), {
            kind: "inventory",
            devices: body.devices,
            diversity: 1,
          });
        }
        if (body.bills.length > 0 && body.propertyType && body.bills.some((b) => b.kwh > 0)) {
          await estimate(he.t("intake.billsName", { ref }), {
            kind: "bills",
            propertyType: body.propertyType,
            periods: body.bills,
          });
        }
        const now = new Date();
        const { consent: _consent, ...submission } = body;
        await t
          .update(intakeLinks)
          .set({
            submission: { ...submission, estimates: created },
            submittedAt: now,
            consentAt: now,
            consentIp: req.ip,
          })
          .where(eq(intakeLinks.id, link.id));
        await t.insert(activities).values({
          tenantId,
          projectId: link.projectId,
          kind: "note",
          text: he.t("intake.activity", { ref }),
        });
        await auditSystem(t, tenantId, req.id, "submit", "intake_link", link.id, {
          estimates: { from: null, to: created.length },
        });
        // the person who sent the link hears about it (B-10)
        if (deps.mailer && link.createdBy) {
          const [creator] = await t
            .select({ email: users.email })
            .from(users)
            .where(eq(users.id, link.createdBy));
          const [p] = await t
            .select({ customerName: customers.name })
            .from(projects)
            .innerJoin(customers, eq(customers.id, projects.customerId))
            .where(eq(projects.id, link.projectId));
          if (creator) {
            await enqueueMail(
              t,
              tenantId,
              "intakeSubmitted",
              intakeSubmittedMail(he, {
                to: creator.email,
                customer: p?.customerName ?? "",
                reference: ref,
                url: `${deps.mailer.appUrl}/projects/${link.projectId}`,
              }),
              null,
            );
          }
        }
        return { status: "submitted" as const, reference: ref, submittedAt: now.toISOString() };
      });
    },
  );
}
