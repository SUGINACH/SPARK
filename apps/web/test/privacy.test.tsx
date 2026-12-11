import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompanyPrivacySection, CustomerPrivacy } from "../src/pages/privacy";
import { renderRoutes, renderWithApp, signedIn, stubApi } from "./render";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const customer = { id: "00000000-0000-4000-8000-0000000000aa", name: "לקוח בדוי" };

describe("privacy", () => {
  beforeEach(signedIn);

  it("erases only after the customer's name is typed, and says what was kept", async () => {
    const calls = stubApi((c) =>
      c.url.endsWith("/erase")
        ? {
            body: {
              loadProfiles: 1,
              activities: 0,
              contacts: 1,
              links: 1,
              versionsRemoved: 2,
              proposalsRemoved: 1,
              signedKept: 1,
            },
          }
        : { body: {} },
    );
    const { router } = renderRoutes([
      { path: "/", element: <CustomerPrivacy customer={customer} /> },
      { path: "/customers", element: <p>רשימה</p> },
    ]);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "מחיקת המידע האישי" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/הצעות שהלקוח חתם עליהן נשמרות/)).toBeTruthy();
    await user.type(within(dialog).getByLabelText(/לאישור, הקלידו את שם הלקוח/), "לקוח אחר");
    await user.click(within(dialog).getByRole("button", { name: "מחיקה לצמיתות" }));
    expect(within(dialog).getByText("השם לא תואם לשם הלקוח.")).toBeTruthy();
    expect(calls).toHaveLength(0);

    const field = within(dialog).getByLabelText(/לאישור, הקלידו את שם הלקוח/);
    await user.clear(field);
    await user.type(field, "לקוח בדוי");
    await user.click(within(dialog).getByRole("button", { name: "מחיקה לצמיתות" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/customers"));
    expect(calls[0]).toMatchObject({ method: "POST", body: { confirm: true } });
    expect(await screen.findByText(/נשמרו הצעות חתומות/)).toBeTruthy();
  });

  it("applies the retention policy, and offers the company export to the owner only", async () => {
    const calls = stubApi(() => ({ body: { months: 6, removed: 3 } }));
    renderWithApp(<CompanyPrivacySection canManage canExport={false} />);
    expect(screen.queryByRole("button", { name: "ייצוא כל נתוני החברה" })).toBeNull();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "החלת מדיניות השמירה עכשיו" }));
    expect(await screen.findByText(/נמחקו קובצי מונה ישנים/)).toBeTruthy();
    expect(calls[0]).toMatchObject({ method: "POST", url: "/api/v1/privacy/retention" });
    cleanup();
    renderWithApp(<CompanyPrivacySection canManage={false} canExport />);
    expect(screen.getByRole("button", { name: "ייצוא כל נתוני החברה" })).toBeTruthy();
  });
});
