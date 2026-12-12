import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { codeChallenge, safeReturnTo, signInUrl, takePendingSignIn, type OidcConfig } from "../src/lib/oidc";
import { AuthCallbackPage } from "../src/pages/auth-callback";
import { LoginPage } from "../src/pages/login";
import { renderRoutes, stubApi } from "./render";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  sessionStorage.clear();
  localStorage.clear();
});

const config: OidcConfig = {
  mode: "oidc",
  authorizationEndpoint: "https://id.example.test/realms/acme/protocol/openid-connect/auth",
  endSessionEndpoint: "https://id.example.test/logout",
  clientId: "spark-web",
  scope: "openid email profile",
};

describe("PKCE and the way to the provider (F-02)", () => {
  it("computes the S256 challenge of RFC 7636, appendix B", async () => {
    expect(await codeChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });

  it("sends the person to the provider with a state, a nonce and a challenge it keeps the verifier of", async () => {
    const url = new URL(await signInUrl(config, "/projects?stage=lead"));
    expect(url.origin + url.pathname).toBe(config.authorizationEndpoint);
    const p = Object.fromEntries(url.searchParams);
    expect(p).toMatchObject({
      response_type: "code",
      client_id: "spark-web",
      redirect_uri: `${window.location.origin}/auth/callback`,
      scope: "openid email profile",
      code_challenge_method: "S256",
    });
    const pending = JSON.parse(sessionStorage.getItem("spark.signin")!);
    expect(pending.state).toBe(p.state);
    expect(pending.nonce).toBe(p.nonce);
    expect(pending.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(p.code_challenge).toBe(await codeChallenge(pending.verifier));
    expect(pending.returnTo).toBe("/projects?stage=lead");
    // used once, and only with its own state
    expect(takePendingSignIn("another")).toBeNull();
    expect(takePendingSignIn(p.state!)).toBeNull();
  });

  it("returns only to a path inside the app", () => {
    expect(safeReturnTo("/customers/1")).toBe("/customers/1");
    expect(safeReturnTo("//evil.example/x")).toBe("/");
    expect(safeReturnTo("https://evil.example")).toBe("/");
    expect(safeReturnTo("/auth/callback")).toBe("/");
    expect(safeReturnTo(undefined)).toBe("/");
  });
});

describe("the sign-in screen with an identity provider", () => {
  it("offers one button instead of the dev form", async () => {
    stubApi(() => ({ body: config }));
    renderRoutes([{ path: "/login", element: <LoginPage /> }], "/login");
    expect(await screen.findByRole("button", { name: "כניסה עם חשבון החברה" })).toBeTruthy();
    expect(screen.queryByLabelText("אסימון כניסה")).toBeNull();
  });

  it("says so when the provider cannot be reached", async () => {
    stubApi(() => ({ status: 503, body: { error: { code: "IDP_UNAVAILABLE", message: "x" } } }));
    renderRoutes([{ path: "/login", element: <LoginPage /> }], "/login");
    // one quiet retry first
    expect((await screen.findByRole("alert", {}, { timeout: 4000 })).textContent).toContain(
      "אין כרגע חיבור למערכת הכניסה של החברה",
    );
  });
});

describe("back from the provider", () => {
  const start = (returnTo = "/projects") =>
    sessionStorage.setItem(
      "spark.signin",
      JSON.stringify({ state: "s-1", nonce: "n-1234567890abcdef", verifier: "v".repeat(43), returnTo }),
    );
  const routes = [
    { path: "/auth/callback", element: <AuthCallbackPage /> },
    { path: "/projects", element: <p>פרויקטים</p> },
    { path: "/invite/:token", element: <p>הזמנה</p> },
  ];
  const future = new Date(Date.now() + 5 * 60_000).toISOString();

  it("exchanges the code and opens the company worked in last", async () => {
    start();
    localStorage.setItem("spark.lastCompany", "t-2");
    const calls = stubApi((c) =>
      c.url === "/api/v1/auth/token"
        ? { body: { idToken: "id-1", refreshToken: "r-1", expiresAt: future } }
        : {
            body: {
              items: [
                { tenantId: "t-1", name: "א" },
                { tenantId: "t-2", name: "ב" },
              ],
            },
          },
    );
    renderRoutes(routes, "/auth/callback?code=c-1&state=s-1");
    expect(await screen.findByText("פרויקטים")).toBeTruthy();
    expect(calls[0]).toMatchObject({
      method: "POST",
      body: {
        code: "c-1",
        codeVerifier: "v".repeat(43),
        redirectUri: `${window.location.origin}/auth/callback`,
        nonce: "n-1234567890abcdef",
      },
    });
    expect(calls[1]?.headers.authorization).toBe("Bearer id-1");
    expect(JSON.parse(sessionStorage.getItem("spark.session")!)).toEqual({
      token: "id-1",
      tenantId: "t-2",
      provider: "oidc",
      refreshToken: "r-1",
      expiresAt: future,
    });
  });

  it("goes back to the invitation that sent the person to sign in", async () => {
    start("/invite/tok-1");
    stubApi(() => ({ body: { idToken: "id-1", refreshToken: null, expiresAt: future } }));
    renderRoutes(routes, "/auth/callback?code=c-1&state=s-1");
    expect(await screen.findByText("הזמנה")).toBeTruthy();
    expect(JSON.parse(sessionStorage.getItem("spark.session")!).tenantId).toBe("");
  });

  it("tells a person without a company to ask for an invitation", async () => {
    start();
    stubApi((c) =>
      c.url === "/api/v1/auth/token"
        ? { body: { idToken: "id-1", refreshToken: null, expiresAt: future } }
        : { body: { items: [] } },
    );
    renderRoutes(routes, "/auth/callback?code=c-1&state=s-1");
    expect(await screen.findByText(/עוד לא שייך לאף חברה/)).toBeTruthy();
  });

  it("refuses a way back this browser did not start, without calling the API", async () => {
    start();
    const calls = stubApi(() => ({ body: {} }));
    renderRoutes(routes, "/auth/callback?code=c-1&state=forged");
    expect((await screen.findByRole("alert")).textContent).toContain("הכניסה לא הושלמה");
    expect(calls).toEqual([]);
  });

  it("shows the provider's error code", async () => {
    start();
    stubApi(() => ({ body: {} }));
    renderRoutes(routes, "/auth/callback?error=access_denied&state=s-1");
    expect((await screen.findByRole("alert")).textContent).toContain("access_denied");
  });
});

describe("keeping the session", () => {
  it("renews the ID token before it expires, and signs out when it cannot", async () => {
    sessionStorage.setItem(
      "spark.session",
      JSON.stringify({
        token: "id-old",
        tenantId: "t-1",
        provider: "oidc",
        refreshToken: "r-1",
        expiresAt: new Date(Date.now() + 30_000).toISOString(),
      }),
    );
    const later = new Date(Date.now() + 5 * 60_000).toISOString();
    const calls = stubApi(() => ({ body: { idToken: "id-new", refreshToken: "r-2", expiresAt: later } }));
    renderRoutes([{ path: "/", element: <p>בית</p> }], "/");
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem("spark.session")!).token).toBe("id-new"));
    expect(calls[0]).toMatchObject({ url: "/api/v1/auth/refresh", body: { refreshToken: "r-1" } });
    expect(JSON.parse(sessionStorage.getItem("spark.session")!)).toMatchObject({
      tenantId: "t-1",
      refreshToken: "r-2",
      expiresAt: later,
    });
  });

  it("signs out when the provider refuses to renew", async () => {
    sessionStorage.setItem(
      "spark.session",
      JSON.stringify({
        token: "id-old",
        tenantId: "t-1",
        provider: "oidc",
        refreshToken: "r-1",
        expiresAt: new Date(Date.now() + 10_000).toISOString(),
      }),
    );
    stubApi(() => ({ status: 401, body: { error: { code: "SIGN_IN_FAILED", message: "x" } } }));
    renderRoutes([{ path: "/", element: <p>בית</p> }], "/");
    await waitFor(() => expect(sessionStorage.getItem("spark.session")).toBeNull());
  });
});
