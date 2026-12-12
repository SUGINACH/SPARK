import type { SheetConnection, SheetSyncSummary } from "@spark/api-client";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SheetSection } from "../src/pages/sheet-connection";
import { renderWithApp, signedIn, stubApi, type Call } from "./render";

beforeEach(signedIn);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const URL = "https://script.google.com/macros/s/AKfyTEST-1/exec";
const summary: SheetSyncSummary = {
  at: "2026-12-12T17:00:00.000Z",
  pulled: { customers: { created: 2, updated: 0 }, projects: { created: 3, updated: 1 } },
  pushed: {
    customers: { created: 0, updated: 1, deleted: 0 },
    settings: { created: 1, updated: 0, deleted: 0 },
  },
  notes: 5,
  conflicts: [{ table: "customers", id: "c", kept: "sheet" }],
  skipped: [{ table: "items", id: "i", code: "specs_incomplete", detail: "specs.mpptCount, specs.phases" }],
  deletedInSheet: 0,
};
const connected: Extract<SheetConnection, { connected: true }> = {
  available: true,
  connected: true,
  url: URL,
  username: "איש-מכירות",
  defaultCustomerKind: "nonProfit",
  defaultVatReclaim: false,
  lastPullAt: "2026-12-12T17:00:00.000Z",
  lastSync: summary,
  syncing: false,
  connectedAt: "2026-12-12T16:00:00.000Z",
};

function stub(
  state: { connection: SheetConnection },
  answer?: (c: Call) => { status?: number; body: unknown } | undefined,
) {
  return stubApi((c) => {
    const a = answer?.(c);
    if (a) return a;
    if (c.url === "/api/v1/integrations/sheets" && c.method === "GET") return { body: state.connection };
    if (c.url === "/api/v1/integrations/sheets" && c.method === "PUT") {
      state.connection = { ...connected, lastSync: null, role: "editor" };
      return { body: state.connection };
    }
    if (c.url === "/api/v1/integrations/sheets/sync") return { body: summary };
    if (c.url === "/api/v1/integrations/sheets" && c.method === "DELETE") {
      state.connection = { available: true, connected: false };
      // (a stubbed Response cannot carry 204 with a body; the client takes 200 the same way)
      return { status: 200, body: null };
    }
    return { status: 404, body: { error: { code: "NOT_FOUND", message: "no" } } };
  });
}

describe("the Google Sheet section", () => {
  it("connects with the sheet's user, and sends the password only to connect", async () => {
    const state = { connection: { available: true, connected: false } as SheetConnection };
    const calls = stub(state);
    renderWithApp(<SheetSection canManage />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/כתובת ה-Web app/), "https://example.com/x");
    await user.type(screen.getByLabelText("שם משתמש בגיליון"), "איש-מכירות");
    await user.type(screen.getByLabelText(/^סיסמה/), "סיסמה-ארוכה-1");
    await user.click(screen.getByRole("button", { name: "התחברות לגיליון" }));
    expect(await screen.findByText(/צריכה להיות כתובת Web app/)).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);

    await user.clear(screen.getByLabelText(/כתובת ה-Web app/));
    await user.type(screen.getByLabelText(/כתובת ה-Web app/), URL);
    await user.selectOptions(screen.getByLabelText(/סוג ללקוחות/), "nonProfit");
    await user.click(screen.getByRole("button", { name: "התחברות לגיליון" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({
      url: URL,
      username: "איש-מכירות",
      password: "סיסמה-ארוכה-1",
      defaultCustomerKind: "nonProfit",
      defaultVatReclaim: false,
    });
    expect(await screen.findByText("מחובר לגיליון בשם איש-מכירות:")).toBeTruthy();
    expect(screen.getByText("עוד לא היה סנכרון.")).toBeTruthy();
  });

  it("shows how the last sync went, and syncs again", async () => {
    const calls = stub({ connection: connected });
    renderWithApp(<SheetSection canManage />);
    const user = userEvent.setup();
    await screen.findByText(/התקבלו מהגיליון/);
    // numbers come isolated (FSI…PDI) inside Hebrew sentences
    const lines = [
      ...document.querySelectorAll(".sheet-summary p, .sheet-summary summary, .sheet-summary li"),
    ].map((e) => (e.textContent ?? "").replace(/[\u2066-\u2069]/g, ""));
    expect(lines).toEqual([
      "התקבלו מהגיליון: לקוחות: 2, פרויקטים: 4",
      "נשלחו לגיליון: לקוחות: 1, הגדרות: 1",
      "5 הערות נוספו לפרויקטים ממה שיש רק בגיליון.",
      "1 שורות השתנו בשני הצדדים, ונשמר השינוי המאוחר.",
      "1 שורות לא סונכרנו",
      "פריטים: חסרים נתוני מפרט (specs.mpptCount, specs.phases). אפשר להשלים אותם בגיליון, בעמודת המפרט.",
    ]);
    await user.click(screen.getByRole("button", { name: "סנכרון עכשיו" }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith("/sync"))).toBe(true));
    expect(await screen.findByText("הסנכרון הסתיים.")).toBeTruthy();
  });

  it("asks to sign in again when the sheet no longer knows the device", async () => {
    stub({ connection: connected }, (c) =>
      c.url.endsWith("/sync")
        ? { status: 409, body: { error: { code: "SHEET_SIGN_IN_AGAIN", message: "x" } } }
        : undefined,
    );
    renderWithApp(<SheetSection canManage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "סנכרון עכשיו" }));
    expect(await screen.findByText(/יש להתחבר שוב/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "התחברות לגיליון" })).toBeTruthy();
  });

  it("disconnects after asking", async () => {
    const state = { connection: connected as SheetConnection };
    const calls = stub(state);
    renderWithApp(<SheetSection canManage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "ניתוק" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    const group = screen.getByRole("group", { name: "ניתוק" });
    await user.click(within(group).getByRole("button", { name: "ניתוק" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
    expect(await screen.findByRole("button", { name: "התחברות לגיליון" })).toBeTruthy();
  });

  it("is not offered when the installation cannot connect, nor to others", async () => {
    stub({ connection: { available: false, connected: false } });
    renderWithApp(<SheetSection canManage />);
    expect(await screen.findByText("ההתקנה הזו לא מתחברת לגיליון Google.")).toBeTruthy();
    cleanup();
    renderWithApp(<SheetSection canManage={false} />);
    expect(screen.queryByText("גיליון Google")).toBeNull();
  });
});
