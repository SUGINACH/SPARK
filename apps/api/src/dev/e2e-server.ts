import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { buildApp } from "../app";
import { devVerifier, mintDevToken } from "../auth/tokens";
import { migrate } from "../db/database";
import { openPglite } from "../db/pglite";
import { chromiumPdf } from "../modules/proposals/pdf";
import { seedDemo } from "./demo";

/**
 * End-to-end test server: a fresh in-memory database, the fictional demo company, and a one-off signing
 * secret. Writes the company id and token to SPARK_E2E_SESSION_FILE for the browser tests to sign in with.
 */
const sessionFile = process.env.SPARK_E2E_SESSION_FILE;
if (!sessionFile) {
  console.error("Set SPARK_E2E_SESSION_FILE to the path the session should be written to.");
  process.exit(1);
}
const port = Number(process.env.PORT ?? 8787);
const secret = randomBytes(32).toString("hex");
const database = await openPglite();
await migrate(database);
const session = await seedDemo(database, secret);
// a second person, not yet in any company, to join by invitation in the browser tests
const invitee = {
  email: "invitee@example.test",
  token: await mintDevToken(secret, {
    subject: "e2e-invitee",
    email: "invitee@example.test",
    name: "מוזמנת בדויה",
  }),
};
const chrome = process.env.PLAYWRIGHT_CHROME_PATH;
const app = await buildApp({
  database,
  verifier: devVerifier(secret),
  logger: false,
  corsOrigins: [],
  pdf: chromiumPdf(chrome ? { executablePath: chrome } : {}),
  // every browser test comes from one address, and the screen timings alone make a few hundred calls a
  // minute; the limit itself is tested in the API tests
  rateLimitPerMinute: 100_000,
});
mkdirSync(dirname(sessionFile), { recursive: true });
writeFileSync(sessionFile, JSON.stringify({ ...session, invitee }));
const close = async () => {
  rmSync(sessionFile, { force: true });
  await app.close();
  await database.close();
  process.exit(0);
};
process.on("SIGTERM", close);
process.on("SIGINT", close);
await app.listen({ port, host: "127.0.0.1" });
console.warn(`e2e API listening on http://127.0.0.1:${port}`);
