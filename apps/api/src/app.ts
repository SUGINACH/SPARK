import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { hasPermission, Permission } from "@spark/domain";
import { EngineError, ENGINE_VERSION } from "@spark/engine";
import { RegulationLookupError } from "@spark/regulation";
import Fastify, { type FastifyInstance, type onSendAsyncHookHandler } from "fastify";
import { randomUUID } from "node:crypto";
import type { TokenVerifier } from "./auth/tokens";
import type { Database } from "./db/database";
import { HttpError } from "./http/errors";
import { RouteRegistry, routeFactory, type AppDeps } from "./http/route";
import { buildOpenApi } from "./http/openapi";
import { endRequestSpan, traceIds } from "./telemetry";
import { registerAuditRoutes } from "./modules/audit/routes";
import { registerAuthRoutes, type SignInOptions } from "./modules/auth/routes";
import { registerImageRoutes } from "./modules/images/routes";
import { registerCustomerRoutes } from "./modules/customers/routes";
import { registerDesignRoutes } from "./modules/designs/routes";
import { registerEngineRoutes } from "./modules/engine/routes";
import { registerLoadProfileRoutes } from "./modules/load-profiles/routes";
import { registerLoadEstimateRoutes } from "./modules/load-estimates/routes";
import { registerFileRoutes } from "./modules/files/routes";
import { registerIntakeRoutes } from "./modules/intake/routes";
import { registerSearchRoutes } from "./modules/search/routes";
import { registerAccessibilityRoutes } from "./modules/accessibility/routes";
import { registerPortalRoutes } from "./modules/proposals/portal";
import { registerCatalogImportRoutes } from "./modules/catalog/import-routes";
import { registerCatalogRoutes } from "./modules/catalog/routes";
import { registerExportRoutes } from "./modules/exports/routes";
import { registerTeamRoutes } from "./modules/team/routes";
import type { PdfRenderer } from "./modules/proposals/pdf";
import { registerProposalRoutes } from "./modules/proposals/routes";
import { registerProjectRoutes } from "./modules/projects/routes";
import { registerRegulationRoutes } from "./modules/regulation/routes";
import { registerSettingsRoutes } from "./modules/settings/routes";
import { registerSizingRoutes } from "./modules/sizing/routes";
import { registerWizardRoutes } from "./modules/wizard/routes";
import { registerTemplateRoutes } from "./modules/templates/routes";
import { registerPrivacyRoutes } from "./modules/privacy/routes";
import { registerEmailRoutes } from "./modules/email/routes";
import type { Mailer } from "./email/mailer";
import { JobRunner } from "./jobs/runner";
import type { SheetsOptions } from "./modules/sheets/client";
import { registerSheetRoutes } from "./modules/sheets/routes";
import { serveWebApp } from "./desktop/static";

export interface AppOptions {
  database: Database;
  verifier: TokenVerifier;
  corsOrigins?: string[];
  logger?: boolean;
  rateLimitPerMinute?: number;
  /** PDF rendering for proposals; omitted or null → PDF endpoints answer 503. */
  pdf?: PdfRenderer | null;
  /** Trust X-Forwarded-For from the load balancer (the portal records the signer's address). */
  trustProxy?: boolean;
  /** Background jobs; by default a runner in worker threads of this process. */
  jobs?: JobRunner;
  /** Outgoing email (B-10); none by default. */
  mailer?: Mailer | null;
  /** The web app's sign-in through the identity provider (F-02); none (dev mode) by default. */
  signIn?: SignInOptions | null;
  /** Google Sheets sync (the key that seals tokens); off by default. */
  sheets?: SheetsOptions | null;
  /**
   * The web app's built files, served from the same address with the API under /api (the Windows app,
   * which has no web server in front of the API). Unset: the API alone.
   */
  webDir?: string;
  /**
   * For the tests: a check of every answer against the API's own document (E-01), given that document. It
   * runs after the answer is serialised, so it sees exactly what a client would get.
   */
  checkResponses?: (openapi: Record<string, unknown>) => onSendAsyncHookHandler<unknown>;
}

