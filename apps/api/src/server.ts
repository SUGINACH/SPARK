import { buildApp } from "./app";
import { mailerFrom, startBackground } from "./background";
import { JobRunner } from "./jobs/runner";
import { devVerifier, oidcVerifier } from "./auth/tokens";
import { loadConfig, oidcAudiences } from "./config";
import { migrate, type Database } from "./db/database";
import { openPostgres } from "./db/postgres";
import { chromiumPdf } from "./modules/proposals/pdf";
import { startTelemetry } from "./telemetry";

async function main(): Promise<void> {
  const config = loadConfig();
  // tracing starts before the app, so every request is in a span (B-11)
  const telemetry = startTelemetry({
    serviceName: config.OTEL_SERVICE_NAME ?? "spark-api",
    endpoint: config.OTEL_EXPORTER_OTLP_ENDPOINT,
    sampleRatio: config.OTEL_TRACES_SAMPLER_ARG,
  });
  let database: Database;
  if (config.DATABASE_URL) {
    database = openPostgres(config.DATABASE_URL, {
      assumeRole: config.DB_ASSUME_ROLE === "true",
      onError: (err) =>
        console.error(JSON.stringify({ level: 50, msg: "database connection error", err: err.message })),
    });
  } else {
    // Local development without PostgreSQL: in-process PGlite (dev dependency).
    const { openPglite } = await import("./db/pglite");
    database = await openPglite(".data/pglite");
  }
  if (config.RUN_MIGRATIONS === "true" || !config.DATABASE_URL) await migrate(database);
  const verifier =
    config.AUTH_MODE === "dev"
      ? devVerifier(config.DEV_AUTH_SECRET!)
      : oidcVerifier({
          issuer: config.OIDC_ISSUER!,
          audience: oidcAudiences(config),
          jwksUrl: config.OIDC_JWKS_URL!,
        });
  // the web app's sign-in through the provider; in dev mode the sign-in screen takes a dev token
  const signIn =
    config.AUTH_MODE === "oidc"
      ? {
          issuer: config.OIDC_ISSUER!,
          clientId: config.OIDC_CLIENT_ID!,
          scope: config.OIDC_SCOPES,
          ...(config.OIDC_CLIENT_SECRET ? { clientSecret: config.OIDC_CLIENT_SECRET } : {}),
          ...(config.PUBLIC_APP_URL ? { appUrl: config.PUBLIC_APP_URL } : {}),
        }
      : null;
  const mailer = mailerFrom(config);
  const jobs = new JobRunner(database, {
    runsJobs: config.JOBS_MODE === "inline",
    concurrency: config.JOB_CONCURRENCY,
  });
  const app = await buildApp({
    database,
    verifier,
    signIn,
    mailer,
    jobs,
    pdf:
      config.PDF_ENABLED === "true"
        ? chromiumPdf({
            concurrency: config.PDF_CONCURRENCY,
            ...(config.PDF_CHROME_PATH ? { executablePath: config.PDF_CHROME_PATH } : {}),
          })
        : null,
    trustProxy: config.TRUST_PROXY === "true",
    sheets: config.SHEETS_TOKEN_KEY ? { key: Buffer.from(config.SHEETS_TOKEN_KEY, "base64") } : null,
    logger: true,
    corsOrigins: config.CORS_ORIGINS.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  });
  const close = async () => {
    await app.close();
    await database.close();
    await telemetry?.shutdown();
    process.exit(0);
  };
  process.on("SIGTERM", close);
  process.on("SIGINT", close);
  await app.listen({ port: config.PORT, host: config.HOST });
  // jobs, outgoing email and the retention sweep run here, or in worker processes (B-07)
  if (config.JOBS_MODE === "inline") {
    startBackground(database, mailer, {
      info: (obj, msg) => app.log.info(obj, msg),
      error: (obj, msg) => app.log.error(obj, msg),
    });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
