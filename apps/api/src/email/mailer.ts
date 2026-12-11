import { sql } from "drizzle-orm";
import { createTransport } from "nodemailer";
import type { Database, Tx } from "../db/database";
import { emailOutbox } from "../db/schema";
import { traced } from "../telemetry";

/**
 * Outgoing email (B-10). Messages are written to an outbox in the same transaction as the change that sends
 * them (a share link, an invitation, a signature), and a background sender delivers them with retries, so a
 * mail server that is down never fails a request or loses a message.
 */

export interface MailMessage {
  to: string;
  replyTo?: string | null;
  subject: string;
  html: string;
  text: string;
}

/** Delivers one message; throws on failure. */
export interface MailTransport {
  send(from: string, message: MailMessage): Promise<void>;
}

export interface Mailer {
  /** The sender address on every message. */
  from: string;
  /** The web app's address, for absolute links. */
  appUrl: string;
  transport: MailTransport;
}

export function smtpTransport(url: string): MailTransport {
  const t = createTransport(url);
  return {
    async send(from, m) {
      await t.sendMail({
        from,
        to: m.to,
        ...(m.replyTo ? { replyTo: m.replyTo } : {}),
        subject: m.subject,
        html: m.html,
        text: m.text,
      });
    },
  };
}

/** Development: each message goes to the log instead of a mail server. */
export function logTransport(log: (line: Record<string, unknown>) => void): MailTransport {
  return {
    async send(from, m) {
      log({ msg: "email (not sent: MAIL_MODE=log)", from, to: m.to, subject: m.subject, text: m.text });
    },
  };
}

/** Tests: messages are kept in memory; `fail` makes the next sends throw. */
export function memoryTransport(): MailTransport & { sent: MailMessage[]; fail: number } {
  const box = {
    sent: [] as MailMessage[],
    fail: 0,
    async send(_from: string, m: MailMessage) {
      if (box.fail > 0) {
        box.fail--;
        throw new Error("mail server unavailable");
      }
      box.sent.push(m);
    },
  };
  return box;
}

/** Puts a message in the company's outbox (inside the caller's transaction). */
export async function enqueueMail(
  t: Tx,
  tenantId: string,
  kind: string,
  message: MailMessage,
  createdBy: string | null,
): Promise<string> {
  const [row] = await t
    .insert(emailOutbox)
    .values({
      tenantId,
      kind,
      toAddress: message.to,
      replyTo: message.replyTo ?? null,
      subject: message.subject,
      html: message.html,
      textBody: message.text,
      status: "queued",
      attempts: 0,
      nextAttemptAt: new Date(),
      createdBy,
    })
    .returning({ id: emailOutbox.id });
  return row!.id;
}

const MAX_ATTEMPTS = 5;

function rowsOf<T>(result: unknown): T[] {
  return (result as { rows?: T[] }).rows ?? (result as T[]);
}

/**
 * Sends what is due in every company's outbox: each message is taken by one sender only, and a failure is
 * retried later (after 1, 4, 9, 16 minutes) until it fails for good after five attempts.
 */
export async function deliverOutbox(
  database: Database,
  mailer: Mailer,
  batch = 20,
): Promise<{ sent: number; failed: number }> {
  const claimed = await database.db.transaction(async (t) => {
    if (database.assumeRole) await t.execute(sql`set local role app_user`);
    return rowsOf<{
      id: string;
      to_address: string;
      reply_to: string | null;
      subject: string;
      html: string;
      text_body: string;
    }>(await t.execute(sql`select * from app_outbox_claim(${batch})`));
  });
  let sent = 0;
  let failed = 0;
  for (const m of claimed) {
    let error: string | null = null;
    try {
      await traced("email.send", { "spark.outbox_id": m.id }, () =>
        mailer.transport.send(mailer.from, {
          to: m.to_address,
          replyTo: m.reply_to,
          subject: m.subject,
          html: m.html,
          text: m.text_body,
        }),
      );
      sent++;
    } catch (e) {
      error = (e as Error).message.slice(0, 500) || "send failed";
      failed++;
    }
    await database.db.transaction(async (t) => {
      if (database.assumeRole) await t.execute(sql`set local role app_user`);
      await t.execute(sql`select app_outbox_done(${m.id}::uuid, ${error}, ${MAX_ATTEMPTS})`);
    });
  }
  return { sent, failed };
}