const ENGINE_STATUS: Record<string, number> = {
  INVALID_INPUT: 400,
  AMBIGUOUS_NUMBER_FORMAT: 422,
  UNRECOGNISED_FILE: 422,
  NO_DATA: 422,
  MISSING_PARAMETER: 422,
  TARIFF_OUT_OF_RANGE: 422,
  UNSUPPORTED_TIMEZONE: 422,
};

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger
      ? {
          level: "info",
          // Never log credentials or request bodies (customer data, NFR-10).
          redact: ["req.headers.authorization", "req.headers.cookie"],
          // log lines written inside a request carry its trace (B-11)
          mixin: traceIds,
        }
      : false,
    genReqId: (req) => {
      const given = req.headers["x-request-id"];
      return typeof given === "string" && /^[\w-]{8,64}$/.test(given) ? given : randomUUID();
    },
    bodyLimit: 1024 * 1024,
    trustProxy: options.trustProxy ?? false,
    // with the web app on the same address, the web app's calls to /api/... reach the API's own paths
    ...(options.webDir
      ? { rewriteUrl: (req: { url?: string }) => (req.url ?? "/").replace(/^\/api(?=\/)/, "") }
      : {}),
  });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, { origin: options.corsOrigins ?? false, credentials: false });
  await app.register(rateLimit, { max: options.rateLimitPerMinute ?? 600, timeWindow: "1 minute" });

  app.addHook("onSend", async (req, reply) => {
    reply.header("x-request-id", req.id);
  });
  // the request's trace span (B-11) ends with the response, or when the client goes away
  app.addHook("onResponse", async (req, reply) => endRequestSpan(req, reply.statusCode));
  app.addHook("onRequestAbort", async (req) => endRequestSpan(req, 499));

  app.setErrorHandler((error, req, reply) => {
    if (error instanceof HttpError) {
      return reply.code(error.status).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      });
    }
    if (error instanceof EngineError) {
      return reply.code(ENGINE_STATUS[error.code] ?? 422).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      });
    }
    if (error instanceof RegulationLookupError) {
      return reply.code(422).send({
        error: {
          code: `REGULATION_${error.code}`,
          message: error.message,
          details: { family: error.family, date: error.date },
        },
      });
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({
        error: {
          code: (error as { code?: string }).code ?? "BAD_REQUEST",
          message: (error as Error).message,
        },
      });
    }
    req.log.error({ err: error }, "unhandled error");
    return reply
      .code(500)
      .send({ error: { code: "INTERNAL", message: "Unexpected error. Reference: " + req.id } });
  });

  const deps: AppDeps = {
    database: options.database,
    verifier: options.verifier,
    pdf: options.pdf ?? null,
    jobs: options.jobs ?? new JobRunner(options.database),
    mailer: options.mailer ?? null,
    signIn: options.signIn ?? null,
    sheets: options.sheets ?? null,
  };
  app.addHook("onClose", async () => {
    await deps.jobs.close();
    await deps.pdf?.close();
  });
  const registry = new RouteRegistry();

  app.get("/health", async () => ({ status: "ok", engineVersion: ENGINE_VERSION }));

  const route = routeFactory(app, deps, registry);
  route(
    { method: "GET", url: "/v1/me", summary: "The signed-in user, company and roles", tag: "Identity" },
    async ({ principal }) => ({
      ...principal,
      // what the interface may offer; the server still checks every request
      permissions: Permission.options.filter((p) => hasPermission(principal.roles, p)),
    }),
  );

  registerAuthRoutes(app, deps, registry);
  registerCustomerRoutes(app, deps, registry);
  registerProjectRoutes(app, deps, registry);
  registerAuditRoutes(app, deps, registry);
  registerRegulationRoutes(app, deps, registry);
  registerEngineRoutes(app, deps, registry);
  registerSettingsRoutes(app, deps, registry);
  registerDesignRoutes(app, deps, registry);
  registerLoadProfileRoutes(app, deps, registry);
  registerLoadEstimateRoutes(app, deps, registry);
  registerFileRoutes(app, deps, registry);
  registerIntakeRoutes(app, deps, registry);
  registerSearchRoutes(app, deps, registry);
  registerAccessibilityRoutes(app, deps, registry);
  registerProposalRoutes(app, deps, registry);
  registerPortalRoutes(app, deps, registry);
  registerTeamRoutes(app, deps, registry);
  registerExportRoutes(app, deps, registry);
  registerCatalogRoutes(app, deps, registry);
  registerCatalogImportRoutes(app, deps, registry);
  registerImageRoutes(app, deps, registry);
  registerSheetRoutes(app, deps, registry);
  if (options.webDir) serveWebApp(app, options.webDir);
  registerSizingRoutes(app, deps, registry);
  registerWizardRoutes(app, deps, registry);
  registerTemplateRoutes(app, deps, registry);
  registerPrivacyRoutes(app, deps, registry);
  registerEmailRoutes(app, deps, registry);

  const openapi = buildOpenApi(registry);
  app.get("/openapi.json", async () => openapi);
  if (options.checkResponses) app.addHook("onSend", options.checkResponses(openapi));
  return app;
}
