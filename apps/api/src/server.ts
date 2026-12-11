import { buildApp } from "./app";
import { devVerifier, oidcVerifier } from "./auth/tokens";
import { loadConfig } from "./config";
import { migrate, type Database } from "./db/database";
import { openPostgres } from "./db/postgres";
import { deliverOutbox, logTransport, smtpTransport } from "./email/mailer";
import { sweepAllTenants } from "./modules/privacy/routes";
import { chromiumPdf } from "./modules/proposals/pdf";

async function main(): Promise<void> {
  const config = loadConfig();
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
          audience: config.OIDC_AUDIENCE!,
          jwksUrl: config.OIDC_JWKS_URL!,
        });
  const mailer =
    config.MAIL_MODE === "off"
      ? null
      : {
          from: config.MAIL_FROM!,
          appUrl: config.PUBLIC_APP_URL!.replace(/\/+$/, ""),
          transport:
            config.MAIL_MODE === "smtp"
              ? smtpTransport(config.SMTP_URL!)
              : logTransport((line) => console.warn(JSON.stringify(line))),
        };
  const app = await buildApp({
    database,
    verifier,
    mailer,
    pdf:
      config.PDF_ENABLED === "true"
        ? chromiumPdf(config.PDF_CHROME_PATH ? { executablePath: config.PDF_CHROME_PATH } : {})
        : null,
    trustProxy: config.TRUST_PROXY === "true",
    logger: true,
    corsOrigins: config.CORS_ORIGINS.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  });
  const close = async () => {
    await app.close();
    await database.close();
    process.exit(0);
  };
  process.on("SIGTERM", close);
  process.on("SIGINT", close);
  await app.listen({ port: config.PORT, host: config.HOST });
  // outgoing email (B-10): the outbox is delivered every 15 seconds
  if (mailer) {
    let busy = false;
    setInterval(() => {
      if (busy) return;
      busy = true;
      deliverOutbox(database, mailer)
        .then((r) => (r.sent || r.failed ? app.log.info(r, "email outbox") : undefined))
        .catch((err: Error) => app.log.error({ err: err.message }, "email outbox failed"))
        .finally(() => (busy = false));
    }, 15_000).unref();
  }
  // the retention policy (H-04) runs once a day, starting an hour after start-up
  const sweep = () =>
    sweepAllTenants(database)
      .then((r) => app.log.info(r, "retention sweep"))
      .catch((err: Error) => app.log.error({ err: err.message }, "retention sweep failed"));
  setTimeout(() => {
    void sweep();
    setInterval(() => void sweep(), 24 * 3_600_000).unref();
  }, 3_600_000).unref();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
