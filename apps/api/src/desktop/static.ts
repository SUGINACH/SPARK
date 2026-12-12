import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import type { FastifyInstance } from "fastify";

/**
 * The web app's built files, served by the API itself where there is no web server in front of it (the
 * Windows app). Same behaviour and headers as the web image's Caddyfile: any other path gets index.html,
 * hashed assets are cached for good, and the page gets the same content security policy.
 */
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
  "font-src 'self' data:; connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'self'; " +
  "form-action 'self'; frame-ancestors 'none'";

export function serveWebApp(app: FastifyInstance, webDir: string): void {
  const root = normalize(webDir + sep);
  app.get("/*", async (req, reply) => {
    const path = decodeURIComponent((req.url.split("?")[0] ?? "/").replace(/^\/+/, ""));
    if (path.startsWith("v1/")) {
      return reply.code(404).send({ error: { code: "NOT_FOUND", message: "No such route." } });
    }
    let file = normalize(join(root, path));
    // nothing outside the app's folder, and a folder or a missing file is the app's own route
    if (
      !file.startsWith(root) ||
      !(await stat(file)
        .then((s) => s.isFile())
        .catch(() => false))
    ) {
      file = join(root, "index.html");
    }
    const type = TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";
    reply
      .header("content-type", type)
      .header("x-content-type-options", "nosniff")
      .header("referrer-policy", "strict-origin-when-cross-origin")
      .header("x-frame-options", "DENY")
      .header("permissions-policy", "camera=(), microphone=(), geolocation=()")
      .header(
        "cache-control",
        file.includes(`${sep}assets${sep}`) ? "public, max-age=31536000, immutable" : "no-cache",
      );
    if (type.startsWith("text/html")) reply.header("content-security-policy", CSP);
    return reply.send(await readFile(file));
  });
}
