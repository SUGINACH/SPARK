import type { Team } from "@spark/api-client";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InvitePage } from "../src/pages/invite";
import { TeamSection } from "../src/pages/team";
import { renderRoutes, renderWithApp, signedIn, stubApi } from "./render";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const OWNER = "00000000-0000-4000-8000-0000000000a1";
const SALES = "00000000-0000-4000-8000-0000000000a2";
const ENGINEER = "00000000-0000-4000-8000-0000000000a3";

const team: Team = {
  members: [
    {
      userId: OWNER,
      email: "owner@example.test",
      displayName: "בעלת החברה",
      roles: ["owner"],
      active: true,
      joinedAt: "2026-01-01T00:00:00.000Z",
      disabledAt: null,
      self: false,
      projects: 2,
    },
    {
      userId: SALES,
      email: "sales@example.test",
      displayName: null,
      roles: ["sales"],
      active: true,
      joinedAt: "2026-02-01T00:00:00.000Z",
      disabledAt: null,
      self: false,
      projects: 3,
    },
    {
      userId: ENGINEER,
      email: "eng@example.test",
      displayName: "מהנדס",
      roles: ["engineer"],
      active: true,
      joinedAt: "2026-02-01T00:00:00.000Z",
      disabledAt: null,
      self: true,
      projects: 0,
    },
  ],
  invitations: [
    {
      id: "00000000-0000-4000-8000-0000000000b1",
      email: "new@example.test",
      roles: ["viewer"],
      status: "open",
      createdAt: "2026-12-01T00:00:00.000Z",
      expiresAt: "2026-12-08T00:00:00.000Z",
      acceptedAt: null,
    },
    {
      id: "00000000-0000-4000-8000-0000000000b2",
      email: "old@example.test",
      roles: ["viewer"],
      status: "accepted",
      createdAt: "2026-11-01T00:00:00.000Z",
      expiresAt: "2026-11-08T00:00:00.000Z",
      acceptedAt: "2026-11-02T00:00:00.000Z",
    },
  ],
};

describe("team section", () => {
  beforeEach(signedIn);

  it("lists members and open invitations; an admin cannot act on an owner", async () => {
    stubApi(() => ({ body: team }));
    renderWithApp(<TeamSection isOwner={false} />);
    const table = await screen.findByRole("region", { name: "טבלה: צוות" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    // the owner's row has no actions for an admin
    expect(within(rows[0]!).queryByRole("button")).toBeNull();
    // the signed-in member cannot deactivate themselves
    expect(within(rows[2]!).queryByRole("button", { name: "השבתה" })).toBeNull();
    expect(within(rows[1]!).getByRole("button", { name: "העברת הפרויקטים" })).toBeTruthy();
    const invitations = screen.getByRole("region", { name: "טבלה: הזמנות" });
    // only open invitations are listed
    expect(within(invitations).getAllByRole("row")).toHaveLength(2);
    expect(within(invitations).getByText("new@example.test")).toBeTruthy();
  });

  it("creates an invitation and shows its link once", async () => {
    const calls = stubApi((c) =>
      c.method === "POST"
        ? {
            status: 201,
            body: {
              invitation: { ...team.invitations[0], email: "dana@example.test" },
              token: "T".repeat(43),
            },
          }
        : { body: team },
    );
    renderWithApp(<TeamSection isOwner={false} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "הזמנת משתמש" }));
    const dialog = screen.getByRole("dialog");
    // an admin cannot invite an owner
    expect((within(dialog).getByLabelText("בעלים") as HTMLInputElement).disabled).toBe(true);
    await user.type(within(dialog).getByLabelText('דוא"ל'), "Dana@Example.test");
    await user.click(within(dialog).getByLabelText("מהנדס"));
    await user.click(within(dialog).getByRole("button", { name: "יצירת קישור" }));
    await within(dialog).findByText(`${window.location.origin}/invite/${"T".repeat(43)}`);
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe("/api/v1/invitations");
    expect(post.body).toEqual({ email: "Dana@Example.test", roles: ["sales", "engineer"] });
  });

  it("deactivates a member after confirmation", async () => {
    const calls = stubApi((c) =>
      c.method === "PATCH"
        ? { body: { userId: SALES, roles: ["sales"], active: false, disabledAt: "2026-12-10T00:00:00.000Z" } }
        : { body: team },
    );
    renderWithApp(<TeamSection isOwner={true} />);
    const user = userEvent.setup();
    const table = await screen.findByRole("region", { name: "טבלה: צוות" });
    await user.click(within(within(table).getAllByRole("row")[2]!).getByRole("button", { name: "השבתה" }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "השבתה" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PATCH")).toBe(true));
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.url).toBe(`/api/v1/members/${SALES}`);
    expect(patch.body).toEqual({ active: false });
  });
});

describe("joining by invitation", () => {
  const preview = {
    status: "open",
    company: "חברה לדוגמה",
    email: "dana@example.test",
    roles: ["engineer"],
    expiresAt: "2026-12-17T00:00:00.000Z",
  };

  it("asks the person to sign in first, then shows the offer and joins the company", async () => {
    const calls = stubApi((c) =>
      c.url.endsWith("/accept")
        ? {
            body: {
              tenantId: "00000000-0000-4000-8000-0000000000c1",
              company: "חברה לדוגמה",
              roles: ["engineer"],
              alreadyMember: false,
            },
          }
        : c.url === "/api/v1/auth/config"
          ? { body: { mode: "dev" } }
          : { body: preview },
    );
    const { router } = renderRoutes(
      [
        { path: "/invite/:token", element: <InvitePage /> },
        { path: "/", element: <p>הבית</p> },
      ],
      `/invite/${"I".repeat(43)}`,
    );
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("אסימון כניסה"), "identity-token");
    await user.click(screen.getByRole("button", { name: "כניסה" }));
    await screen.findByText(/חברה לדוגמה מזמינה אותך להצטרף בתפקיד: מהנדס/);
    // before joining there is no company to name in the request
    const previewCall = calls.find((c) => c.url.endsWith("/preview"))!;
    expect(previewCall.headers["x-tenant-id"]).toBeUndefined();
    expect(previewCall.headers.authorization).toBe("Bearer identity-token");
    await user.click(screen.getByRole("button", { name: "הצטרפות" }));
    await screen.findByText("הבית");
    expect(router.state.location.pathname).toBe("/");
    expect(JSON.parse(sessionStorage.getItem("spark.session")!)).toEqual({
      token: "identity-token",
      tenantId: "00000000-0000-4000-8000-0000000000c1",
    });
  });

  it("explains a link that can no longer be used", async () => {
    sessionStorage.setItem("spark.session", JSON.stringify({ token: "identity-token", tenantId: "" }));
    stubApi(() => ({ body: { ...preview, status: "expired" } }));
    renderRoutes([{ path: "/invite/:token", element: <InvitePage /> }], `/invite/${"I".repeat(43)}`);
    await screen.findByText("תוקף ההזמנה פג. אפשר לבקש הזמנה חדשה ממי ששלח אותה.");
    expect(screen.queryByRole("button", { name: "הצטרפות" })).toBeNull();
  });
});
