import type { Translator } from "@spark/i18n";
import type { MailMessage } from "./mailer";

/** The messages the system sends (B-10): short, right to left, with one link and a plain-text copy. */

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const plain = (s: string) => s.replace(/[⁦-⁩]/g, "");

function layout(o: {
  heading: string;
  lines: string[];
  action: string;
  url: string;
  footer: string;
  accent?: string;
}) {
  const accent = o.accent && /^#[0-9a-fA-F]{6}$/.test(o.accent) ? o.accent : "#1f5f8b";
  const html =
    `<!doctype html><html lang="he" dir="rtl"><body style="margin:0;background:#f4f5f7">` +
    `<div dir="rtl" style="max-width:560px;margin:0 auto;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#1d2330;line-height:1.6">` +
    `<h1 style="font-size:20px;margin:0 0 16px">${esc(plain(o.heading))}</h1>` +
    o.lines.map((l) => `<p style="margin:0 0 12px">${esc(plain(l))}</p>`).join("") +
    `<p style="margin:24px 0"><a href="${esc(o.url)}" style="background:${accent};color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block">${esc(plain(o.action))}</a></p>` +
    `<p style="margin:0 0 12px;font-size:13px;color:#555">${esc(plain(o.url))}</p>` +
    `<p style="margin:24px 0 0;font-size:12px;color:#777">${esc(plain(o.footer))}</p>` +
    `</div></body></html>`;
  const text = [
    plain(o.heading),
    "",
    ...o.lines.map(plain),
    "",
    `${plain(o.action)}: ${o.url}`,
    "",
    plain(o.footer),
  ].join("\n");
  return { html, text };
}

export function invitationMail(
  t: Translator,
  o: {
    to: string;
    company: string;
    inviter: string | null;
    url: string;
    expiresAt: string;
    replyTo: string | null;
  },
): MailMessage {
  const body = layout({
    heading: t.t("mail.invite.heading", { company: o.company }),
    lines: [
      o.inviter
        ? t.t("mail.invite.byWho", { name: o.inviter, company: o.company })
        : t.t("mail.invite.lead", { company: o.company }),
      t.t("mail.invite.expires", { date: t.date(o.expiresAt) }),
    ],
    action: t.t("mail.invite.action"),
    url: o.url,
    footer: t.t("mail.invite.footer"),
  });
  return {
    to: o.to,
    replyTo: o.replyTo,
    subject: plain(t.t("mail.invite.subject", { company: o.company })),
    ...body,
  };
}

export function proposalLinkMail(
  t: Translator,
  o: {
    to: string;
    company: string;
    number: string;
    url: string;
    validUntil: string;
    note: string | null;
    replyTo: string | null;
    accent?: string;
  },
): MailMessage {
  const body = layout({
    heading: t.t("mail.proposal.heading", { company: o.company }),
    lines: [
      t.t("mail.proposal.lead", { number: o.number, company: o.company }),
      ...(o.note ? [o.note] : []),
      t.t("mail.proposal.valid", { date: t.date(o.validUntil) }),
    ],
    action: t.t("mail.proposal.action"),
    url: o.url,
    footer: t.t("mail.proposal.footer", { company: o.company }),
    ...(o.accent ? { accent: o.accent } : {}),
  });
  return {
    to: o.to,
    replyTo: o.replyTo,
    subject: plain(t.t("mail.proposal.subject", { number: o.number, company: o.company })),
    ...body,
  };
}

export function signedMail(
  t: Translator,
  o: { to: string; signer: string; number: string; url: string },
): MailMessage {
  const body = layout({
    heading: t.t("mail.signed.heading", { number: o.number }),
    lines: [t.t("mail.signed.lead", { name: o.signer, number: o.number })],
    action: t.t("mail.signed.action"),
    url: o.url,
    footer: t.t("mail.signed.footer"),
  });
  return {
    to: o.to,
    replyTo: null,
    subject: plain(t.t("mail.signed.subject", { number: o.number })),
    ...body,
  };
}

/** To the customer: a link to the form that asks for consumption data and files (Q-09). */
export function intakeMail(
  t: Translator,
  o: {
    to: string;
    company: string;
    customer: string;
    url: string;
    expiresAt: string;
    note: string | null;
    replyTo: string | null;
    accent?: string;
  },
): MailMessage {
  const body = layout({
    heading: t.t("mail.intake.heading", { company: o.company }),
    lines: [
      t.t("mail.intake.lead", { company: o.company, customer: o.customer }),
      ...(o.note ? [o.note] : []),
      t.t("mail.intake.valid", { date: t.date(o.expiresAt) }),
    ],
    action: t.t("mail.intake.action"),
    url: o.url,
    footer: t.t("mail.intake.footer", { company: o.company }),
    ...(o.accent ? { accent: o.accent } : {}),
  });
  return {
    to: o.to,
    replyTo: o.replyTo,
    subject: plain(t.t("mail.intake.subject", { company: o.company })),
    ...body,
  };
}

/** To the person who sent the form's link: the customer sent it. */
export function intakeSubmittedMail(
  t: Translator,
  o: { to: string; customer: string; reference: string; url: string },
): MailMessage {
  const body = layout({
    heading: t.t("mail.intakeSent.heading", { customer: o.customer }),
    lines: [t.t("mail.intakeSent.lead", { customer: o.customer, reference: o.reference })],
    action: t.t("mail.intakeSent.action"),
    url: o.url,
    footer: t.t("mail.signed.footer"),
  });
  return {
    to: o.to,
    replyTo: null,
    subject: plain(t.t("mail.intakeSent.subject", { customer: o.customer })),
    ...body,
  };
}

/** The one-time code that confirms the signer (Q-08): no link, the code in large type, valid ten minutes. */
export function otpMail(
  t: Translator,
  o: { to: string; code: string; company: string; number: string; replyTo: string | null },
): MailMessage {
  const heading = t.t("mail.otp.heading", { number: o.number });
  const lead = t.t("mail.otp.lead", { company: o.company, number: o.number });
  const note = t.t("mail.otp.note");
  const html =
    `<!doctype html><html lang="he" dir="rtl"><body style="margin:0;background:#f4f5f7">` +
    `<div dir="rtl" style="max-width:560px;margin:0 auto;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#1d2330;line-height:1.6">` +
    `<h1 style="font-size:20px;margin:0 0 16px">${esc(plain(heading))}</h1>` +
    `<p style="margin:0 0 12px">${esc(plain(lead))}</p>` +
    `<p dir="ltr" style="margin:24px 0;font-size:32px;letter-spacing:8px;font-weight:bold;text-align:center">${esc(o.code)}</p>` +
    `<p style="margin:0 0 12px;font-size:13px;color:#555">${esc(plain(note))}</p>` +
    `</div></body></html>`;
  const text = [plain(heading), "", plain(lead), "", o.code, "", plain(note)].join("\n");
  return {
    to: o.to,
    replyTo: o.replyTo,
    subject: plain(t.t("mail.otp.subject", { number: o.number })),
    html,
    text,
  };
}
