import { expect, test } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expectAccessible, signIn, syntheticMeterCsv, watchProblems } from "./support";

test.describe.configure({ mode: "serial" });

test("a customer, a site and a project move through the pipeline", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "the full CRM flow runs once, on desktop");
  const problems = watchProblems(page);
  await signIn(page);
  await expectAccessible(page);

  await page.getByRole("link", { name: "לקוח חדש" }).first().click();
  await page.getByLabel("שם", { exact: true }).fill("ישיבת הדגמה (בדויה)");
  await page.getByLabel("סוג לקוח").selectOption("nonProfit");
  await expect(page.getByLabel('הלקוח מקזז מע"מ')).not.toBeChecked();
  await page.getByLabel("טלפון").fill("02-5555555");
  await page.getByLabel("יישוב").fill("ירושלים");
  await expectAccessible(page);
  await page.getByRole("button", { name: "יצירה" }).click();
  await page.waitForURL(/\/customers\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: "ישיבת הדגמה (בדויה)" })).toBeVisible();

  await page.getByRole("button", { name: "הוספת אתר" }).click();
  await page.getByLabel("שם האתר").fill("בניין ראשי");
  await page.getByLabel('שטח גג (מ"ר)').fill("420");
  await page.getByRole("button", { name: "שמירה" }).click();
  await expect(page.getByText("בניין ראשי")).toBeVisible();
  await expectAccessible(page);

  await page.getByRole("button", { name: "פרויקט חדש" }).first().click();
  await page.getByLabel("שם הפרויקט").fill('מערכת 100 קוו"ט ואגירה לשבת');
  await page.getByLabel("שווי צפוי (₪)").fill("480000");
  await page.getByRole("button", { name: "יצירה" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "העברה לניתוח" }).click();
  await expect(page.locator('[aria-current="step"]')).toHaveText(/ניתוח/);
  await page.getByLabel("מה קרה, או מה צריך לעשות").fill("התקבל קובץ מונה");
  await page.getByRole("button", { name: "הוספה" }).click();
  await expect(page.getByText("התקבל קובץ מונה")).toBeVisible();
  await expectAccessible(page);

  // a design, evaluated by the server
  await page.getByRole("button", { name: "תכנון חדש" }).click();
  await page.getByLabel(/צריכה שנתית/).fill("150000");
  await page.getByLabel("סוג הנכס").selectOption("yeshiva_dormitory");
  await page.getByLabel(/הספק פאנלים/).fill("100");
  await page.getByLabel(/קיבולת אגירה/).fill("200");
  await page.getByLabel(/עלות המערכת הסולארית/).fill("260000");
  await page.getByLabel(/עלות האגירה/).fill("300000");
  await page.getByLabel("שמירת הסוללה טעונה לשבת וחג").check();
  await expectAccessible(page);
  await page.getByRole("button", { name: "חישוב ושמירה" }).click();
  await page.waitForURL(/\/designs\/[0-9a-f-]{36}$/);
  await expect(page.getByText("ערך נוכחי נקי")).toBeVisible();
  await expect(page.getByRole("img", { name: "תזרים מזומנים" })).toBeVisible();
  await expect(page.getByText("מיקום לפי היישוב ירושלים")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: 'מערכת 100 קוו"ט ואגירה לשבת' }).click();
  await expect(
    page.getByRole("region", { name: "טבלה: תכנונים" }).getByRole("link", { name: "חלופה 1" }),
  ).toBeVisible();
  await expect(page.getByText("ליד ← ניתוח")).toBeVisible();

  await page.getByRole("link", { name: "פרויקטים" }).first().click();
  const column = page.getByRole("region", { name: "ניתוח", exact: true });
  await expect(column.getByText('מערכת 100 קוו"ט ואגירה לשבת')).toBeVisible();
  await expect(column.getByText("ישיבת הדגמה (בדויה)")).toBeVisible();
  await expectAccessible(page);
  expect(problems).toEqual([]);
});

test("a meter file becomes a consumption analysis", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "file upload runs on desktop");
  const problems = watchProblems(page);
  await signIn(page);
  const dir = mkdtempSync(join(tmpdir(), "spark-e2e-"));
  const file = join(dir, "meter.csv");
  writeFileSync(file, syntheticMeterCsv("2026-09-01", 50, "2026-10-14"));
  await page.goto("/analysis");
  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(page.getByRole("heading", { name: "איכות הנתונים" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("img", { name: "צריכה לפי חודש" })).toBeVisible();
  const exceptions = page.getByRole("region", { name: "ימים חריגים", exact: true });
  await expect(exceptions.getByText("צריכה גבוהה מיום חול רגיל").first()).toBeVisible();
  await expect(exceptions.locator("details summary")).toContainText("חגים וימים מיוחדים בלוח");
  await expectAccessible(page);
  expect(problems).toEqual([]);
});

test("a quick estimate is labelled as an estimate", async ({ page }) => {
  const problems = watchProblems(page);
  await signIn(page);
  await page.goto("/estimate");
  await page.getByLabel('צריכה שנתית (קוט"ש)').fill("150000");
  await page.getByLabel('שטח גג פנוי (מ"ר)').fill("420");
  await page.getByLabel('עלות התקנה לקוו"ט (₪, לפני מע"מ)').fill("2600");
  await page.getByRole("button", { name: "חישוב הערכה" }).click();
  await expect(page.getByText("גודל מוצע")).toBeVisible();
  await expect(page.locator(".sp-badge--estimate")).toBeVisible();
  await expectAccessible(page);
  expect(problems).toEqual([]);
});

test("company assumptions can be changed by an owner", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "settings form runs on desktop");
  const problems = watchProblems(page);
  await signIn(page);
  await page.goto("/settings");
  const discount = page.getByLabel("שיעור היוון (%)");
  await expect(discount).toHaveValue("3.5");
  await discount.fill("6");
  await page.getByRole("button", { name: "שמירה" }).click();
  await expect(page.getByText("ההנחות נשמרו")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("שיעור היוון (%)")).toHaveValue("6");
  await expectAccessible(page);
  expect(problems).toEqual([]);
});

test("the shell works on a phone", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "phone layout");
  const problems = watchProblems(page);
  await signIn(page);
  const tabs = page.getByRole("navigation", { name: "ניווט ראשי" });
  await expect(tabs).toBeVisible();
  await tabs.getByRole("link", { name: "פרויקטים" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "פרויקטים" })).toBeVisible();
  await expectAccessible(page);
  await page.goto("/settings");
  await expectAccessible(page);
  expect(problems).toEqual([]);
});
