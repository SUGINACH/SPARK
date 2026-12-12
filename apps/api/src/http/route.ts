import type { SheetsOptions } from "../modules/sheets/client";
import type { SignInOptions } from "../modules/auth/routes";
import { hasPermission, Role, type Permission } from "@spark/domain";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Identity, TokenVerifier } from "../auth/tokens";
import type { PdfRenderer } from "../modules/proposals/pdf";
import { withTenant, type Database, type Tx } from "../db/database";
import { inRequestSpan, traced } from "../telemetry";
import type { Mailer } from "../email/mailer";
import type { JobRunner } from "../jobs/runner";
import { forbidden, HttpError, unauthorized } from "./errors";

/**
 * Route registration with Zod validation, authentication, tenant resolution, permission checks and an
 * OpenAPI entry (B-09), in one place so no route can skip them.
 */

export interface Principal {
  userId: string;
  tenantId: string;
  roles: Role[];
  subject: string;
}

export interface AppDeps {
  database: Database;
  verifier: TokenVerifier;
  /** PDF rendering; null when no browser is available (PDF endpoints answer 503). */
  pdf: PdfRenderer | null;
  /** Background jobs (B-07). */
  jobs: JobRunner;
  /** Outgoing email (B-10); null when the deployment sends none. */
  mailer: Mailer | null;
  /** The web app's sign-in through the identity provider (F-02); null in dev mode. */
  signIn: SignInOptions | null;
  /** Google Sheets sync; null when the installation has no key to seal its tokens. */
  sheets: SheetsOptions | null;
}

export interface HandlerContext<B, Q, P> {
  req: FastifyRequest;
  reply: FastifyReply;
  principal: Principal;
  body: B;
  query: Q;
  params: P;
  /** Runs `fn` in a transaction bound to the principal's tenant (row-level security). */
  tx<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
}

export interface RouteSpec<B, Q, P> {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  summary: string;
  tag: string;
  permission?: Permission;
  body?: z.ZodType<B>;
  query?: z.ZodType<Q>;
  params?: z.ZodType<P>;
  response?: z.ZodType;
  successStatus?: number;
  bodyLimit?: number;
}

export interface OpenApiOperation {
  method: string;
  path: string;
  summary: string;
  tag: string;
  permission?: Permission;
  body?: unknown;
  query?: unknown;
  params?: unknown;
  response?: unknown;
  successStatus: number;
  /** No bearer token or company header: authorised by a token in the path (customer portal). */
  public?: boolean;
  /** A bearer token but no company header: the signed-in person before they choose a company. */
  identityOnly?: boolean;
}

export class RouteRegistry {
  readonly operations: OpenApiOperation[] = [];
}

function parseOrThrow<T>(schema: z.ZodType<T> | undefined, data: unknown, where: string): T {
  if (!schema) return undefined as T;
  const r = schema.safeParse(data);
  if (!r.success) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      `Invalid ${where}.`,
      r.error.issues.map((i) => ({ path: i.path.join("."), code: i.code, message: i.message })),
    );
  }
  return r.data;
}

const TenantHeader = z.uuid();

async function verifyIdentity(req: FastifyRequest, deps: AppDeps): Promise<Identity> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) throw unauthorized();
  try {
    return await deps.verifier.verify(header.slice(7));
  } catch {
    throw unauthorized("Invalid or expired token.");
  }
}

async function authenticate(req: FastifyRequest, deps: AppDeps): Promise<Principal> {
  const identity = await verifyIdentity(req, deps);
  const tenant = TenantHeader.safeParse(req.headers["x-tenant-id"]);
  if (!tenant.success)
    throw new HttpError(400, "TENANT_REQUIRED", "The X-Tenant-Id header (company id) is required.");
  const rows = await deps.database.queryRaw<{ user_id: string; roles: string[] }>(
    "select user_id, roles from app_resolve_membership($1, $2)",
    [identity.subject, tenant.data],
  );
  const m = rows[0];
  if (!m) throw forbidden("You are not a member of this company.");
  return {
    userId: m.user_id,
    tenantId: tenant.data,
    roles: m.roles.filter((r): r is Role => Role.safeParse(r).success),
    subject: identity.subject,
  };
}

export function defineRoute<B = undefined, Q = undefined, P = undefined>(
  app: FastifyInstance,
  deps: AppDeps,
  registry: RouteRegistry,
  spec: RouteSpec<B, Q, P>,
  handler: (ctx: HandlerContext<B, Q, P>) => Promise<unknown>,
): void {
  registry.operations.push({
    method: spec.method.toLowerCase(),
    path: spec.url.replace(/:(\w+)/g, "{$1}"),
    summary: spec.summary,
    tag: spec.tag,
    ...(spec.permission ? { permission: spec.permission } : {}),
    ...(spec.body ? { body: z.toJSONSchema(spec.body, { io: "input", unrepresentable: "any" }) } : {}),
    ...(spec.query ? { query: z.toJSONSchema(spec.query, { io: "input", unrepresentable: "any" }) } : {}),
    ...(spec.params ? { params: z.toJSONSchema(spec.params, { io: "input", unrepresentable: "any" }) } : {}),
    ...(spec.response ? { response: z.toJSONSchema(spec.response, { unrepresentable: "any" }) } : {}),
    successStatus: spec.successStatus ?? 200,
  });
  app.route({
    method: spec.method,
    url: spec.url,
    ...(spec.bodyLimit ? { bodyLimit: spec.bodyLimit } : {}),
    handler: async (req, reply) =>
      inRequestSpan(req, spec.url, async () => {
        const principal = await authenticate(req, deps);
        if (spec.permission && !hasPermission(principal.roles, spec.permission)) throw forbidden();
        const ctx: HandlerContext<B, Q, P> = {
          req,
          reply,
          principal,
          body: parseOrThrow(spec.body, req.body, "request body"),
          query: parseOrThrow(spec.query, req.query, "query"),
          params: parseOrThrow(spec.params, req.params, "path parameters"),
          tx: (fn) =>
            traced("db.transaction", { "db.system.name": "postgresql" }, () =>
              withTenant(deps.database, principal.tenantId, fn),
            ),
        };
        const result = await handler(ctx);
        reply.code(spec.successStatus ?? 200);
        return result ?? null;
      }),
  });
}

