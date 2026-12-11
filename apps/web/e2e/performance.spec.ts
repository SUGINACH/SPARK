import { expect, test, type Page } from "@playwright/test";
import { callApi, signIn, watchProblems } from "./support";

/**
 * NFR-01: a screen loads in 2 s at the 75th percentile.
 *
 * Each screen is opened RUNS times by a full page load (the HTML, the app's scripts from the cache after the
 * first time, the screen's chunk and its API calls) and timed from the start of the navigation to the first
 * frame in which its content is there and no spinner is left. An in-app move to a screen does less work than
 * this, so the figure is an upper bound for it.
 *
 * On the desktop project the browser runs as it is. On the mobile project it is slowed to a mid-range phone on
 * a 4G network (the CPU four times slower, 150 ms round trips, 1.6 Mbit/s down), the settings Lighthouse uses
 * for its mobile runs. The server's share under volume is measured separately (apps/api/scripts/load-test.ts).
 */
const RUNS = 5;
const BUDGET_MS = 2_000;

interface Screen {
  name: string;
  url: string;
  /** A CSS selector that is on the page only when the screen's content has arrived. */
  ready: string;
}

test("screens load within the budget", async ({ page }, info) => {
  test.setTimeout(240_000);
  const problems = watchProblems(page);
  await signIn(page);
  const tag = info.project.name;

  // enough data for a full first page (50) of each list, and a design
  let first: { customerId: string; projectId: string } | undefined;
  for (let i = 1; i <= 55; i++) {
    const c = await callApi<{ id: string }>(page, "POST", "/v1/customers", {
      kind: "business",
      name: `לקוח למדידת זמנים ${tag} ${i} (בדוי)`,
      vatReclaim: true,
    });
    const p = await callApi<{ id: string }>(page, "POST", "/v1/projects", {
      customerId: c.id,
      title: `פרויקט למדידת זמנים ${i}`,
    });
    first ??= { customerId: c.id, projectId: p.id };
  }
  const design = await callApi<{ id: string }>(page, "POST", `/v1/projects/${first!.projectId}/designs`, {
    name: "תכנון למדידת זמנים",
    load: { kind: "annual", annualKwh: 120_000, propertyType: "office" },
    system: { kwp: 60, batteryKwh: 100 },
    metering: "selfConsumptionSurplus",
    capexExVat: { pv: 150_000, storage: 180_000, other: 0 },
  });

  const screens: Screen[] = [
    { name: "home", url: "/", ready: "main h1" },
    { name: "projects", url: "/projects", ready: 'main a[href^="/projects/"]' },
    { name: "customers", url: "/customers", ready: 'main a[href^="/customers/"]' },
    { name: "customer", url: `/customers/${first!.customerId}`, ready: "main h1" },
    { name: "project", url: `/projects/${first!.projectId}`, ready: 'main [role="tabpanel"]' },
    { name: "design", url: `/designs/${design.id}`, ready: "main h1" },
    {
      name: "search",
      url: `/search?q=${encodeURIComponent("למדידת זמנים")}`,
      ready: 'main a[href^="/customers/"]',
    },
  ];

  // Records, in the page, the first frame in which the selector kept in sessionStorage is present and no
  // spinner is shown. It runs before the app's own scripts on every load.
  await page.addInitScript(() => {
    const selector = sessionStorage.getItem("perf.ready");
    if (!selector) return;
    const w = window as unknown as { __screenReady?: number };
    const check = () => {
      if (document.querySelector(selector) && !document.querySelector(".sp-spinner")) {
        w.__screenReady = performance.now();
        return;
      }
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });

  if (tag === "mobile") await slowToPhone(page);

  const results: { screen: string; runsMs: number[]; p75Ms: number }[] = [];
  for (const s of screens) {
    const runs: number[] = [];
    for (let r = 0; r < RUNS; r++) {
      await page.evaluate((sel) => sessionStorage.setItem("perf.ready", sel), s.ready);
      await page.goto(s.url, { waitUntil: "commit" });
      const ms = await page
        .waitForFunction(() => (window as unknown as { __screenReady?: number }).__screenReady, null, {
          timeout: 30_000,
        })
        .then((h) => h.jsonValue());
      runs.push(Math.round(ms as number));
    }
    results.push({ screen: s.name, runsMs: runs, p75Ms: percentile(runs, 75) });
  }

  await info.attach("screen-timings.json", {
    body: JSON.stringify({ project: tag, budgetMs: BUDGET_MS, results }, null, 2),
    contentType: "application/json",
  });
  console.warn(
    [`screen timings (${tag}), p75 against ${BUDGET_MS} ms:`]
      .concat(results.map((r) => `  ${r.screen}: p75 ${r.p75Ms} ms (${r.runsMs.join(", ")})`))
      .join("\n"),
  );
  expect(results.filter((r) => r.p75Ms > BUDGET_MS)).toEqual([]);
  // a screen that loaded fast because a call failed (a refused request, an error page) does not count
  expect(problems).toEqual([]);
});

/** Lighthouse's mobile settings: the CPU four times slower, 150 ms round trips, 1.6 Mbit/s down, 750 kbit/s up. */
async function slowToPhone(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  });
}

function percentile(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!;
}
