import type { Config } from "./config";
import type { Database } from "./db/database";
import { deliverOutbox, logTransport, smtpTransport, type Mailer } from "./email/mailer";
import { sweepAllTenants } from "./modules/privacy/routes";

export interface Log {
  info(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

/** The mailer the configuration asks for, or null when email is off (B-10). */
export function mailerFrom(config: Config): Mailer | null {
  if (config.MAIL_MODE === "off") return null;
  return {
    from: config.MAIL_FROM!,
    appUrl: config.PUBLIC_APP_URL!.replace(/\/+$/, ""),
    transport:
      config.MAIL_MODE === "smtp"
        ? smtpTransport(config.SMTP_URL!)
        : logTransport((line) => console.warn(JSON.stringify(line))),
  };
}

/**
 * Periodic background work besides jobs: outgoing email every 15 seconds (B-10), and the retention policy
 * once a day, an hour after start-up (H-04). Safe in several processes at once: the outbox is taken with
 * SKIP LOCKED, and the sweep removes the same rows whoever runs it. Returns a function that stops both.
 */
export function startBackground(database: Database, mailer: Mailer | null, log: Log): () => void {
  const timers: NodeJS.Timeout[] = [];
  if (mailer) {
    let busy = false;
    timers.push(
      setInterval(() => {
        if (busy) return;
        busy = true;
        deliverOutbox(database, mailer)
          .then((r) => (r.sent || r.failed ? log.info(r, "email outbox") : undefined))
          .catch((err: Error) => log.error({ err: err.message }, "email outbox failed"))
          .finally(() => (busy = false));
      }, 15_000),
    );
  }
  const sweep = () =>
    sweepAllTenants(database)
      .then((r) => log.info(r, "retention sweep"))
      .catch((err: Error) => log.error({ err: err.message }, "retention sweep failed"));
  timers.push(
    setTimeout(() => {
      void sweep();
      timers.push(setInterval(() => void sweep(), 24 * 3_600_000));
      for (const t of timers) t.unref();
    }, 3_600_000),
  );
  for (const t of timers) t.unref();
  return () => {
    for (const t of timers) clearTimeout(t);
  };
}