export type RouteFn = <B = undefined, Q = undefined, P = undefined>(
  spec: RouteSpec<B, Q, P>,
  handler: (ctx: HandlerContext<B, Q, P>) => Promise<unknown>,
) => void;

/** Binds defineRoute to an app, its dependencies and the OpenAPI registry. */
export function routeFactory(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): RouteFn {
  return (spec, handler) => defineRoute(app, deps, registry, spec, handler);
}

export const IdParams = z.object({ id: z.uuid() });

export interface PublicContext<B, P> {
  req: FastifyRequest;
  reply: FastifyReply;
  body: B;
  params: P;
}

/**
 * A route without a signed-in user (the customer portal). The handler must authorise the request itself,
 * e.g. by resolving a link token; requests are rate-limited per address more strictly than the API.
 */
export function definePublicRoute<B = undefined, P = undefined>(
  app: FastifyInstance,
  registry: RouteRegistry,
  spec: Omit<RouteSpec<B, undefined, P>, "permission" | "query"> & { rateLimitPerMinute?: number },
  handler: (ctx: PublicContext<B, P>) => Promise<unknown>,
): void {
  registry.operations.push({
    method: spec.method.toLowerCase(),
    path: spec.url.replace(/:(\w+)/g, "{$1}"),
    summary: spec.summary,
    tag: spec.tag,
    ...(spec.body ? { body: z.toJSONSchema(spec.body, { io: "input", unrepresentable: "any" }) } : {}),
    ...(spec.params ? { params: z.toJSONSchema(spec.params, { io: "input", unrepresentable: "any" }) } : {}),
    successStatus: spec.successStatus ?? 200,
    public: true,
  });
  app.route({
    method: spec.method,
    url: spec.url,
    ...(spec.bodyLimit ? { bodyLimit: spec.bodyLimit } : {}),
    config: { rateLimit: { max: spec.rateLimitPerMinute ?? 60, timeWindow: "1 minute" } },
    handler: async (req, reply) =>
      inRequestSpan(req, spec.url, async () => {
        const result = await handler({
          req,
          reply,
          body: parseOrThrow(spec.body, req.body, "request body"),
          params: parseOrThrow(spec.params, req.params, "path parameters"),
        });
        reply.code(spec.successStatus ?? 200);
        return result ?? null;
      }),
  });
}

export interface IdentityContext<B, P> {
  req: FastifyRequest;
  reply: FastifyReply;
  identity: Identity;
  body: B;
  params: P;
}

/**
 * A route for the signed-in person before a company is chosen (their companies, joining by invitation):
 * a verified bearer token, no company header and no membership. The handler reaches company data only
 * through the database functions made for it. Rate-limited like the portal.
 */
export function defineIdentityRoute<B = undefined, P = undefined>(
  app: FastifyInstance,
  deps: AppDeps,
  registry: RouteRegistry,
  spec: Omit<RouteSpec<B, undefined, P>, "permission" | "query"> & { rateLimitPerMinute?: number },
  handler: (ctx: IdentityContext<B, P>) => Promise<unknown>,
): void {
  registry.operations.push({
    method: spec.method.toLowerCase(),
    path: spec.url.replace(/:(\w+)/g, "{$1}"),
    summary: spec.summary,
    tag: spec.tag,
    ...(spec.body ? { body: z.toJSONSchema(spec.body, { io: "input", unrepresentable: "any" }) } : {}),
    ...(spec.params ? { params: z.toJSONSchema(spec.params, { io: "input", unrepresentable: "any" }) } : {}),
    successStatus: spec.successStatus ?? 200,
    identityOnly: true,
  });
  app.route({
    method: spec.method,
    url: spec.url,
    config: { rateLimit: { max: spec.rateLimitPerMinute ?? 30, timeWindow: "1 minute" } },
    handler: async (req, reply) =>
      inRequestSpan(req, spec.url, async () => {
        const identity = await verifyIdentity(req, deps);
        const result = await handler({
          req,
          reply,
          identity,
          body: parseOrThrow(spec.body, req.body, "request body"),
          params: parseOrThrow(spec.params, req.params, "path parameters"),
        });
        reply.code(spec.successStatus ?? 200);
        return result ?? null;
      }),
  });
}
