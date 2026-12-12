import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from "jose";

/**
 * A minimal OpenID Connect provider for the tests: discovery, JWKS, and a token endpoint that checks the code,
 * the redirect URI, the client and the PKCE verifier (S256), and rotates refresh tokens. The person's visit to
 * the provider is replaced by issueCode().
 */
export interface FakeIdp {
  issuer: string;
  jwksUrl: string;
  clientId: string;
  /** What the person's visit to the provider would produce: a one-time code for this browser's request. */
  issueCode(request: {
    codeChallenge: string;
    redirectUri: string;
    nonce: string;
    subject: string;
    email: string;
  }): string;
  /** The bodies the token endpoint received, to check what the API sent. */
  received: URLSearchParams[];
  close(): Promise<void>;
}

interface Grant {
  codeChallenge: string;
  redirectUri: string;
  nonce: string;
  subject: string;
  email: string;
}

const b64url = (buf: Buffer) => buf.toString("base64url");

export async function startFakeIdp(clientId = "spark-web"): Promise<FakeIdp> {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  const codes = new Map<string, Grant>();
  const refreshes = new Map<string, Grant>();
  const received: URLSearchParams[] = [];
  let issuer = "";

  const idToken = (g: Grant, key: CryptoKey, nonce: string | null) =>
    new SignJWT({ email: g.email, email_verified: true, name: "אדם בדוי", ...(nonce ? { nonce } : {}) })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(issuer)
      .setAudience(clientId)
      .setSubject(g.subject)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(key);

  const server: Server = createServer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const url = new URL(req.url ?? "/", issuer);
    if (req.method === "GET" && url.pathname === "/.well-known/openid-configuration") {
      return send(200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        end_session_endpoint: `${issuer}/logout`,
        jwks_uri: `${issuer}/jwks`,
      });
    }
    if (req.method === "GET" && url.pathname === "/jwks") return send(200, { keys: [jwk] });
    if (req.method === "POST" && url.pathname === "/token") {
      let raw = "";
      req.on("data", (c: Buffer) => (raw += c.toString()));
      req.on("end", () => {
        const p = new URLSearchParams(raw);
        received.push(p);
        // the error's description must never reach the browser (it may echo the request)
        const refuse = () => send(400, { error: "invalid_grant", error_description: `secret ${raw}` });
        if (p.get("client_id") !== clientId) return send(401, { error: "invalid_client" });
        let grant: Grant | undefined;
        let nonce: string | null = null;
        if (p.get("grant_type") === "authorization_code") {
          grant = codes.get(p.get("code") ?? "");
          codes.delete(p.get("code") ?? "");
          const challenge = b64url(
            createHash("sha256")
              .update(p.get("code_verifier") ?? "")
              .digest(),
          );
          if (!grant || grant.redirectUri !== p.get("redirect_uri") || grant.codeChallenge !== challenge) {
            return refuse();
          }
          nonce = grant.nonce;
        } else if (p.get("grant_type") === "refresh_token") {
          grant = refreshes.get(p.get("refresh_token") ?? "");
          refreshes.delete(p.get("refresh_token") ?? "");
          if (!grant) return refuse();
        } else return send(400, { error: "unsupported_grant_type" });
        const refresh = b64url(randomBytes(24));
        refreshes.set(refresh, grant);
        void idToken(grant, privateKey, nonce).then((id) =>
          send(200, { id_token: id, refresh_token: refresh, token_type: "Bearer", expires_in: 300 }),
        );
      });
      return;
    }
    send(404, { error: "not_found" });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  issuer = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;

  return {
    issuer,
    jwksUrl: `${issuer}/jwks`,
    clientId,
    received,
    issueCode(request) {
      const code = b64url(randomBytes(16));
      codes.set(code, request);
      return code;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** PKCE as the browser does it: a verifier and its S256 challenge. */
export function pkce(): { verifier: string; challenge: string } {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash("sha256").update(verifier).digest()) };
}
