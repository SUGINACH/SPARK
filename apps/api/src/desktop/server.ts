import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildApp } from "../app";
import { devVerifier, mintDevToken } from "../auth/tokens";
import { startBackground } from "../background";
import { migrate } from "../db/database";
import { openPglite } from "../db/pglite";
import { chromiumPdf } from "../modules/proposals/pdf";

/**
 * SPARK on one computer (the Windows app): the whole API with its database in a folder (PGlite), serving
 * the web app from the same local address. One company and one owner, who is whoever uses the computer;
 * there is no sign-in. The address listens on 127.0.0.1 only, and every API call still needs the owner's
 * token, which the app hands to its own window.
 */

export interface DesktopServerOptions {
  /** Where the database and the keys live, e.g. %APPDATA%\SPARK\data. */
  dataDir: string;
  /** The web app's built files. */
  webDir: string;
  /** A Chromium-based browser for proposal PDFs (Edge on Windows); none: PDFs answer 503. */
  chromePath?: string | null;
  /** 0 (default): any free port. */
  port?: number;
  log?: (message: string) => void;
}

export interface DesktopServer {
  url: string;
  /** What the window puts in sessionStorage as the signed-in owner. */
  session: { tenantId: string; token: string };
  close(): Promise<void>;
}

interface Keys {
  /** Signs the owner's tokens. */
  tokenSecret: string;
  /** Seals the Google Sheet's device token (SHEETS_TOKEN_KEY). */
  sheetsKey: string;
}

/** The installation's keys: made on first start, kept next to the database, readable by the user only. */
function keysIn(dataDir: string): Keys {
  const file = join(dataDir, "keys.json");
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as Keys;
  const keys: Keys = {
    tokenSecret: randomBytes(32).toString("hex"),
    sheetsKey: randomBytes(32).toString("base64"),
  };
  writeFileSync(file, JSON.stringify(keys), { mode: 0o600 });
  return keys;
}

const OWNER = { subject: "desktop-owner", email: "owner@desktop.invalid", name: "בעלים" };
export const DESKTOP_COMPANY = "החברה שלי";

export async function startDesktopServer(options: DesktopServerOptions): Promise<DesktopServer> {
  const log = options.log ?? (() => undefined);
  mkdirSync(options.dataDir, { recursive: true });
  const keys = keysIn(options.dataDir);
  const database = await openPglite(join(options.dataDir, "db"));
  await migrate(database);

  // the first start makes the company and its owner; the name changes in Settings
  let [tenant] = await database.queryRaw<{ id: string }>(
    "select id from tenants order by created_at limit 1",
  );
  if (!tenant) {
    [tenant] = await database.queryRaw<{ id: string }>(
      "insert into tenants (name, settings) values ($1, '{}'::jsonb) returning id",
      [DESKTOP_COMPANY],
    );
    log("created the company");
  }
  const [user] = await database.queryRaw<{ id: string }>(
    "insert into users (external_id, email, display_name) values ($1, $2, $3) on conflict (external_id) do update set email = excluded.email returning id",
    [OWNER.subject, OWNER.email, OWNER.name],
  );
  await database.queryRaw(
    "insert into memberships (tenant_id, user_id, roles) values ($1, $2, '{owner}') on conflict (tenant_id, user_id) do nothing",
    [tenant!.id, user!.id],
  );
  const token = await mintDevToken(keys.tokenSecret, OWNER, "30d");

  const app = await buildApp({
    database,
    verifier: devVerifier(keys.tokenSecret),
    logger: false,
    corsOrigins: [],
    pdf: options.chromePath ? chromiumPdf({ executablePath: options.chromePath, concurrency: 1 }) : null,
    sheets: { key: Buffer.from(keys.sheetsKey, "base64") },
    // one person on one computer: the limit guards nothing here, and the screens make many calls
    rateLimitPerMinute: 100_000,
    webDir: options.webDir,
  });
  const stopBackground = startBackground(database, null, {
    info: (_obj, msg) => log(msg),
    error: (obj, msg) => log(`${msg} ${JSON.stringify(obj)}`),
  });
  const address = await app.listen({ port: options.port ?? 0, host: "127.0.0.1" });
  log(`listening on ${address}`);
  return {
    url: address,
    session: { tenantId: tenant!.id, token },
    async close() {
      stopBackground();
      await app.close();
      await database.close();
    },
  };
}
