import { mkdtempSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { DESKTOP_COMPANY, startDesktopServer, type DesktopServer } from "../src/desktop/server";

/** The Windows app's server: the API, its database in a folder, and the web app on one local address. */
const dataDir = mkdtempSync(join(tmpdir(), "spark-desktop-"));
const webDir = mkdtempSync(join(tmpdir(), "spark-web-"));
writeFileSync(
  join(webDir, "index.html"),
  "<!doctype html><title>SPARK</title><script src=/assets/app-1.js></script>",
);
mkdirSync(join(webDir, "assets"));
writeFileSync(join(webDir, "assets", "app-1.js"), "console.log(1)");

let server: DesktopServer | null = null;
afterAll(async () => server?.close());

const call = (s: DesktopServer, path: string, init: RequestInit = {}) =>
  fetch(`${s.url}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${s.session.token}`,
      "x-tenant-id": s.session.tenantId,
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
  });

describe("the Windows app's server", () => {
  it("makes the company and its owner on first start, with keys only the user can read", async () => {
    server = await startDesktopServer({ dataDir, webDir });
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const me = (await (await call(server, "/api/v1/me")).json()) as {
      tenantId: string;
      roles: string[];
      permissions: string[];
    };
    expect(me).toMatchObject({ tenantId: server.session.tenantId, roles: ["owner"] });
    expect(me.permissions).toContain("settings:write");
    if (process.platform !== "win32") expect(statSync(join(dataDir, "keys.json")).mode & 0o077).toBe(0);
    // the API still wants the token, even on this computer
    expect((await fetch(`${server.url}/api/v1/me`)).status).toBe(401);
  });

  it("serves the web app, its own routes and its assets, and nothing outside its folder", async () => {
    const page = await fetch(`${server!.url}/`);
    expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(page.headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(await page.text()).toContain("<title>SPARK</title>");
    expect(await (await fetch(`${server!.url}/projects/some-project`)).text()).toContain(
      "<title>SPARK</title>",
    );
    const asset = await fetch(`${server!.url}/assets/app-1.js`);
    expect(asset.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(await asset.text()).toBe("console.log(1)");
    const escape = await fetch(
      `${server!.url}/..%2F..%2F${encodeURIComponent(dataDir.slice(1))}%2Fkeys.json`,
    );
    expect(await escape.text()).toContain("<title>SPARK</title>");
    const missing = await call(server!, "/api/v1/no-such-thing");
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe("NOT_FOUND");
  });

  it("keeps the data in its folder from one start to the next", async () => {
    const created = await call(server!, "/api/v1/customers", {
      method: "POST",
      body: JSON.stringify({ kind: "business", name: "לקוח בדוי במחשב", vatReclaim: true }),
    });
    expect(created.status).toBe(201);
    const tenantId = server!.session.tenantId;
    await server!.close();
    server = await startDesktopServer({ dataDir, webDir });
    expect(server.session.tenantId).toBe(tenantId);
    const list = (await (await call(server, "/api/v1/customers")).json()) as { items: { name: string }[] };
    expect(list.items.map((c) => c.name)).toEqual(["לקוח בדוי במחשב"]);
    const sheets = await (await call(server, "/api/v1/integrations/sheets")).json();
    expect(sheets).toEqual({ available: true, connected: false });
    const tenants = await (await call(server, "/api/v1/me/companies")).json();
    expect(JSON.stringify(tenants)).toContain(DESKTOP_COMPANY);
  });
});
