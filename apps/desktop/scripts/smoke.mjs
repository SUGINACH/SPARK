// Checks the assembled app/ folder under plain Node before it is packed (CI): the server starts from its
// bundle with the packages npm installed, serves the web app, answers the API, and runs a background job
// in a worker thread loaded from the bundle's folder. Usage: node scripts/smoke.mjs
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const app = resolve("app");
const dataDir = mkdtempSync(join(tmpdir(), "spark-smoke-"));
const { startDesktopServer } = await import(pathToFileURL(join(app, "server", "desktop.mjs")).href);
const server = await startDesktopServer({ dataDir, webDir: join(app, "web"), chromePath: null });
const call = (path, init = {}) =>
  fetch(`${server.url}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${server.session.token}`,
      "x-tenant-id": server.session.tenantId,
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
  });
const fail = (msg) => {
  console.error(`smoke test failed: ${msg}`);
  process.exitCode = 1;
};
try {
  const page = await fetch(`${server.url}/`);
  if (!(await page.text()).includes('<div id="root"')) fail("the web app's page");
  const me = await (await call("/api/v1/me")).json();
  if (!me.roles?.includes("owner")) fail("the owner's session");
  // a sizing run is a background job in a worker thread
  const customer = await (
    await call("/api/v1/customers", {
      method: "POST",
      body: JSON.stringify({ kind: "business", name: "לקוח בדוי לבדיקה", vatReclaim: true }),
    })
  ).json();
  const project = await (
    await call("/api/v1/projects", {
      method: "POST",
      body: JSON.stringify({ customerId: customer.id, title: "בדיקת עבודת רקע" }),
    })
  ).json();
  const job = await (
    await call(`/api/v1/projects/${project.id}/sizing`, {
      method: "POST",
      body: JSON.stringify({
        load: { kind: "annual", annualKwh: 20000, propertyType: "office" },
        metering: "selfConsumptionSurplus",
        pv: { minKwp: 5, maxKwp: 15, stepKwp: 5 },
        costs: { pvPerKwp: 3500 },
      }),
    })
  ).json();
  let status = job.status;
  for (let i = 0; i < 60 && status !== "done" && status !== "failed"; i++) {
    await new Promise((r) => setTimeout(r, 500));
    status = (await (await call(`/api/v1/jobs/${job.id}`)).json()).status;
  }
  if (status !== "done") fail(`the background job ended as ${status ?? JSON.stringify(job)}`);
  console.log(process.exitCode ? "smoke test failed" : `smoke test passed: ${server.url}`);
} finally {
  await server.close();
  rmSync(dataDir, { recursive: true, force: true });
}
