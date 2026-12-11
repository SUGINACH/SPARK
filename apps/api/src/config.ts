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
    OIDC_AUDIENCE: z.string().optional(),
    OIDC_JWKS_URL: z.url().optional(),
    CORS_ORIGINS: z.string().default(""),
    /** Chromium for proposal PDFs; empty → the browser installed by `playwright install chromium`. */
    PDF_CHROME_PATH: z.string().optional(),
    /** "false" turns PDF rendering off (PDF endpoints answer 503). */
    PDF_ENABLED: z.enum(["true", "false"]).default("true"),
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
    if (c.AUTH_MODE === "dev" && !c.DEV_AUTH_SECRET) {
      ctx.addIssue({
        code: "custom",
        message: "DEV_AUTH_SECRET is required in dev auth mode",
        path: ["DEV_AUTH_SECRET"],
      });
    }
    if (c.AUTH_MODE === "oidc" && (!c.OIDC_ISSUER || !c.OIDC_AUDIENCE || !c.OIDC_JWKS_URL)) {
      ctx.addIssue({
        code: "custom",
        message: "OIDC_ISSUER, OIDC_AUDIENCE and OIDC_JWKS_URL are required",
        path: ["AUTH_MODE"],
      });
    }
    if (c.NODE_ENV === "production" && !c.DATABASE_URL) {
      ctx.addIssue({
        code: "custom",
        message: "DATABASE_URL is required in production",
        path: ["DATABASE_URL"],
      });
    }
  });
export type Config = z.infer<typeof Config>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Config.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join("\n")}`);
  }
  return parsed.data;
}
