import type { SearchResults } from "@spark/api-client";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SearchPage } from "../src/pages/search";
import { renderRoutes, signedIn, stubApi } from "./render";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const results: SearchResults = {
  q: "אור",
  customers: [
    {
      id: "00000000-0000-4000-8000-0000000000c1",
      name: "ישיבת אור בדויה",
      phone: "050-1234567",
      email: null,
      locality: "ירושלים",
    },
  ],
  projects: [
    {
      id: "00000000-0000-4000-8000-0000000000d1",
      title: "גג חדר האוכל",
      stage: "lead",
      customerName: "ישיבת אור בדויה",
    },
  ],
  proposals: [],
};

describe("search", () => {
  beforeEach(signedIn);

  it("searches as one types, links to what it found, and keeps the text in the address", async () => {
    const calls = stubApi(() => ({ body: results }));
    const { router } = renderRoutes([{ path: "/search", element: <SearchPage /> }], "/search");
    const user = userEvent.setup();
    const box = screen.getByLabelText("חיפוש לקוח, פרויקט או הצעה");
    await user.type(box, "א");
    expect(await screen.findByText("יש להקליד לפחות שני תווים.")).toBeTruthy();
    await user.type(box, "ור");
    expect(await screen.findByRole("link", { name: "ישיבת אור בדויה" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "גג חדר האוכל" }).getAttribute("href")).toBe(
      "/projects/00000000-0000-4000-8000-0000000000d1",
    );
    expect(screen.queryByRole("heading", { name: "הצעות" })).toBeNull();
    await waitFor(() => expect(router.state.location.search).toBe(`?q=${encodeURIComponent("אור")}`));
    expect(calls.every((c) => c.url.startsWith("/api/v1/search?q="))).toBe(true);
    expect(calls.some((c) => c.url === `/api/v1/search?q=${encodeURIComponent("א")}`)).toBe(false);
  });
});
