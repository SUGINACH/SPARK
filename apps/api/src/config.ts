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
  })
  .superRefine((c, ctx) => {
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
