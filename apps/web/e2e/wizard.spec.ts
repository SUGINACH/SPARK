import { expect, test } from "@playwright/test";
import { callApi, expectAccessible, signIn, watchProblems } from "./support";

test("the sizing wizard walks through the questions, skips what is unknown and runs", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "runs once, on desktop");
  const problems = watchProblems(page);
  await signIn(page);
  const customer = await callApi<{ id: string }>(page, "POST", "/v1/customers", {
    kind: "business",
    name: "עסק לאשף המידוד (בדוי)",
    vatReclaim: true,
  });
  const site = await callApi<{ id: string }>(page, "POST", `/v1/customers/${customer.id}/sites`, {
    name: "גג",
    roofAreaM2: 220,
    connectionAmps: 40,
    connectionPhases: 3,
  });
  const project = await callApi<{ id: string }>(page, "POST", "/v1/projects", {
    customerId: customer.id,
    siteId: site.id,
    title: "אשף מידוד (בדוי)",
  });
  // an earlier test may have left a priced panel in the demo company's catalog, in which case the wizard
  // prices from the catalog and does not ask for costs
  const wizardState = await callApi<{ catalog: { available: boolean } }>(
    page,
    "GET",
    `/v1/projects/${project.id}/sizing-wizard`,
  );
  await page.goto(`/projects/${project.id}/wizard`);
  await expect(page.getByRole("heading", { level: 1, name: "אשף מידוד" })).toBeVisible();

  // state: no system yet
  await expect(page.getByRole("heading", { name: "מה מצב הנכס כיום?" })).toBeFocused();
  await page.getByRole("radio", { name: "ללא מערכת סולארית וללא אגירה" }).check();
  await page.getByRole("button", { name: "המשך" }).click();

  // goals
  await expect(page.getByRole("heading", { name: "מה המטרות?" })).toBeFocused();
  await page.getByLabel("הפחתת החשבון").check();
  await page.getByLabel("הכנסה ממכירת חשמל").check();
  await page.getByRole("button", { name: "המשך" }).click();

  // property type
  await expect(page.getByRole("heading", { name: "סוג הנכס" })).toBeFocused();
  await page.getByRole("radio", { name: "עסק" }).check();
  await page.getByRole("button", { name: "המשך" }).click();

  // consumption: annual kWh
  await expect(page.getByRole("heading", { name: "נתוני צריכה" })).toBeFocused();
  await page.getByRole("radio", { name: 'צריכה שנתית בקוט"ש' }).check();
  await page.getByLabel('צריכה שנתית (קוט"ש)').fill("90000");
  await page.getByRole("button", { name: "המשך" }).click();

  // timing is skipped: the assumption appears and lowers the confidence
  await expect(page.getByRole("heading", { name: "מתי עיקר הצריכה?" })).toBeFocused();
  await page.getByRole("button", { name: "לא יודע / דלג" }).click();

  // site
  await expect(page.getByRole("heading", { name: "שטח ומיקום" })).toBeFocused();
  await page.getByLabel('שטח גג או קרקע שמיש (מ"ר)').fill("220");
  await page.getByRole("button", { name: "המשך" }).click();

  // connection
  await expect(page.getByRole("heading", { name: "גודל החיבור לרשת" })).toBeFocused();
  await page.getByRole("radio", { name: "3×40 אמפר" }).check();
  await page.getByRole("button", { name: "המשך" }).click();

  // budget
  await expect(page.getByRole("heading", { name: "תקציב ומימון" })).toBeFocused();
  await page.getByLabel("תקציב מרבי (₪)").fill("100000");
  await page.getByRole("button", { name: "המשך" }).click();

  // VAT
  await expect(page.getByRole("heading", { name: 'האם הלקוח מקזז מע"מ?' })).toBeFocused();
  await page.getByRole("radio", { name: "כן, מקזז" }).check();
  await page.getByRole("button", { name: "המשך" }).click();

  // costs, only when the company has no priced catalog
  if (!wizardState.catalog.available) {
    await expect(page.getByRole("heading", { name: "עלויות המערכת" })).toBeFocused();
    await page.getByLabel('עלות לקוו"ט (₪, לפני מע"מ)').fill("2600");
    await page.getByLabel('עלות לקוט"ש אגירה (₪, לפני מע"מ)').fill("1400");
    await page.getByRole("button", { name: "המשך" }).click();
  }

  // summary and the run
  await expect(page.getByRole("heading", { name: "סיכום התשובות" })).toBeFocused();
  await expectAccessible(page);
  await page.getByRole("button", { name: "חשב את הגודל" }).click();
  await expect(page.getByRole("heading", { name: "הגדלים שמומלצים" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("מאוזן")).toBeVisible();
  await expect(page.getByText(/זמן הצריכה דולג/)).toBeVisible();
  await expect(page.getByText("הערכה").first()).toBeVisible();
  await expectAccessible(page);

  // an option is saved as a design alternative, marked as an estimate
  await page
    .getByRole("link", { name: /שמירה כתכנון \(הערכה\)/ })
    .first()
    .click();
  await expect(page.getByLabel("שם החלופה")).toHaveValue(/הערכה מהמידוד/);
  expect(problems).toEqual([]);
});
