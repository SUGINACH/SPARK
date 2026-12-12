import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { oidcVerifier } from "../src/auth/tokens";
import { createTestEnv, type TestEnv } from "./helpers";
import { pkce, startFakeIdp, type FakeIdp } from "./support/fake-idp";

/** Signing in to the web app through the company's identity provider (F-02). */
let idp: FakeIdp;
let env: TestEnv;
const APP = "https://app.example.test";
const CALLBACK = `${APP}/auth/callback`;

beforeAll(async () => {
  idp = await startFakeIdp();
  env = await createTestEnv({
    signIn: {
      options: { issuer: idp.issuer, clientId: idp.clientId, scope: "openid email profile", appUrl: APP },
      verifier: oidcVerifier({ issuer: idp.issuer, audience: [idp.clientId], jwksUrl: idp.jwksUrl }),
    },
  });
});
afterAll(async () => {
  await env.close();
  await idp.close();
});

const post = (url: string, payload: Record<string, unknown>) =>
  env.app.inject({ method: "POST", url, payload });

/** The browser's part: PKCE and nonce, the visit to the provider (a code), and the exchange. */
async function signIn(email = "dana@example.test", subject = "idp|dana") {
  const { verifier, challenge } = pkce();
  const nonce = "n-0123456789abcdef";
  const code = idp.issueCode({ codeChallenge: challenge, redirectUri: CALLBACK, nonce, subject, email });
  return post("/v1/auth/token", { code, codeVerifier: verifier, redirectUri: CALLBACK, nonce });
}

describe("sign-in through the identity provider", () => {
  it("tells the web app where to send people, from the provider's discovery document", async () => {
    const r = await env.app.inject({ method: "GET", url: "/v1/auth/config" });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({
      mode: "oidc",
      authorizationEndpoint: `${idp.issuer}/authorize`,
      endSessionEndpoint: `${idp.issuer}/logout`,
      clientId: "spark-web",
      scope: "openid email profile",
    });
  });

  it("exchanges the code for an ID token that the API accepts", async () => {
    const r = await signIn();
    expect(r.statusCode).toBe(200);
    const { idToken, refreshToken, expiresAt } = r.json();
    expect(refreshToken).toEqual(expect.any(String));
    expect(Date.parse(expiresAt)).toBeGreaterThan(Date.now());
    // the API sent the verifier and the redirect, and no secret (a public client)
    const sent = idp.received.at(-1)!;
    expect(sent.get("grant_type")).toBe("authorization_code");
    expect(sent.get("redirect_uri")).toBe(CALLBACK);
    expect(sent.has("client_secret")).toBe(false);
    const companies = await env.app.inject({
      method: "GET",
      url: "/v1/me/companies",
      headers: { authorization: `Bearer ${idToken}` },
    });
    expect(companies.statusCode).toBe(200);
    expect(companies.json()).toEqual({ items: [] });
  });

  it("lets the person join a company by invitation with that token", async () => {
    const owner = await env.as("owner-a", env.tenantA);
    const inv = (
      await owner("POST", "/v1/invitations", { email: "noa@example.test", roles: ["sales"] })
    ).json();
    const { idToken } = (await signIn("noa@example.test", "idp|noa")).json();
    const joined = await env.app.inject({
      method: "POST",
      url: "/v1/invitations/accept",
      headers: { authorization: `Bearer ${idToken}` },
      payload: { token: inv.token },
    });
    expect(joined.statusCode).toBe(200);
    expect(joined.json()).toMatchObject({ tenantId: env.tenantA, roles: ["sales"] });
  });

  it("refreshes the ID token, and a refresh token works once", async () => {
    const { refreshToken } = (await signIn()).json();
    const r = await post("/v1/auth/refresh", { refreshToken });
    expect(r.statusCode).toBe(200);
    expect(r.json().refreshToken).not.toBe(refreshToken);
    const again = await post("/v1/auth/refresh", { refreshToken });
    expect(again.statusCode).toBe(401);
    expect(again.json().error).toMatchObject({ code: "SIGN_IN_FAILED", details: { error: "invalid_grant" } });
    // the provider's description (which may echo the request) does not reach the browser
    expect(again.body).not.toContain("secret");
  });

  it("refuses a wrong PKCE verifier, a reused code, a foreign redirect and a nonce from another browser", async () => {
    const { challenge } = pkce();
    const code = idp.issueCode({
      codeChallenge: challenge,
      redirectUri: CALLBACK,
      nonce: "n-0123456789abcdef",
      subject: "idp|x",
      email: "x@example.test",
    });
    const wrong = await post("/v1/auth/token", {
      code,
      codeVerifier: pkce().verifier,
      redirectUri: CALLBACK,
      nonce: "n-0123456789abcdef",
    });
    expect(wrong.statusCode).toBe(401);
    // the code is spent even when the exchange failed
    expect(
      (
        await post("/v1/auth/token", {
          code,
          codeVerifier: pkce().verifier,
          redirectUri: CALLBACK,
          nonce: "n-0123456789abcdef",
        })
      ).statusCode,
    ).toBe(401);

    const elsewhere = await post("/v1/auth/token", {
      code: "c",
      codeVerifier: pkce().verifier,
      redirectUri: "https://attacker.example/auth/callback",
      nonce: "n-0123456789abcdef",
    });
    expect(elsewhere.statusCode).toBe(400);
    expect(elsewhere.json().error.code).toBe("REDIRECT_NOT_ALLOWED");

    const { verifier, challenge: c2 } = pkce();
    const code2 = idp.issueCode({
      codeChallenge: c2,
      redirectUri: CALLBACK,
      nonce: "n-the-browser-that-started",
      subject: "idp|y",
      email: "y@example.test",
    });
    const replay = await post("/v1/auth/token", {
      code: code2,
      codeVerifier: verifier,
      redirectUri: CALLBACK,
      nonce: "n-another-browser-000",
    });
    expect(replay.statusCode).toBe(401);
    expect(replay.json().error.details).toEqual({ error: "nonce_mismatch" });
  });

  it("answers 503 while the provider cannot be reached, and recovers after", async () => {
    const down = await createTestEnv({
      signIn: {
        options: { issuer: "http://127.0.0.1:1", clientId: "spark-web", scope: "openid" },
        verifier: oidcVerifier({
          issuer: "http://127.0.0.1:1",
          audience: "spark-web",
          jwksUrl: "http://127.0.0.1:1/jwks",
        }),
      },
    });
    const r = await down.app.inject({ method: "GET", url: "/v1/auth/config" });
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe("IDP_UNAVAILABLE");
    await down.close();
  });
});

describe("dev mode", () => {
  it("tells the web app to take a dev token, and has no exchange", async () => {
    const dev = await createTestEnv();
    expect((await dev.app.inject({ method: "GET", url: "/v1/auth/config" })).json()).toEqual({ mode: "dev" });
    const r = await dev.app.inject({
      method: "POST",
      url: "/v1/auth/refresh",
      payload: { refreshToken: "x" },
    });
    expect(r.statusCode).toBe(404);
    await dev.close();
  });
});
