import type { Team } from "@spark/api-client";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MailboxSection } from "../src/pages/mailbox";
import { EmailForm } from "../src/pages/proposal";
import { TeamSection } from "../src/pages/team";
import { renderWithApp, signedIn, stubApi } from "./render";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const PROPOSAL = "00000000-0000-4000-8000-0000000000c1";
const emptyTeam: Team = { members: [], invitations: [] };

describe("outgoing email", () => {
  beforeEach(signedIn);

  it("emails a proposal link with a note, and checks the address first", async () => {
    const calls = stubApi(() => ({
      status: 201,
      body: {
        id: "l1",
        token: "P".repeat(43),
        path: `/p/${"P".repeat(43)}`,
        expiresAt: "2027-01-10T00:00:00.000Z",
        emailed: true,
      },
    }));
    const onSent = vi.fn(async () => {});
    renderWithApp(<EmailForm proposalId={PROPOSAL} initialEmail="" onSent={onSent} onClose={() => {}} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('כתובת הדוא"ל של הלקוח'), "not-an-address");
    await user.click(screen.getByRole("button", { name: "שליחה" }));
    expect(screen.getByText('כתובת דוא"ל לא תקינה.')).toBeTruthy();
    expect(calls).toHaveLength(0);

    await user.clear(screen.getByLabelText('כתובת הדוא"ל של הלקוח'));
    await user.type(screen.getByLabelText('כתובת הדוא"ל של הלקוח'), "client@example.test");
    await user.type(screen.getByLabelText(/הודעה קצרה ללקוח/), "מצורפת ההצעה המעודכנת");
    await user.click(screen.getByRole("button", { name: "שליחה" }));
    await waitFor(() => expect(onSent).toHaveBeenCalledWith("client@example.test", `/p/${"P".repeat(43)}`));
    expect(calls[0]).toMatchObject({
      method: "POST",
      url: `/api/v1/proposals/${PROPOSAL}/links`,
      body: { email: "client@example.test", note: "מצורפת ההצעה המעודכנת" },
    });
  });

  it("offers to email an invitation only when the deployment sends email", async () => {
    const calls = stubApi((c) => {
      if (c.url.endsWith("/v1/email/status")) return { body: { enabled: true } };
      if (c.method === "POST")
        return {
          status: 201,
          body: {
            invitation: {
              id: "00000000-0000-4000-8000-0000000000b9",
              email: "dana@example.test",
              roles: ["sales"],
              status: "open",
              createdAt: "2026-12-11T00:00:00.000Z",
              expiresAt: "2026-12-18T00:00:00.000Z",
              acceptedAt: null,
            },
            token: "T".repeat(43),
            emailed: true,
          },
        };
      return { body: emptyTeam };
    });
    renderWithApp(<TeamSection isOwner={false} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "הזמנת משתמש" }));
    const dialog = screen.getByRole("dialog");
    const box = (await within(dialog).findByLabelText('לשלוח את ההזמנה גם בדוא"ל')) as HTMLInputElement;
    expect(box.checked).toBe(true);
    await user.type(within(dialog).getByLabelText('דוא"ל'), "dana@example.test");
    await user.click(within(dialog).getByRole("button", { name: "יצירת קישור" }));
    expect(await within(dialog).findByText(/ההזמנה נשלחה אל/)).toBeTruthy();
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual({ email: "dana@example.test", roles: ["sales"], sendEmail: true });
  });

  it("shows the outbox with each message's status, and says so when email is off", async () => {
    const calls = stubApi((c) =>
      c.url.endsWith("/status")
        ? { body: { enabled: true } }
        : {
            body: {
              items: [
                {
                  id: "m1",
                  kind: "proposal-link",
                  to: "client@example.test",
                  subject: "הצעת מחיר P-0001",
                  status: "sent",
                  attempts: 1,
                  lastError: null,
                  createdAt: "2026-12-11T08:00:00.000Z",
                  sentAt: "2026-12-11T08:00:05.000Z",
                },
                {
                  id: "m2",
                  kind: "invitation",
                  to: "bad@example.test",
                  subject: "הזמנה להצטרף",
                  status: "failed",
                  attempts: 5,
                  lastError: "550 mailbox unavailable",
                  createdAt: "2026-12-11T07:00:00.000Z",
                  sentAt: null,
                },
              ],
            },
          },
    );
    renderWithApp(<MailboxSection canView />);
    const table = await screen.findByRole("region", { name: 'טבלה: דוא"ל יוצא' });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(within(rows[0]!).getByText("נשלח")).toBeTruthy();
    expect(within(rows[1]!).getByText("נכשל")).toBeTruthy();
    expect(within(rows[1]!).getByText(/550 mailbox unavailable/)).toBeTruthy();
    expect(calls.map((c) => c.url)).toContain("/api/v1/email/outbox");
    cleanup();

    const off = stubApi(() => ({ body: { enabled: false } }));
    renderWithApp(<MailboxSection canView />);
    expect(await screen.findByText(/השרת לא שולח דוא"ל בהתקנה הזו/)).toBeTruthy();
    expect(off.map((c) => c.url)).not.toContain("/api/v1/email/outbox");
  });
});
