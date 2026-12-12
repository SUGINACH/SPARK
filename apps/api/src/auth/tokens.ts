import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTPayload } from "jose";

/**
 * Bearer-token verification (ADR-0008). Production: an OIDC provider's signed JWTs, verified against its
 * JWKS with issuer and audience. Development and tests: HS256 tokens from a local secret ("dev" mode),
 * never accepted in production (see config).
 */

export interface Identity {
  /** The identity provider's subject (users.external_id). */
  subject: string;
  email?: string;
  /** The provider's `email_verified` claim, when it sends one. */
  emailVerified?: boolean;
  name?: string;
}

export interface TokenVerifier {
  verify(token: string): Promise<Identity>;
}

function identityOf(payload: JWTPayload): Identity {
  if (!payload.sub) throw new Error("token without subject");
  return {
    subject: payload.sub,
    ...(typeof payload.email === "string" ? { email: payload.email } : {}),
    ...(typeof payload.email_verified === "boolean" ? { emailVerified: payload.email_verified } : {}),
    ...(typeof payload.name === "string" ? { name: payload.name } : {}),
  };
}

const DEV_ISSUER = "spark-dev";

export function devVerifier(secret: string): TokenVerifier {
  const key = new TextEncoder().encode(secret);
  return {
    async verify(token) {
      const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"], issuer: DEV_ISSUER });
      return identityOf(payload);
    },
  };
}

export function oidcVerifier(options: {
  issuer: string;
  /** One audience, or several (the web app's ID tokens and an API's access tokens). */
  audience: string | string[];
  jwksUrl: string;
}): TokenVerifier {
  const jwks = createRemoteJWKSet(new URL(options.jwksUrl));
  return {
    async verify(token) {
      const { payload } = await jwtVerify(token, jwks, {
        issuer: options.issuer,
        audience: options.audience,
      });
      return identityOf(payload);
    },
  };
}

/** Development helper: sign a short-lived HS256 token. */
export async function mintDevToken(secret: string, identity: Identity, expiresIn = "1h"): Promise<string> {
  return new SignJWT({
    ...(identity.email ? { email: identity.email } : {}),
    ...(identity.emailVerified !== undefined ? { email_verified: identity.emailVerified } : {}),
    ...(identity.name ? { name: identity.name } : {}),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(DEV_ISSUER)
    .setSubject(identity.subject)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(new TextEncoder().encode(secret));
}
