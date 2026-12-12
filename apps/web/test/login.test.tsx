import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LoginPage } from "../src/pages/login";
import { renderRoutes, stubApi } from "./render";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const routes = [
  { path: "/login", element: <LoginPage /> },
  { path: "/", element: <p>דף הבית</p> },
];

describe("sign-in", () => {
  it("checks the session with the API and opens the home page", async () => {
    const calls = stubApi((c) =>
      c.url === "/api/v1/auth/config"
        ? { body: { mode: "dev" } }
        : { body: { user: { id: "u1" }, tenantId: "t1", roles: ["owner"], permissions: [] } },
    );
    renderRoutes(routes, "/login");
    const user = userEvent.setup();
    expect(((await screen.findByRole("button", { name: "כניסה" })) as HTMLButtonElement).disabled).toBe(true);
    await user.type(screen.getByLabelText("מזהה חברה"), " t1 ");
    await user.type(screen.getByLabelText("אסימון כניסה"), "tok");
    await user.click(screen.getByRole("button", { name: "כניסה" }));
    expect(await screen.findByText("דף הבית")).toBeTruthy();
    const me = calls.find((c) => c.url === "/api/v1/me");
    expect(me?.headers.authorization).toBe("Bearer tok");
    expect(me?.headers["x-tenant-id"]).toBe("t1");
    expect(JSON.parse(sessionStorage.getItem("spark.session")!)).toEqual({ tenantId: "t1", token: "tok" });
  });

  it("explains a rejected token in Hebrew and stays on the page", async () => {
    stubApi((c) =>
      c.url === "/api/v1/auth/config"
        ? { body: { mode: "dev" } }
        : { status: 401, body: { error: { code: "UNAUTHENTICATED", message: "Invalid token." } } },
    );
    renderRoutes(routes, "/login");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("מזהה חברה"), "t1");
    await user.type(screen.getByLabelText("אסימון כניסה"), "bad");
    await user.click(screen.getByRole("button", { name: "כניסה" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("פג תוקף הכניסה. היכנסו שוב."),
    );
    expect(screen.queryByText("דף הבית")).toBeNull();
  });
});
