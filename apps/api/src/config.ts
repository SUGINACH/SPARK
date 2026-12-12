import { z } from "zod";

/** Runtime configuration from the environment, validated at start-up. */
export const Config = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65_535).default(8080),
    HOST: z.string().default("0.0.0.0"),
    /** postgres://… ; when empty in development, a local PGlite database under .data/ is used. */
    DATABASE_URL: z.string().optional(),
    /** Set when the connection role is privileged and must switch to app_user per transaction. */
    DB_ASSUME_ROLE: z.enum(["true", "false"]).default("false"),
    RUN_MIGRATIONS: z.enum(["true", "false"]).default("false"),
    AUTH_MODE: z.enum(["dev", "oidc"]).default("oidc"),
    DEV_AUTH_SECRET: z.string().min(32).optional(),
    OIDC_ISSUER: z.url().optional(),
    /** Accepted token audiences, comma-separated; default: OIDC_CLIENT_ID (the web app's ID tokens). */
    OIDC_AUDIENCE: z.string().optional(),
    OIDC_JWKS_URL: z.url().optional(),
    /** The web app at the identity provider: authorization code with PKCE (F-02). */
    OIDC_CLIENT_ID: z.string().min(1).optional(),
    /** Only for a provider that treats the web app as a confidential client. */
    OIDC_CLIENT_SECRET: z.string().min(1).optional(),
    OIDC_SCOPES: z.string().default("openid email profile"),
    CORS_ORIGINS: z.string().default(""),
    /**
     * Google Sheets sync: 32 random bytes in base64 that seal the sheet's device token in the database
     * (openssl rand -base64 32). Unset: the company cannot connect a sheet.
     */
    SHEETS_TOKEN_KEY: z
      .string()
      .refine((v) => Buffer.from(v, "base64").length === 32, "SHEETS_TOKEN_KEY must be 32 bytes in base64")
      .optional(),
    /** The built web app (apps/web/dist) to serve from this process, for one service that is both (Render). */
    WEB_DIR: z.string().min(1).optional(),
    /**
     * A first company for a new database without a shell to run create-company (Render): created at start-up
     * when the database has no company, and its owner's invitation link is written to the log once.
     */
    BOOTSTRAP_COMPANY_NAME: z.string().trim().min(1).max(200).optional(),
    BOOTSTRAP_OWNER_EMAIL: z.email().optional(),
    /** Chromium for proposal PDFs; empty → the browser installed by `playwright install chromium`. */
    PDF_CHROME_PATH: z.string().optional(),
    /** "false" turns PDF rendering off (PDF endpoints answer 503). */
    PDF_ENABLED: z.enum(["true", "false"]).default("true"),
    /** Documents rendered at the same time by one process; more wait their turn. */
    PDF_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
    /** Behind a load balancer: take the client address from X-Forwarded-For (portal evidence). */
    TRUST_PROXY: z.enum(["true", "false"]).default("false"),
    /**
     * Outgoing email (B-10): "smtp" sends through SMTP_URL; "log" writes each message to the log instead (for
     * development); "off" (the default) sends nothing, and the screens offer copying links instead.
     */
    MAIL_MODE: z.enum(["off", "log", "smtp"]).default("off"),
    /** smtp://user:pass@host:587 or smtps://user:pass@host:465 */
    SMTP_URL: z.string().optional(),
    /** The sender, e.g. "Spark <no-reply@example.com>"; the company's own address is the reply-to. */
    MAIL_FROM: z.string().optional(),
    /** The web app's address, for links in emails, e.g. https://app.example.com */
    PUBLIC_APP_URL: z.url().optional(),
    /**
     * Background work (B-07): "inline" (the default) runs jobs, email delivery and the retention sweep in the
     * server process; "worker" leaves them to separate worker processes (dist/worker.mjs), and the server only
     * adds jobs to the shared queue.
     */
    JOBS_MODE: z.enum(["inline", "worker"]).default("inline"),
    /** Jobs one process runs at the same time, each in its own thread (about one per CPU core). */
    JOB_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(1),
    /** Set by the worker entry point: a worker process does not sign anyone in. */
    SPARK_PROCESS: z.enum(["server", "worker"]).default("server"),
    /** Tracing (B-11): an OTLP/HTTP collector, e.g. http://localhost:4318. Unset: no tracing. */
    OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
    /** The service name on the traces; default spark-api, or spark-worker in a worker. */
    OTEL_SERVICE_NAME: z.string().min(1).max(100).optional(),
    /** Share of new traces kept, 0..1 (a request whose caller sampled it is always kept). */
    OTEL_TRACES_SAMPLER_ARG: z.coerce.number().min(0).max(1).default(1),
  })
  .superRefine((c, ctx) => {
    if (c.MAIL_MODE !== "off" && (!c.MAIL_FROM || !c.PUBLIC_APP_URL)) {
      ctx.addIssue({
        code: "custom",
        message: "MAIL_FROM and PUBLIC_APP_URL are required when MAIL_MODE is not off",
        path: ["MAIL_MODE"],
      });
    }
    if (c.MAIL_MODE === "smtp" && !c.SMTP_URL) {
      ctx.addIssue({
        code: "custom",
        message: "SMTP_URL is required when MAIL_MODE=smtp",
        path: ["SMTP_URL"],
      });
    }
    if (c.NODE_ENV === "production" && !c.DATABASE_URL) {
      ctx.addIssue({
        code: "custom",
        message: "DATABASE_URL is required in production (the in-process database is for development only)",
        path: ["DATABASE_URL"],
      });
    }
    if (c.AUTH_MODE === "dev" && c.NODE_ENV === "production") {
      ctx.addIssue({
        code: "custom",
        message: "AUTH_MODE=dev is not allowed in production",
        path: ["AUTH_MODE"],
      });
    }
    if (c.SPARK_PROCESS === "server" && c.AUTH_MODE === "dev" && !c.DEV_AUTH_SECRET) {
      ctx.addIssue({
        code: "custom",
        message: "DEV_AUTH_SECRET is required in dev auth mode",
        path: ["DEV_AUTH_SECRET"],
      });
    }
    if (
      c.SPARK_PROCESS === "server" &&
      c.AUTH_MODE === "oidc" &&
      (!c.OIDC_ISSUER || !c.OIDC_JWKS_URL || !c.OIDC_CLIENT_ID)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "OIDC_ISSUER, OIDC_JWKS_URL and OIDC_CLIENT_ID are required",
        path: ["AUTH_MODE"],
      });
    }
  });
export type Config = z.infer<typeof Config>;

/** The audiences a token may carry: OIDC_AUDIENCE, or else the web app's client id. */
export const oidcAudiences = (c: Config): string[] =>
  (c.OIDC_AUDIENCE ?? c.OIDC_CLIENT_ID ?? "")
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // on Render the service's own address is known without being typed in
  const parsed = Config.safeParse({ ...env, PUBLIC_APP_URL: env.PUBLIC_APP_URL || env.RENDER_EXTERNAL_URL });
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join("\n")}`);
  }
  return parsed.data;
}
