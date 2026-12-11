import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AccessibilityPage } from "../src/pages/accessibility";
import { renderRoutes, stubApi } from "./render";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("accessibility statement", () => {
  it("shows what was done, what is not yet accessible, and whom to contact, from a customer's link", async () => {
    const calls = stubApi(() => ({
      body: {
        company: "חברה בדויה",
        contact: { name: "רכזת בדויה", phone: "03-0000000", email: "a@example.test", address: null },
        updated: "2026-12-11",
      },
    }));
    const token = "t".repeat(43);
    renderRoutes(
      [{ path: "/d/:token/accessibility", element: <AccessibilityPage /> }],
      `/d/${token}/accessibility`,
    );
    expect(await screen.findByText(/חברה בדויה מפעילה את מערכת ההצעות/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "מה עוד לא הונגש" })).toBeTruthy();
    expect(screen.getByText("רכזת בדויה")).toBeTruthy();
    expect(screen.getByRole("link", { name: "a@example.test" }).getAttribute("href")).toBe(
      "mailto:a@example.test",
    );
    expect(screen.getByRole("link", { name: "חזרה" }).getAttribute("href")).toBe(`/d/${token}`);
    expect(calls[0]!.url).toBe(`/api/v1/public/accessibility/${token}`);
  });
});
