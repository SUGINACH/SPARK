import type { FastifyInstance } from "fastify";
import { decodeJwt } from "jose";
import { z } from "zod";
import { HttpError } from "../../http/errors";
import { definePublicRoute, type AppDeps, type RouteRegistry } from "../../http/route";
import { traced } from "../../telemetry";

/**
 * Signing in to the web app through the company's identity provider (F-02, ADR-0008): OpenID Connect,
 * authorization code with PKCE. The browser goes to the provider and comes back with a code; the server
 * exchanges it (so the provider needs no CORS rule and the web app's CSP stays 'self'), checks the ID token
 * like any token it accepts and its nonce, and gives the browser the ID token to send as its bearer token.
 * Works with any standard provider (Keycloak, Entra ID, Auth0, Cognito, Google); only configuration differs.
 */
export interface SignInOptions {
  issuer: string;
  /** The web app's client at the provider. */
  clientId: string;
  /** Only for a provider that treats the web app as a confidential client. */
  clientSecret?: string;
  scope: string;
  /** The web app's address: the only one the provider may send people back to. */
  appUrl?: string;
  /** For the tests. */
  fetch?: typeof fetch;
}

interface Discovery {
  authorization_endpoint: string;
  token_endpoint: string;
  end_session_endpoint?: string;
}

interface ProviderTokens {
  id_token?: string;
  refresh_token?: string;
}

const CALLBACK = "/auth/callback";

const TokenExchange = z.object({
  code: z.string().min(1).max(4096),
  /** RFC 7636: 43 to 128 unreserved characters. */
  codeVerifier: z.string().regex(/^[A-Za-z0-9\-._~]{43,128}$/),
  redirectUri: z.url(),
  nonce: z.string().min(16).max(256),
});

const TokenRefresh = z.object({ refreshToken: z.string().min(1).max(8192) });

export function registerAuthRoutes(app: FastifyInstance, deps: AppDeps, registry: RouteRegistry): void {
  const options = deps.signIn;
  const fetcher = options?.fetch ?? fetch;
  let discovery: Promise<Discovery> | null = null;

  /** The provider's endpoints, read once from its discovery document (and again after a failure). */
  const discover = (o: SignInOptions): Promise<Discovery> =>
    (discovery ??= (async () => {
      const url = `${o.issuer.replace(/\/$/, "")}/.well-known/openid-configuration`;
      const r = await fetcher(url, { signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new Error(`discovery answered ${r.status}`);
      const d = (await r.json()) as Partial<Discovery>;
      if (!d.authorization_endpoint || !d.token_endpoint) throw new Error("discovery without endpoints");
      return d as Discovery;
    })().catch((err: unknown) => {
      discovery = null;
      throw new HttpError(503, "IDP_UNAVAILABLE", "The identity provider cannot be reached.", {
        reason: err instanceof Error ? err.message : String(err),
      });
    }));

  /** A grant at the provider's token endpoint. */
  async function grant(o: SignInOptions, params: Record<string, string>): Promise<ProviderTokens> {
    const d = await discover(o);
    const form = new URLSearchParams({
      ...params,
      client_id: o.clientId,
      ...(o.clientSecret ? { client_secret: o.clientSecret } : {}),
    });
    const r = await traced("auth.token", { "oauth.grant_type": params.grant_type ?? "" }, () =>
      fetcher(d.token_endpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: form,
        signal: AbortSignal.timeout(10_000),
      }),
    );
    const body = (await r.json().catch(() => ({}))) as ProviderTokens & { error?: string };
    if (!r.ok) {
      // the provider's own error code (invalid_grant, …), never its description, which may echo the request
      throw new HttpError(401, "SIGN_IN_FAILED", "The identity provider refused the sign-in.", {
        error: typeof body.error === "string" ? body.error.slice(0, 64) : `http_${r.status}`,
      });
    }
    return body;
  }

  /** The ID token, checked as every bearer token is (signature, issuer, audience, expiry), and its nonce. */
  async function signedIn(tokens: ProviderTokens, nonce: string | null) {
    if (!tokens.id_token) {
      throw new HttpError(
        401,
        "NO_ID_TOKEN",
        "The identity provider did not send an ID token (scope openid?).",
      );
    }
    try {
      await deps.verifier.verify(tokens.id_token);
    } catch {
      throw new HttpError(401, "SIGN_IN_FAILED", "The identity provider's ID token is not valid here.", {
        error: "invalid_id_token",
      });
    }
    const claims = decodeJwt(tokens.id_token);
    if (nonce !== null && claims.nonce !== nonce) {
      throw new HttpError(401, "SIGN_IN_FAILED", "The sign-in does not match this browser.", {
        error: "nonce_mismatch",
      });
    }
    return {
      idToken: tokens.id_token,
      refreshToken: tokens.refresh_token ?? null,
      expiresAt: new Date((claims.exp ?? 0) * 1000).toISOString(),
    };
  }

  const required = (): SignInOptions => {
    if (!options)
      throw new HttpError(404, "NOT_FOUND", "Sign-in through an identity provider is not set up.");
    return options;
  };

  definePublicRoute(
    app,
    registry,
    {
      method: "GET",
      url: "/v1/auth/config",
      summary: "How the web app signs in: through the identity provider, or with a dev token",
      tag: "Identity",
      rateLimitPerMinute: 300,
    },
    async () => {
      if (!options) return { mode: "dev" };
      const d = await discover(options);
      return {
        mode: "oidc",
        authorizationEndpoint: d.authorization_endpoint,
        endSessionEndpoint: d.end_session_endpoint ?? null,
        clientId: options.clientId,
        scope: options.scope,
      };
    },
  );

  definePublicRoute(
    app,
    registry,
    {
      method: "POST",
      url: "/v1/auth/token",
      summary: "Exchange the provider's code (with the PKCE verifier) for an ID token",
      tag: "Identity",
      body: TokenExchange,
      rateLimitPerMinute: 120,
    },
    async ({ body }) => {
      const o = required();
      const back = new URL(body.redirectUri);
      const allowed = o.appUrl
        ? body.redirectUri === `${o.appUrl.replace(/\/$/, "")}${CALLBACK}`
        : (back.protocol === "https:" || back.protocol === "http:") &&
          back.pathname === CALLBACK &&
          !back.search;
      if (!allowed) {
        throw new HttpError(
          400,
          "REDIRECT_NOT_ALLOWED",
          `Only the web app's ${CALLBACK} may receive the code.`,
        );
      }
      const tokens = await grant(o, {
        grant_type: "authorization_code",
        code: body.code,
        redirect_uri: body.redirectUri,
        code_verifier: body.codeVerifier,
      });
      return signedIn(tokens, body.nonce);
    },
  );

  definePublicRoute(
    app,
    registry,
    {
      method: "POST",
      url: "/v1/auth/refresh",
      summary: "A new ID token from the refresh token, before the current one expires",
      tag: "Identity",
      body: TokenRefresh,
      rateLimitPerMinute: 120,
    },
    async ({ body }) => {
      const tokens = await grant(required(), {
        grant_type: "refresh_token",
        refresh_token: body.refreshToken,
      });
      return signedIn(tokens, null);
    },
  );
}
