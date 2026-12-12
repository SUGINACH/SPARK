import type { AuthConfig } from "@spark/api-client";

/**
 * The browser's part of signing in through the company's identity provider (F-02): OpenID Connect,
 * authorization code with PKCE (RFC 7636). Before leaving for the provider, the app keeps a random state,
 * nonce and code verifier in sessionStorage; on the way back it checks the state and gives the code and the
 * verifier to the API, which exchanges them (apps/api/src/modules/auth/routes.ts).
 */
export type OidcConfig = Extract<AuthConfig, { mode: "oidc" }>;

export interface PendingSignIn {
  state: string;
  nonce: string;
  verifier: string;
  /** Where to go after signing in. */
  returnTo: string;
}

const PENDING = "spark.signin";
const LAST_COMPANY = "spark.lastCompany";

export function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 32 random bytes as 43 characters: enough for a state, a nonce or a PKCE verifier. */
export function randomToken(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** The S256 challenge of a verifier: BASE64URL(SHA-256(verifier)). */
export async function codeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

/** Where the provider sends the person back: the API accepts only this path. */
export const callbackUrl = () => `${window.location.origin}/auth/callback`;

/** Only a path inside the app, never another site (an open redirect). */
export function safeReturnTo(path: string | null | undefined): string {
  return path && path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/auth/") ? path : "/";
}

/** Leaves for the provider's sign-in page. */
export async function beginSignIn(config: OidcConfig, returnTo: string): Promise<void> {
  window.location.assign(await signInUrl(config, returnTo));
}

/** The provider's sign-in address for a new attempt, kept in this tab so the way back can be checked. */
export async function signInUrl(config: OidcConfig, returnTo: string): Promise<string> {
  const pending: PendingSignIn = {
    state: randomToken(),
    nonce: randomToken(),
    verifier: randomToken(),
    returnTo: safeReturnTo(returnTo),
  };
  sessionStorage.setItem(PENDING, JSON.stringify(pending));
  const url = new URL(config.authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", callbackUrl());
  url.searchParams.set("scope", config.scope);
  url.searchParams.set("state", pending.state);
  url.searchParams.set("nonce", pending.nonce);
  url.searchParams.set("code_challenge", await codeChallenge(pending.verifier));
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

/** The sign-in this browser started, if the state matches; used once. */
export function takePendingSignIn(state: string | null): PendingSignIn | null {
  try {
    const raw = sessionStorage.getItem(PENDING);
    sessionStorage.removeItem(PENDING);
    const pending = raw ? (JSON.parse(raw) as PendingSignIn) : null;
    return pending && state && pending.state === state ? pending : null;
  } catch {
    return null;
  }
}

/** The provider's sign-out page, which comes back to the sign-in screen. */
export function endSessionUrl(config: OidcConfig, idToken: string): string | null {
  if (!config.endSessionEndpoint) return null;
  const url = new URL(config.endSessionEndpoint);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("id_token_hint", idToken);
  url.searchParams.set("post_logout_redirect_uri", `${window.location.origin}/login`);
  return url.toString();
}

/** The company this browser worked in last, to open it again after signing in (a convenience only). */
export function lastCompany(): string | null {
  try {
    return localStorage.getItem(LAST_COMPANY);
  } catch {
    return null;
  }
}

export function rememberCompany(tenantId: string): void {
  try {
    localStorage.setItem(LAST_COMPANY, tenantId);
  } catch {
    // storage unavailable: nothing to remember
  }
}
