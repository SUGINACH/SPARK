import { expect, test } from "@playwright/test";
import { demoSession, expectAccessible, watchProblems } from "./support";

/**
 * Signing in through the company's identity provider, in the browser (F-02). The provider and the API's
 * code exchange are stood in for at the network (the exchange itself is tested against a fake provider in
 * apps/api/test/auth.test.ts); the app's own part runs for real: PKCE and state, the way back, the session,
 * the company, the return to the screen asked for, and signing out at the provider.
 */
// a provider address that never leaves this machine (the routes below answer for it)
const IDP = "http://idp.localhost:4999/realms/acme/protocol/openid-connect";

test("signs in through the provider and back to the screen asked for", async ({ page }) => {
  const problems = watchProblems(page);
  const session = demoSession();
  let authorize: URL | null = null;
  let exchange: Record<string, string> | null = null;
  let loggedOut: URL | null = null;

  await page.route("**/api/v1/auth/config", (r) =>
    r.fulfill({
      json: {
        mode: "oidc",
        authorizationEndpoint: `${IDP}/auth`,
        endSessionEndpoint: `${IDP}/logout`,
        clientId: "spark-web",
        scope: "openid email profile",
      },
    }),
  );
  // the provider: the person signs in there, and it sends them back with a code and the same state
  await page.route(`${IDP}/auth?**`, (r) => {
    authorize = new URL(r.request().url());
    const back = new URL(authorize.searchParams.get("redirect_uri")!);
    back.searchParams.set("code", "code-from-the-provider");
    back.searchParams.set("state", authorize.searchParams.get("state")!);
    return r.fulfill({ status: 302, headers: { location: back.toString() } });
  });
  // the API's exchange answers with a token the e2e API accepts
  await page.route("**/api/v1/auth/token", (r) => {
    exchange = r.request().postDataJSON() as Record<string, string>;
    return r.fulfill({
      json: {
        idToken: session.token,
        refreshToken: null,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    });
  });
  await page.route(`${IDP}/logout?**`, (r) => {
    loggedOut = new URL(r.request().url());
    return r.fulfill({
      status: 302,
      headers: { location: loggedOut.searchParams.get("post_logout_redirect_uri")! },
    });
  });

  await page.goto("/customers");
  await expect(page).toHaveURL(/\/login$/);
  await expectAccessible(page);
  await page.getByRole("button", { name: "כניסה עם חשבון החברה" }).click();

  await page.waitForURL("/customers");
  await expect(page.getByRole("heading", { level: 1, name: "לקוחות" })).toBeVisible();
  const asked = authorize!;
  expect(asked.searchParams.get("client_id")).toBe("spark-web");
  expect(asked.searchParams.get("code_challenge_method")).toBe("S256");
  expect(asked.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(exchange).toMatchObject({
    code: "code-from-the-provider",
    redirectUri: new URL("/auth/callback", page.url()).toString(),
    nonce: asked.searchParams.get("nonce"),
  });
  expect(exchange!.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);

  // signing out ends the session at the provider too, and comes back to the sign-in screen
  await page.getByRole("button", { name: "יציאה" }).click();
  await page.waitForURL("/login");
  expect(loggedOut!.searchParams.get("id_token_hint")).toBe(session.token);
  await expect(page.getByRole("button", { name: "כניסה עם חשבון החברה" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("a way back that this browser did not start is refused", async ({ page }) => {
  await page.goto("/auth/callback?code=stolen&state=forged");
  await expect(page.getByRole("alert")).toContainText("הכניסה לא הושלמה");
  await page.getByRole("link", { name: "חזרה לכניסה" }).click();
  await expect(page).toHaveURL(/\/login$/);
});
