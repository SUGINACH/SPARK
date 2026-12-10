import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const sessionFile = fileURLToPath(new URL("./.session.json", import.meta.url));

export function demoSession(): {
  tenantId: string;
  token: string;
  invitee: { email: string; token: string };
} {
  return JSON.parse(readFileSync(sessionFile, "utf8")) as {
    tenantId: string;
    token: string;
    invitee: { email: string; token: string };
  };
}

/** Calls the API through the web server's proxy as the demo company's owner. */
export async function callApi<T>(page: Page, method: string, url: string, data?: unknown): Promise<T> {
  const s = demoSession();
  const r = await page.request.fetch(`/api${url}`, {
    method,
    ...(data !== undefined ? { data } : {}),
    headers: { authorization: `Bearer ${s.token}`, "x-tenant-id": s.tenantId },
  });
  if (!r.ok()) throw new Error(`${method} ${url}: ${r.status()} ${await r.text()}`);
  return (await r.json()) as T;
}

/** Signs in with the demo company's session written by the e2e API server. */
export async function signIn(page: Page): Promise<void> {
  const session = demoSession();
  await page.goto("/login");
  await page.getByLabel("מזהה חברה").fill(session.tenantId);
  await page.getByLabel("אסימון כניסה").fill(session.token);
  await page.getByRole("button", { name: "כניסה" }).click();
  await page.waitForURL("/");
}

/** WCAG 2.1 A/AA automated checks (axe-core). Manual checks are listed in docs/product/02 §8.6. */
export async function expectAccessible(page: Page): Promise<void> {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
  ).toEqual([]);
}

/** Collects page errors and failed responses, to assert a clean run at the end of a test. */
export function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("response", (r) => {
    if (r.status() >= 400) problems.push(`HTTP ${r.status()} ${r.url()}`);
  });
  return problems;
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * A synthetic IEC-style meter file (15-minute readings) for a fictional customer: weekday daytime load,
 * lighter Fridays and Saturdays, and one unusually heavy day so the analysis has a statistical exception.
 */
export function syntheticMeterCsv(from: string, days: number, heavyDay: string): string {
  const rows = [
    "שם לקוח,כתובת,מספר חוזה",
    "",
    "לקוח בדוי,כתובת בדויה,0",
    "",
    'קוד ומספר מונה,סוג מונה,תאריך,שעת התחלה,צריכה (קוט"ש),הזרמה',
  ];
  const start = new Date(`${from}T12:00:00Z`);
  for (let d = 0; d < days; d++) {
    const date = new Date(start.getTime() + d * 86_400_000);
    const iso = date.toISOString().slice(0, 10);
    const dow = date.getUTCDay();
    const dayFactor = dow === 6 ? 0.4 : dow === 5 ? 0.7 : 1;
    const heavy = iso === heavyDay ? 3 : 1;
    const label = `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`;
    for (let h = 0; h < 24; h++) {
      const shape = h >= 8 && h < 18 ? 2.5 : h >= 18 && h < 23 ? 1.6 : 0.8;
      for (let q = 0; q < 4; q++)
        rows.push(`01-1,צריכה,${label},${pad(h)}:${pad(q * 15)},${(shape * dayFactor * heavy).toFixed(3)},`);
    }
  }
  return rows.join("\n");
}
