import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callApi, demoSession, expectAccessible, signIn, syntheticMeterCsv, watchProblems } from "./support";

test.describe.configure({ mode: "serial" });

test("a customer, a site and a project move through the pipeline", async ({ page, browser }, info) => {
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
  // in the analysis stage the project opens on its data
  await expect(page.getByRole("tab", { name: "נתוני צריכה" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "פעילות" }).click();
  await expect(page.getByText("ליד ← ניתוח")).toBeVisible();
  await page.getByLabel("מה קרה, או מה צריך לעשות").fill("התקבל קובץ מונה");
  await page.getByRole("button", { name: "הוספה" }).click();
  await expect(page.getByText("התקבל קובץ מונה")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("tab", { name: "פעילות" }).press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "נתוני צריכה" })).toBeFocused();

  // a year of meter readings saved on the project
  const dir = mkdtempSync(join(tmpdir(), "spark-e2e-"));
  // an ASCII file name: Playwright's setInputFiles does not deliver files with non-ASCII paths in Chrome
  const meterFile = join(dir, "main-meter.csv");
  writeFileSync(meterFile, syntheticMeterCsv("2025-10-01", 365, "2026-03-15"));
  await page.getByLabel("העלאת קובץ מונה").setInputFiles(meterFile);
  const profiles = page.getByRole("region", { name: "טבלה: נתוני צריכה" });
  await expect(profiles.getByText("main-meter")).toBeVisible({ timeout: 60_000 });

  // the meter file as an Excel workbook
  const meterXlsx = page.waitForEvent("download");
  await profiles.getByRole("button", { name: "ייצוא ל-Excel: main-meter" }).click();
  const download = await meterXlsx;
  expect(download.suggestedFilename()).toBe("main-meter.xlsx");
  expect((await readFile((await download.path())!)).subarray(0, 2).toString()).toBe("PK");

  // the Shabbat and holiday backup measured from the file
  await profiles.getByRole("link", { name: "גיבוי לשבת וחג" }).click();
  await page.waitForURL(/\/holy\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "גיבוי לשבת וחג", level: 1 })).toBeVisible();
  const requirements = page.getByRole("region", { name: "טבלה: קיבולת נדרשת לפי אורך הרצף" });
  await expect(requirements.getByRole("rowheader", { name: "יום אחד" })).toBeVisible();
  await expect(page.getByRole("img", { name: "צריכה בכל חלון" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: "חזרה לפרויקט" }).click();
  await expect(profiles.getByText("main-meter")).toBeVisible();

  // a design on the measured year, evaluated by the server; no catalog yet, so the costs are typed
  await page.getByRole("tab", { name: "מידוד ותכנונים" }).click();
  await page.getByRole("link", { name: "תכנון חדש" }).click();
  await page.waitForURL(/\/designs\/new$/);
  await expect(page.getByLabel("סכומים ידניים")).toBeChecked();
  await expect(page.getByLabel("מקור הצריכה")).toHaveValue(/[0-9a-f-]{36}/);
  await page.getByLabel("סוג הנכס (להשלמת שעות חסרות)").selectOption("yeshiva_dormitory");
  await page.getByLabel(/הספק פאנלים/).fill("100");
  await page.getByLabel(/קיבולת אגירה/).fill("200");
  await page.getByLabel(/עלות המערכת הסולארית/).fill("260000");
  await page.getByLabel(/עלות האגירה/).fill("300000");
  await page.getByLabel("שמירת הסוללה טעונה לשבת וחג").check();
  await expectAccessible(page);
  await page.getByRole("button", { name: "חישוב ושמירה" }).click();
  await page.waitForURL(/\/designs\/[0-9a-f-]{36}$/);
  await expect(page.getByText("ערך נוכחי נקי").first()).toBeVisible();
  await expect(page.getByRole("img", { name: "תזרים מזומנים" })).toBeVisible();
  await expect(page.getByText("מיקום לפי היישוב ירושלים")).toBeVisible();
  await expect(page.getByText("החישוב מבוסס על השנה האחרונה בקובץ המונה.")).toBeVisible();
  await expect(page.getByText(/צריכה שעתית מקובץ המונה "main-meter"/)).toBeVisible();
  // why these numbers: each result opens to its rule, the numbers under it and the values it rests on
  const why = page.getByRole("region", { name: "למה המספרים האלה" });
  await why.getByText("ייצור בשנה הראשונה", { exact: true }).click();
  await expect(why.getByText('הספק הפאנלים × התפוקה לקוו"ט × מקדם השחיקה.')).toBeVisible();
  await why.getByText("חיסכון בחשבון בשנה הראשונה", { exact: true }).click();
  await expect(why.getByRole("list", { name: "ערכים שהחישוב נשען עליהם" }).first()).toBeVisible();
  await expectAccessible(page);

  // the design as an Excel workbook
  const designXlsx = page.waitForEvent("download");
  await page.getByRole("button", { name: "ייצוא ל-Excel" }).click();
  expect((await designXlsx).suggestedFilename()).toBe("חלופה 1.xlsx");

  // the sensitivity of the design, computed on request
  await page.getByRole("button", { name: "חישוב רגישות" }).click();
  await expect(page.getByRole("img", { name: "רגישות הערך הנוכחי הנקי" })).toBeVisible({ timeout: 30_000 });
  await expectAccessible(page);

  // a second design from this one, without storage
  const firstDesign = page.url();
  await page.getByRole("link", { name: "חלופה חדשה על בסיס זו" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "חלופה חדשה על בסיס חלופה 1" })).toBeVisible();
  await page.getByLabel(/קיבולת אגירה/).fill("0");
  await page.getByRole("button", { name: "חישוב ושמירה" }).click();
  await page.waitForURL((u) => /\/designs\/[0-9a-f-]{36}$/.test(u.pathname) && u.href !== firstDesign);
  await expect(page.getByRole("heading", { name: "חלופה 1 (2)", level: 1 })).toBeVisible();

  await page.getByRole("link", { name: 'מערכת 100 קוו"ט ואגירה לשבת' }).click();
  const designsTable = page.getByRole("region", { name: "טבלה: תכנונים" });
  await expect(designsTable.getByRole("link", { name: "חלופה 1", exact: true })).toBeVisible();

  // the two designs side by side
  await designsTable.getByLabel("בחירה להשוואה: חלופה 1", { exact: true }).check();
  await designsTable.getByLabel("בחירה להשוואה: חלופה 1 (2)", { exact: true }).check();
  await page.getByRole("button", { name: "השוואת החלופות שנבחרו" }).click();
  await page.waitForURL(/\/compare\?ids=/);
  await expect(page.getByRole("heading", { name: "השוואת חלופות", level: 1 })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "טבלה: השוואת המדדים" }).getByText("הטוב ביותר").first(),
  ).toBeVisible();
  await expect(page.getByRole("img", { name: "תזרים מצטבר" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: "חזרה לפרויקט" }).click();
  await expect(designsTable).toBeVisible();

  // the project moves on to the proposal stage
  await page.getByRole("button", { name: "העברה לתכנון" }).click();
  await expect(page.locator('[aria-current="step"]')).toHaveText(/תכנון/);
  await page.getByRole("button", { name: "העברה להצעה" }).click();
  await expect(page.locator('[aria-current="step"]')).toHaveText(/הצעה/);

  // a proposal from the design, submitted, shared and signed by the customer in the portal
  await page.getByRole("tab", { name: "הצעות" }).click();
  await page.getByRole("button", { name: "הצעה חדשה" }).click();
  await expectAccessible(page);
  await page.getByRole("button", { name: "יצירת ההצעה" }).click();
  await page.waitForURL(/\/proposals\/[0-9a-f-]{36}$/);
  await expect(page.getByTitle("תצוגה של הצעת המחיר")).toBeVisible();
  await page.getByRole("button", { name: "הגשת ההצעה" }).click();
  await expect(page.getByText("מאושרת לשליחה").first()).toBeVisible();
  await page.getByRole("button", { name: "יצירת קישור ללקוח" }).click();
  const shareUrl = (await page.locator(".share-url").textContent())!.trim();
  expect(shareUrl).toMatch(/\/p\/[A-Za-z0-9_-]{43}$/);
  await expectAccessible(page);

  const customer = await browser.newContext({ locale: "he-IL", timezoneId: "Asia/Jerusalem" });
  const portal = await customer.newPage();
  await portal.goto(shareUrl);
  await expect(portal.getByRole("heading", { level: 1 })).toContainText("הצעת מחיר");
  await expect(
    portal.frameLocator('iframe[title="תצוגה של הצעת המחיר"]').getByText("ישיבת הדגמה (בדויה)").first(),
  ).toBeVisible();
  await expectAccessible(portal);
  await portal.getByLabel("שם מלא").fill("חותם בדוי");
  await portal.getByLabel("קראתי את ההצעה ואני מאשר/ת אותה").check();
  await portal.getByRole("button", { name: "חתימה על ההצעה" }).click();
  await expect(portal.getByText(/נחתמה על ידי חותם בדוי/)).toBeVisible();
  await customer.close();

  await page.reload();
  await expect(page.getByText("נחתמה").first()).toBeVisible();
  await expect(page.getByText("הלקוח חתם: חותם בדוי")).toBeVisible();
  await page.getByRole("link", { name: 'מערכת 100 קוו"ט ואגירה לשבת' }).first().click();
  await expect(page.locator('[aria-current="step"]')).toHaveText(/נסגר/);

  await page.getByRole("link", { name: "פרויקטים" }).first().click();
  await expect(page.getByText("נסגר: 1")).toBeVisible();
  await expect(page.getByRole("region", { name: "הצעה", exact: true }).getByText("אין")).toBeVisible();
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

test("the reader asks how to count a meter it cannot place, and shows how each meter was counted", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "file upload runs on desktop");
  const problems = watchProblems(page);
  await signIn(page);
  // as in a real IEC report: a bidirectional meter, its check meter, and a "consumption" meter that reads
  // only by day and never less than the export (a production meter under the wrong label)
  const rows = ['קוד ומספר מונה,סוג מונה,תאריך,מועד תחילת הפעימה,צריכה/ייצור בקוט"ש,הזרמה בקוט"ש'];
  for (let d = 1; d <= 4; d++) {
    for (let h = 0; h < 24; h++) {
      for (let q = 0; q < 4; q++) {
        const t = `0${d}/07/2026,${String(h).padStart(2, "0")}:${String(q * 15).padStart(2, "0")}`;
        rows.push(`502-0000001,צריכה,${t},${h >= 8 && h < 16 ? 0.6 : 0},0`);
        rows.push(`739-0000002,דו-כיווני,${t},.5,${h >= 10 && h < 14 ? 0.3 : 0}`);
        rows.push(`739-0000003,צריכה,${t},.5,0`);
      }
    }
  }
  const dir = mkdtempSync(join(tmpdir(), "spark-e2e-"));
  const file = join(dir, "mixed.csv");
  writeFileSync(file, rows.join("\n"));
  await page.goto("/analysis");
  await page.locator('input[type="file"]').setInputFiles(file);
  const question = page.getByRole("group", { name: "מונה 502-0000001" });
  await expect(question).toBeVisible({ timeout: 60_000 });
  await expect(question.getByRole("radio", { name: /מונה ייצור.*\(מומלץ\)/ })).toBeChecked();
  await expectAccessible(page);
  await page.getByRole("button", { name: "המשך הניתוח" }).click();
  await expect(page.getByRole("heading", { name: "איכות הנתונים" })).toBeVisible({ timeout: 60_000 });
  const meters = page.getByRole("region", { name: "טבלה: מונים בקובץ" });
  await expect(meters.getByRole("row", { name: /502-0000001 צריכה ייצור/ })).toBeVisible();
  await expect(meters.getByRole("row", { name: /739-0000003 צריכה לא נספר/ })).toBeVisible();
  await expectAccessible(page);
  // the reader's question is a 422 the page answers; nothing else may fail
  expect(problems.filter((p) => !/HTTP 422 .*\/v1\/analysis\/meter-file$/.test(p))).toEqual([]);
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
  await page.getByRole("region", { name: "הנחות החברה" }).getByRole("button", { name: "שמירה" }).click();
  await expect(page.getByText("ההנחות נשמרו")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("שיעור היוון (%)")).toHaveValue("6");

  // the company's details and colour for its proposals; a colour too light for text is refused
  const brand = page.getByRole("region", { name: "פרטי החברה ומיתוג" });
  await brand.getByLabel("שם רשום").fill('חברת הדגמה בע"מ');
  await brand.getByLabel("צבע מותג").fill("#ffe066");
  await expect(brand.getByText("הצבע בהיר מדי לטקסט על רקע לבן. בחרו צבע כהה יותר.")).toBeVisible();
  await brand.getByLabel("צבע מותג").fill("#0b5394");
  await brand.getByRole("button", { name: "שמירה" }).click();
  await expect(page.getByText("פרטי החברה נשמרו")).toBeVisible();
  await expectAccessible(page);
  expect(problems).toEqual([]);
});

test("an owner invites a colleague, who joins by the link and can be deactivated", async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name !== "desktop", "runs once, on desktop");
  const problems = watchProblems(page);
  const { invitee } = demoSession();
  await signIn(page);
  await page.getByRole("link", { name: "הגדרות" }).first().click();
  await page.getByRole("button", { name: "הזמנת משתמש" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel('דוא"ל').fill(invitee.email);
  await dialog.getByLabel("מכירות").uncheck();
  await dialog.getByLabel("מהנדס").check();
  await dialog.getByRole("button", { name: "יצירת קישור" }).click();
  const link = (await dialog.locator(".share-url").textContent())!.trim();
  expect(link).toMatch(/\/invite\/[A-Za-z0-9_-]{43}$/);
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "סגירה" }).click();

  const other = await browser.newContext({ locale: "he-IL", timezoneId: "Asia/Jerusalem" });
  const colleague = await other.newPage();
  await colleague.goto(link);
  await colleague.getByLabel("אסימון כניסה").fill(invitee.token);
  await colleague.getByRole("button", { name: "כניסה" }).click();
  await expect(colleague.getByText(/מזמינה אותך להצטרף בתפקיד: מהנדס/)).toBeVisible();
  await expectAccessible(colleague);
  await colleague.getByRole("button", { name: "הצטרפות" }).click();
  await colleague.waitForURL((u) => u.pathname === "/");
  await colleague.getByRole("link", { name: "לקוחות" }).first().click();
  await expect(colleague.getByRole("heading", { name: "לקוחות", level: 1 })).toBeVisible();

  // the owner sees the new member and deactivates them; their next request is refused
  await page.reload();
  const team = page.getByRole("region", { name: "טבלה: צוות" });
  const row = team.getByRole("row", { name: /מוזמנת בדויה/ });
  await expect(row.getByText("מהנדס")).toBeVisible();
  await row.getByRole("button", { name: "השבתה" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "השבתה" }).click();
  await expect(row.getByText("מושבת")).toBeVisible();
  await expectAccessible(page);
  await colleague.reload();
  await expect(colleague.getByText("אין לך הרשאה לפעולה הזו.").first()).toBeVisible();
  await other.close();
  expect(problems).toEqual([]);
});

test("the catalog keeps items, a dated price list and prices", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "runs once, on desktop");
  const problems = watchProblems(page);
  await signIn(page);
  await page.getByRole("navigation", { name: "ניווט ראשי" }).getByRole("link", { name: "קטלוג" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "קטלוג ומחירון" })).toBeVisible();

  await page.getByRole("button", { name: "מחירון חדש" }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("שם המחירון").fill("מחירון בדיקה");
  await dialog.getByLabel("בתוקף מתאריך").fill("2026-01-01");
  await dialog.getByRole("button", { name: "מחירון חדש" }).click();
  await expect(page.getByLabel("מחירון", { exact: true })).toContainText("מחירון בדיקה");

  await page.getByRole("button", { name: "פריט חדש" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("יצרן").fill("יצרן בדוי");
  await dialog.getByLabel("דגם").fill("P-455");
  await dialog.getByLabel(/^הספק \(וואט\)/).fill("455");
  await dialog.getByLabel(/^אורך/).fill("1722");
  await dialog.getByLabel(/^רוחב/).fill("1134");
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "שמירה" }).click();
  const table = page.getByRole("region", { name: "טבלה: קטלוג ומחירון" });
  const row = table.getByRole("row", { name: /P-455/ });
  await expect(row.getByText("אין מחיר")).toBeVisible();

  await row.getByRole("button", { name: "מחיר: יצרן בדוי P-455" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel(/^מחיר מכירה/).fill("520");
  await dialog.getByLabel(/^עלות/).fill("380");
  await expect(dialog.getByText(/מרווח: .*26\.9%/)).toBeVisible();
  await dialog.getByRole("button", { name: "שמירה" }).click();
  await expect(row.getByText("26.9%")).toBeVisible();
  await expectAccessible(page);

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "ייצוא ל-Excel" }).click();
  const exported = await download;
  expect(exported.suggestedFilename()).toBe("קטלוג ומחירון.xlsx");

  // the exported workbook reads back with nothing to change
  await page.getByRole("button", { name: "ייבוא מ-Excel" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel(/קובץ Excel/).setInputFiles((await exported.path())!);
  await dialog.getByRole("button", { name: "בדיקת הקובץ" }).click();
  await expect(dialog.getByText("אין מה לשנות: הקטלוג כבר תואם לקובץ.")).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "ביטול" }).click();

  // a design priced from the catalog: the panels set its size and the roof check runs
  const lists = await callApi<{ items: { id: string; name: string }[] }>(
    page,
    "GET",
    "/v1/catalog/price-lists",
  );
  const listId = lists.items.find((l) => l.name === "מחירון בדיקה")!.id;
  const inverter = await callApi<{ id: string }>(page, "POST", "/v1/catalog/items", {
    category: "inverter",
    manufacturer: "יצרן בדוי",
    model: "G-20",
    specs: { type: "grid", acKw: 20, mpptCount: 2, phases: 3, maxDcAcRatio: 1.3 },
  });
  await callApi(page, "PUT", `/v1/catalog/price-lists/${listId}/prices/${inverter.id}`, { saleIls: 9_000 });
  const customer = await callApi<{ id: string }>(page, "POST", "/v1/customers", {
    kind: "business",
    name: "עסק לבדיקת כתב כמויות (בדוי)",
    vatReclaim: true,
  });
  const site = await callApi<{ id: string }>(page, "POST", `/v1/customers/${customer.id}/sites`, {
    name: "גג",
    roofAreaM2: 60,
  });
  const project = await callApi<{ id: string }>(page, "POST", "/v1/projects", {
    customerId: customer.id,
    siteId: site.id,
    title: "מערכת מהקטלוג",
  });
  await page.goto(`/projects/${project.id}?tab=sizing`);
  await page.getByRole("link", { name: "תכנון חדש" }).click();
  await expect(page.getByLabel("כתב כמויות מהקטלוג")).toBeChecked();
  const add = page.getByRole("group", { name: "הוספת פריט מהקטלוג" });
  await add.getByLabel("קטגוריה").selectOption("panel");
  await add.getByLabel("כמות").fill("40");
  await add.getByRole("button", { name: "הוספה" }).click();
  await expect(page.getByLabel(/הספק פאנלים/)).toHaveValue("18.2");
  await expect(page.getByText(/הפאנלים צריכים/)).toBeVisible();
  await expect(page.getByText(/יש פאנלים בכתב הכמויות, אבל אין ממיר/)).toBeVisible();

  // a combination that fits the 60 m² roof, from the catalog's rules
  await page.getByRole("button", { name: "הצעת שילובים" }).click();
  const combos = page.getByRole("group", { name: "הצעת שילובים מהקטלוג" });
  await expect(combos.getByLabel(/שטח גג/)).toHaveValue("60");
  await combos.getByLabel(/הספק סולארי/).fill("10");
  await combos.getByRole("button", { name: "חיפוש שילובים" }).click();
  await expect(combos.getByText(/נמצאו/)).toBeVisible();
  await expectAccessible(page);
  await combos.getByRole("button", { name: /^שימוש בשילוב \D*1\D*$/ }).click();
  // 22 panels of 455 W on one 20 kW inverter
  await expect(page.getByLabel(/הספק פאנלים/)).toHaveValue("10.01");
  await expect(page.getByText("הבדיקות שנתוני הקטלוג מאפשרים לא מצאו בעיה.")).toBeVisible();
  await page.getByLabel(/צריכה שנתית/).fill("40000");
  await page.getByLabel("סוג הנכס").selectOption("office");
  await expectAccessible(page);
  await page.getByRole("button", { name: "חישוב ושמירה" }).click();
  await page.waitForURL(/\/designs\/[0-9a-f-]{36}$/);
  const bom = page.getByRole("region", { name: "טבלה: כתב כמויות" });
  await expect(bom.getByText("יצרן בדוי P-455")).toBeVisible();
  await expect(bom.getByText("יצרן בדוי G-20")).toBeVisible();
  // 22 × 520 + 9,000, before VAT
  await expect(page.getByText("20,440").first()).toBeVisible();
  await expectAccessible(page);
  expect(problems).toEqual([]);
});

test("a sizing run finds the best size and starts a design from it", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "runs once, on desktop");
  const problems = watchProblems(page);
  await signIn(page);
  const customer = await callApi<{ id: string }>(page, "POST", "/v1/customers", {
    kind: "business",
    name: "עסק למידוד (בדוי)",
    vatReclaim: true,
  });
  const site = await callApi<{ id: string }>(page, "POST", `/v1/customers/${customer.id}/sites`, {
    name: "גג",
    roofAreaM2: 220,
  });
  const project = await callApi<{ id: string }>(page, "POST", "/v1/projects", {
    customerId: customer.id,
    siteId: site.id,
    title: "מידוד מערכת",
  });
  await page.goto(`/projects/${project.id}?tab=sizing`);
  await page.getByRole("link", { name: "מציאת גודל מיטבי" }).click();
  // 220 m² at 5.5 m² per kWp
  await expect(page.getByLabel(/הספק סולארי מרבי/)).toHaveValue("40");
  await page.getByLabel(/צריכה שנתית/).fill("90000");
  await page.getByLabel("סוג הנכס").selectOption("office");
  await page.getByLabel(/קיבולת אגירה מרבית/).fill("40");
  await page.getByLabel(/צעד אגירה/).fill("20");
  await page.getByLabel(/מערכת סולארית, לקוו"ט/).fill("2600");
  await page.getByLabel(/^אגירה, לקוט"ש/).fill("1500");
  await expectAccessible(page);
  await page.getByRole("button", { name: "חישוב" }).click();
  await expect(page.getByRole("heading", { name: "הגודל המיטבי", exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByRole("region", { name: "טבלה: כל השילובים שנבדקו" })).toBeVisible();
  await expectAccessible(page);

  // a design from the best size, with the run's costs
  await page.getByRole("link", { name: /תכנון מהגודל הזה \(המיטבי/ }).click();
  await expect(page.getByText(/לפי המידוד/)).toBeVisible();
  await expect(page.getByLabel("סכומים ידניים")).toBeChecked();
  await page.getByRole("button", { name: "חישוב ושמירה" }).click();
  await page.waitForURL(/\/designs\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("(מידוד)");
  expect(problems).toEqual([]);
});

test("a sizing run from the catalog prices whole panels and modules and fills the design's bill", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "runs once, on desktop");
  const problems = watchProblems(page);
  await signIn(page);
  const item = (body: Record<string, unknown>) =>
    callApi<{ id: string }>(page, "POST", "/v1/catalog/items", { manufacturer: "יצרן למידוד", ...body });
  const panel = await item({
    category: "panel",
    model: "P-500E",
    specs: { powerW: 500, lengthMm: 2000, widthMm: 1134, efficiency: 0.22 },
  });
  const inverter = await item({
    category: "inverter",
    model: "H-50E",
    specs: { type: "hybrid", acKw: 50, mpptCount: 4, phases: 3, maxDcAcRatio: 1.5, batteryGroups: ["HVE"] },
  });
  const battery = await item({
    category: "battery",
    model: "B-16E",
    specs: { nominalKwh: 16, depthOfDischarge: 0.9, roundTripEfficiency: 0.92, cRate: 0.5 },
    rules: { maxParallel: 6, maxPerInverter: 6, compatGroup: "HVE" },
  });
  const list = await callApi<{ id: string }>(page, "POST", "/v1/catalog/price-lists", {
    name: "מחירון למידוד",
    validFrom: "2025-03-01",
  });
  for (const [id, saleIls] of [
    [panel.id, 300],
    [inverter.id, 30_000],
    [battery.id, 20_000],
  ] as const) {
    await callApi(page, "PUT", `/v1/catalog/price-lists/${list.id}/prices/${id}`, { saleIls });
  }
  const customer = await callApi<{ id: string }>(page, "POST", "/v1/customers", {
    kind: "business",
    name: "עסק למידוד מהקטלוג (בדוי)",
    vatReclaim: true,
  });
  const project = await callApi<{ id: string }>(page, "POST", "/v1/projects", {
    customerId: customer.id,
    title: "מידוד מהקטלוג",
  });
  await page.goto(`/projects/${project.id}/sizing`);
  await page.getByLabel(/צריכה שנתית/).fill("90000");
  await page.getByLabel("סוג הנכס").selectOption("office");
  await page.getByLabel(/הספק סולארי מרבי/).fill("40");
  await page.getByLabel(/צעד הספק/).fill("20");
  await page.getByLabel(/קיבולת אגירה מרבית/).fill("32");
  await page.getByLabel(/צעד אגירה/).fill("16");
  await page.getByLabel("רכיבים מהקטלוג, במחירי המחירון").check();
  await page.getByLabel("מחירון", { exact: true }).selectOption(list.id);
  await page.getByLabel("דגם פאנל").selectOption(panel.id);
  await page.getByLabel("דגם סוללה").selectOption(battery.id);
  // installation on top of the parts
  await page.getByLabel(/מערכת סולארית, לקוו"ט/).fill("1000");
  await expectAccessible(page);
  await page.getByRole("button", { name: "חישוב" }).click();
  await expect(page.getByRole("heading", { name: "הגודל המיטבי", exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText(/מחירי הרכיבים לפי מחירון למידוד/)).toBeVisible();
  const alternatives = page.getByRole("region", { name: "טבלה: הגודל המיטבי וחלופות קרובות" });
  await expect(alternatives.getByRole("columnheader", { name: "רכיבים" })).toBeVisible();
  await expect(alternatives.getByText(/× יצרן למידוד P-500E/).first()).toBeVisible();
  await expectAccessible(page);

  // the design starts from the parts, at the run's price list
  await page.getByRole("link", { name: /תכנון מהגודל הזה \(המיטבי/ }).click();
  await expect(page.getByLabel("כתב כמויות מהקטלוג")).toBeChecked();
  await expect(page.getByText("יצרן למידוד P-500E").first()).toBeVisible();
  await page.getByRole("button", { name: "חישוב ושמירה" }).click();
  await page.waitForURL(/\/designs\/[0-9a-f-]{36}$/);
  expect(problems).toEqual([]);
});

test("a consumer inventory and bills are compared, and a design is made from the inventory", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "runs once, on desktop");
  const problems = watchProblems(page);
  await signIn(page);
  const customer = await callApi<{ id: string }>(page, "POST", "/v1/customers", {
    kind: "nonProfit",
    name: "ישיבה להערכה (בדויה)",
    vatReclaim: false,
  });
  const project = await callApi<{ id: string }>(page, "POST", "/v1/projects", {
    customerId: customer.id,
    title: "הערכת צריכה",
  });
  await page.goto(`/projects/${project.id}?tab=data`);
  await page.getByRole("link", { name: "מלאי צרכנים", exact: true }).click();
  await page.getByLabel("מכשיר", { exact: true }).fill("מזגן");
  await page.getByLabel("קטגוריה").selectOption("hvac");
  await page.getByLabel("הספק ליחידה").fill("2.5");
  await page.getByLabel("יחידה", { exact: true }).selectOption("kw");
  await page.getByLabel("כמות", { exact: true }).fill("12");
  await page.getByLabel(/אחוז פעולה/).fill("60");
  await page.getByRole("button", { name: "הוספת מכשיר" }).click();
  await page.getByLabel("מכשיר", { exact: true }).nth(1).fill("תאורה");
  await page.getByLabel("הספק ליחידה").nth(1).fill("40");
  await page.getByLabel("כמות", { exact: true }).nth(1).fill("80");
  await page.getByLabel("משעה").nth(1).selectOption("18");
  await page.getByLabel("עד שעה").nth(1).selectOption("2");
  await expect(page.getByText("ההפעלה נמשכת אחרי חצות.")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "שמירה" }).click();
  await page.waitForURL(new RegExp(`/projects/${project.id}\\?tab=data$`));

  await page.getByRole("link", { name: "חשבונות", exact: true }).click();
  await page.getByLabel("סוג הנכס").selectOption("yeshiva_dormitory");
  await page.getByLabel("מחזור החשבון").selectOption("bimonthly");
  for (const [k, kwh] of ["5200", "4800", "6100", "8900", "7700", "5600"].entries()) {
    await page
      .getByLabel(/^קוט"ש /)
      .nth(k)
      .fill(kwh);
  }
  await expectAccessible(page);
  await page.getByRole("button", { name: "שמירה" }).click();
  await page.waitForURL(new RegExp(`/projects/${project.id}\\?tab=data$`));

  await page.getByRole("link", { name: "השוואת מקורות הצריכה" }).click();
  const table = page.getByRole("region", { name: "טבלה: המקורות" });
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(table.getByText("ראשי", { exact: true })).toHaveCount(1);
  await expectAccessible(page);

  await page.goto(`/projects/${project.id}/designs/new`);
  await page.getByLabel("מקור הצריכה").selectOption({ label: "מלאי צרכנים: מלאי צרכנים" });
  await expect(page.getByLabel(/סוג הנכס/)).toHaveCount(0);
  const manual = page.getByLabel("סכומים ידניים");
  if (await manual.count()) await manual.check();
  await page.getByLabel(/הספק פאנלים/).fill("40");
  await page.getByLabel(/עלות המערכת הסולארית/).fill("120000");
  await page.getByRole("button", { name: "חישוב ושמירה" }).click();
  await page.waitForURL(/\/designs\/[0-9a-f-]{36}$/);
  await expect(page.getByText(/לפי מלאי הצרכנים/)).toBeVisible();
  expect(problems).toEqual([]);
});

test("a company copies a proposal template, edits it and makes it the default", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "runs once, on desktop");
  const problems = watchProblems(page);
  await signIn(page);
  await page.goto("/settings");
  const section = page.getByRole("region", { name: "תבניות הצעה" });
  await section.getByRole("button", { name: "שכפול: הצעה מלאה" }).click();
  const dialog = page.getByRole("dialog", { name: "שכפול תבנית" });
  await dialog.getByLabel("שם התבנית").fill("ההצעה של חברת הדגמה");
  await dialog.getByRole("button", { name: "שכפול" }).click();
  await page.waitForURL(/\/settings\/templates\/[0-9a-f-]{36}$/);
  await expect(page.getByText("התבנית שוכפלה. אפשר לערוך את העותק.")).toBeVisible();
  const preview = page.frameLocator('iframe[title="תצוגה מקדימה"]');
  await expect(preview.getByText("לקוח לדוגמה").first()).toBeVisible();
  await expectAccessible(page);

  // a field that does not exist is pointed out while typing, and the preview follows the edits
  await page.getByLabel("סוג המקטע").selectOption("text");
  await page.getByRole("button", { name: "הוספת מקטע" }).click();
  const added = page.getByRole("group", { name: /מקטע\D*9\D*: טקסט/ });
  await added.getByLabel("תוכן").fill("תודה שבחרתם ב-{{company.nam}}.");
  await expect(added.getByText(/שדות שלא קיימים: company\.nam/)).toBeVisible();
  await added.getByLabel("תוכן").fill("תודה שבחרתם ב-{{company.name}}.");
  await expect(preview.getByText(/תודה שבחרתם ב-/)).toBeVisible();
  await page.getByRole("button", { name: "שמירה" }).click();
  await expect(page.getByText("התבנית נשמרה.")).toBeVisible();
  await expectAccessible(page);

  await page.getByRole("link", { name: "חזרה להגדרות" }).click();
  await section.getByRole("button", { name: "ברירת מחדל: ההצעה של חברת הדגמה" }).click();
  await expect(page.getByText("התבנית נקבעה כברירת מחדל להצעות חדשות.")).toBeVisible();
  await expect(section.getByRole("row", { name: /ההצעה של חברת הדגמה/ })).toContainText("ברירת מחדל");
  await expectAccessible(page);

  // the built-in template is shown read-only
  await section.getByRole("link", { name: "צפייה: הצעה מקוצרת" }).click();
  await expect(page.getByText(/זו תבנית מובנית/)).toBeVisible();
  await expect(page.getByRole("button", { name: "שמירה" })).toHaveCount(0);
  await expectAccessible(page);

  // later tests make proposals from the built-in default
  await callApi(page, "PUT", "/v1/proposal-templates/standard/default");
  expect(problems).toEqual([]);
});

test("library pictures show in the catalog and in a proposal (CAT-06, PRO-05)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "runs once, on desktop");
  const problems = watchProblems(page);
  await signIn(page);
  await page.getByRole("navigation", { name: "ניווט ראשי" }).getByRole("link", { name: "קטלוג" }).click();
  await page.getByRole("button", { name: "ספריית התמונות" }).click();
  let dialog = page.getByRole("dialog", { name: "ספריית התמונות" });

  // a picture wider than a page needs: the browser redraws it 1,600 pixels wide before sending it
  const wide = await page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 2400;
    c.height = 1600;
    const x = c.getContext("2d")!;
    const g = x.createLinearGradient(0, 0, 0, 1600);
    g.addColorStop(0, "#1d3557");
    g.addColorStop(1, "#a8dadc");
    x.fillStyle = g;
    x.fillRect(0, 0, 2400, 1600);
    x.fillStyle = "#f1faee";
    x.fillRect(600, 400, 1200, 800);
    const blob = await new Promise<Blob>((resolve) => c.toBlob((b) => resolve(b!), "image/png"));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  await dialog
    .getByLabel("העלאת תמונה")
    .setInputFiles({ name: "התקנה בדויה.png", mimeType: "image/png", buffer: Buffer.from(wide) });
  await expect(page.getByText("התמונה התקנה בדויה נוספה לספרייה.")).toBeVisible();
  await expect(dialog.getByRole("listitem").filter({ hasText: "התקנה בדויה" }).locator("img")).toBeVisible();
  await expectAccessible(page);
  const library = await callApi<{ items: { id: string; name: string; contentType: string }[] }>(
    page,
    "GET",
    "/v1/images",
  );
  const picture = library.items.find((i) => i.name === "התקנה בדויה")!;
  expect(picture.contentType).toBe("image/png");
  const session = demoSession();
  const stored = await (
    await page.request.fetch(`/api/v1/images/${picture.id}/content`, {
      headers: { authorization: `Bearer ${session.token}`, "x-tenant-id": session.tenantId },
    })
  ).body();
  // a PNG's header holds its width and height
  expect([stored.readUInt32BE(16), stored.readUInt32BE(20)]).toEqual([1600, 1067]);
  await dialog.getByRole("button", { name: "סגירה" }).click();

  // a panel with the picture
  await page.getByRole("button", { name: "פריט חדש" }).click();
  dialog = page.getByRole("dialog", { name: "פריט חדש" });
  await dialog.getByLabel("יצרן").fill("יצרן בדוי");
  await dialog.getByLabel("דגם").fill("P-460");
  await dialog.getByLabel(/^הספק \(וואט\)/).fill("460");
  await dialog.getByLabel(/^אורך/).fill("1722");
  await dialog.getByLabel(/^רוחב/).fill("1134");
  const field = dialog.getByRole("group", { name: "תמונת הפריט" });
  await field.getByRole("button", { name: "בחירת תמונה", exact: true }).click();
  await field.getByRole("button", { name: "בחירת התמונה התקנה בדויה" }).click();
  await expect(field.getByRole("img", { name: "התקנה בדויה" })).toBeVisible();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "שמירה" }).click();
  const table = page.getByRole("region", { name: "טבלה: קטלוג ומחירון" });
  await expect(table.getByRole("row", { name: /P-460/ }).locator("img.image-thumb")).toBeVisible();

  // a template showing the library picture and the components' pictures, and a proposal made with it
  const panel = (
    await callApi<{ items: { id: string; model: string }[] }>(page, "GET", "/v1/catalog/items?q=P-460")
  ).items.find((i) => i.model === "P-460")!;
  const lists = await callApi<{ items: { id: string; name: string }[] }>(
    page,
    "GET",
    "/v1/catalog/price-lists",
  );
  const listId =
    lists.items.find((l) => l.name === "מחירון בדיקה")?.id ??
    (
      await callApi<{ id: string }>(page, "POST", "/v1/catalog/price-lists", {
        name: "מחירון בדיקה",
        validFrom: "2026-01-01",
      })
    ).id;
  await callApi(page, "PUT", `/v1/catalog/price-lists/${listId}/prices/${panel.id}`, { saleIls: 540 });
  const copy = await callApi<{ template: { id: string; accent: string; sections: unknown[] } }>(
    page,
    "POST",
    "/v1/proposal-templates",
    { copyFrom: "standard", name: "הצעה עם תמונות" },
  );
  await callApi(page, "PUT", `/v1/proposal-templates/${copy.template.id}`, {
    name: "הצעה עם תמונות",
    accent: copy.template.accent,
    sections: [
      ...copy.template.sections,
      { kind: "image", source: "library", imageId: picture.id, caption: "מערכת שהתקנו" },
      { kind: "image", source: "equipment", size: "half" },
    ],
  });
  const customer = await callApi<{ id: string }>(page, "POST", "/v1/customers", {
    kind: "business",
    name: "עסק לבדיקת תמונות (בדוי)",
    vatReclaim: true,
  });
  const project = await callApi<{ id: string }>(page, "POST", "/v1/projects", {
    customerId: customer.id,
    title: "הצעה עם תמונות",
  });
  const design = await callApi<{ id: string }>(page, "POST", `/v1/projects/${project.id}/designs`, {
    name: "חלופה עם תמונות",
    load: { kind: "annual", annualKwh: 20_000, propertyType: "office" },
    system: { kwp: 1 },
    metering: "selfConsumptionSurplus",
    bom: {
      priceListId: listId,
      lines: [
        { kind: "item", itemId: panel.id, quantity: 20 },
        { kind: "custom", description: "התקנה", capexGroup: "other", quantity: 1, unitPriceIls: 4_000 },
      ],
    },
  });
  const proposal = await callApi<{ id: string }>(page, "POST", `/v1/projects/${project.id}/proposals`, {
    designId: design.id,
    templateId: copy.template.id,
  });
  await page.goto(`/proposals/${proposal.id}`);
  const doc = page.frameLocator('iframe[title="תצוגה של הצעת המחיר"]');
  await expect(doc.getByRole("img", { name: "התקנה בדויה" })).toBeVisible();
  await expect(doc.getByText("מערכת שהתקנו")).toBeVisible();
  await expect(doc.getByRole("img", { name: "יצרן בדוי P-460" })).toBeVisible();
  await expectAccessible(page);

  // the template keeps the picture: deleting it is refused, and the screen says which template
  await page.getByRole("navigation", { name: "ניווט ראשי" }).getByRole("link", { name: "קטלוג" }).click();
  await page.getByRole("button", { name: "ספריית התמונות" }).click();
  dialog = page.getByRole("dialog", { name: "ספריית התמונות" });
  await dialog.getByRole("button", { name: "מחיקה: התקנה בדויה" }).click();
  await dialog
    .getByRole("group", { name: "מחיקה: התקנה בדויה" })
    .getByRole("button", { name: "מחיקה", exact: true })
    .click();
  await expect(dialog.getByText("התבניות שמציגות אותה: הצעה עם תמונות")).toBeVisible();
  await expectAccessible(page);
  expect(problems.filter((p) => !/HTTP 409 .*\/v1\/images\/[0-9a-f-]{36}$/.test(p))).toEqual([]);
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
  // the tab bar holds five; the catalog and settings are linked from the home screen
  await tabs.getByRole("link", { name: "בית" }).click();
  await page.getByRole("navigation", { name: "עוד" }).getByRole("link", { name: "קטלוג" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "קטלוג ומחירון" })).toBeVisible();
  await expectAccessible(page);
  await page.goto("/settings");
  await expectAccessible(page);
  // the template screen fits the phone's width
  await page.goto("/settings/templates/standard");
  await expect(
    page.frameLocator('iframe[title="תצוגה מקדימה"]').getByText("לקוח לדוגמה").first(),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await expectAccessible(page);
  expect(problems).toEqual([]);
});

/** A real 8×8 PNG: enough for a logo and for the browser to make a preview from. */
const PNG_8x8 = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000080000000808020000004b6d29dc0000001149" +
    "444154789c633861a38115310c2d0900767b4b011b3bf9a70000000049454e44ae426082",
  "hex",
);

test("the customer portal works on a phone", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "phone layout");
  const problems = watchProblems(page);
  const c = await callApi<{ id: string }>(page, "POST", "/v1/customers", {
    kind: "individual",
    name: "לקוח פרטי בדוי",
    vatReclaim: false,
    locality: "חיפה",
  });
  const p = await callApi<{ id: string }>(page, "POST", "/v1/projects", {
    customerId: c.id,
    title: "גג ביתי",
  });
  const d = await callApi<{ id: string }>(page, "POST", `/v1/projects/${p.id}/designs`, {
    name: "חלופה 1",
    load: { kind: "annual", annualKwh: 8000, propertyType: "private_home" },
    system: { kwp: 10 },
    metering: "fullSale",
    capexExVat: { pv: 35000 },
  });
  const proposal = await callApi<{ id: string }>(page, "POST", `/v1/projects/${p.id}/proposals`, {
    designId: d.id,
    templateId: "short",
  });
  await callApi(page, "POST", `/v1/proposals/${proposal.id}/submit`);
  const link = await callApi<{ path: string }>(page, "POST", `/v1/proposals/${proposal.id}/links`);
  // the company's look around the document (F-01): its logo and its accent
  const settings = await callApi<{ branding: Record<string, unknown> }>(page, "GET", "/v1/settings/company");
  await callApi(page, "PUT", "/v1/settings/company", {
    ...settings,
    branding: { accent: "#7a1f3d", logoDataUrl: `data:image/png;base64,${PNG_8x8.toString("base64")}` },
  });
  await page.goto(link.path);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("הצעת מחיר");
  await expect(page.getByRole("button", { name: "חתימה על ההצעה" })).toBeVisible();
  await expect(page.locator("img.company-logo")).toBeVisible();
  await expect(page.getByRole("button", { name: "חתימה על ההצעה" })).toHaveCSS(
    "background-color",
    "rgb(122, 31, 61)",
  );
  await callApi(page, "PUT", "/v1/settings/company", settings);
  await expectAccessible(page);
  // the accessibility statement is one link away (F-13)
  await page.getByRole("link", { name: "הצהרת נגישות" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "הצהרת נגישות" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "פנייה בנושא נגישות" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: "חזרה" }).click();
  await expect(page.getByRole("button", { name: "חתימה על ההצעה" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("a customer fills the data form on a phone, and the team gets an estimate and the file", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "mobile", "phone layout");
  const problems = watchProblems(page);
  const c = await callApi<{ id: string }>(page, "POST", "/v1/customers", {
    kind: "nonProfit",
    name: "בית כנסת בדוי",
    vatReclaim: false,
  });
  const p = await callApi<{ id: string }>(page, "POST", "/v1/projects", {
    customerId: c.id,
    title: "גג בית הכנסת",
  });
  const link = await callApi<{ path: string }>(page, "POST", `/v1/projects/${p.id}/intake-links`, {});
  await page.goto(link.path);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("נתוני צריכת חשמל");
  await page.getByLabel("סוג הנכס").selectOption("synagogue");
  await page.getByLabel("מחזור החשבון").selectOption("bimonthly");
  await page
    .getByLabel(/^קוט"ש /)
    .first()
    .fill("900");
  await page
    .getByLabel(/^קוט"ש /)
    .nth(3)
    .fill("1500");
  await page.getByLabel("הוספת קובץ").setInputFiles({
    name: "חשבון.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n% fictional bill\n%%EOF\n"),
  });
  await expect(page.getByRole("button", { name: "הסרה: חשבון.pdf" })).toBeVisible();
  // a photo: the browser makes its preview (B-06)
  await page
    .getByLabel("הוספת קובץ")
    .setInputFiles({ name: "גג.png", mimeType: "image/png", buffer: PNG_8x8 });
  await expect(page.getByRole("button", { name: "הסרה: גג.png" })).toBeVisible();
  await page.getByLabel("להוסיף רשימת מכשירים").check();
  await page.getByLabel("מכשיר", { exact: true }).fill("מזגן");
  await page.getByLabel("הספק ליחידה").fill("3500");
  await expectAccessible(page);
  await page.getByLabel(/אני מסכים\/ה/).check();
  await page.getByRole("button", { name: "שליחה" }).click();
  await expect(page.getByRole("heading", { name: "הנתונים נשלחו" })).toBeVisible();
  await expectAccessible(page);

  const estimates = await callApi<{ items: { kind: string; origin: string }[] }>(
    page,
    "GET",
    `/v1/projects/${p.id}/load-estimates`,
  );
  expect(estimates.items.map((e) => `${e.kind}:${e.origin}`).sort()).toEqual([
    "bills:portal",
    "inventory:portal",
  ]);
  const files = await callApi<{ items: { name: string; origin: string }[] }>(
    page,
    "GET",
    `/v1/projects/${p.id}/files`,
  );
  expect(files.items.map((f) => f.name).sort()).toEqual(["גג.png", "חשבון.pdf"]);
  await signIn(page);
  await page.goto(`/projects/${p.id}?tab=data`);
  await expect(page.getByText("מה הלקוח שלח")).toBeVisible();
  await expect(page.locator("img.file-thumb")).toHaveCount(1);
  await expectAccessible(page);
  expect(problems).toEqual([]);
});

test("search finds a customer from anywhere with the / key", async ({ page }, info) => {
  const problems = watchProblems(page);
  // one customer per layout: both runs share the demo company
  const name = `מפעל לחיפוש ${info.project.name === "mobile" ? "בטלפון" : "במחשב"} (בדוי)`;
  const phone = info.project.name === "mobile" ? "03-555-0288" : "03-555-0199";
  await signIn(page);
  const c = await callApi<{ id: string }>(page, "POST", "/v1/customers", {
    kind: "business",
    name,
    vatReclaim: true,
    phone,
  });
  // the shell listens for the key once it is on screen
  await expect(page.getByRole("link", { name: "חיפוש" })).toBeVisible();
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("/");
  await page.waitForURL(/\/search$/);
  await page.getByLabel("חיפוש לקוח, פרויקט או הצעה").fill(phone.replace(/\D/g, "").slice(1));
  await page.getByRole("link", { name }).click();
  await page.waitForURL(new RegExp(`/customers/${c.id}$`));
  await page.goto("/search?q=" + encodeURIComponent(name.slice(0, 12)));
  await expect(page.getByRole("link", { name })).toBeVisible();
  await expectAccessible(page);
  expect(problems).toEqual([]);
});

test("a company sets its own value for a regulation row, sees it marked, and removes it", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop", "runs once, on desktop");
  const problems = watchProblems(page);
  await signIn(page);
  await page.goto("/settings");
  await page.getByLabel("הוספת ערך של החברה").selectOption("retail.flatTariff.residential");
  const price = page.getByLabel('מחיר לקוט"ש');
  await price.fill("0.7");
  await page.getByLabel("למה, ומה המקור").fill("בדיקה: עדכון תעריף לפי פרסום");
  await expectAccessible(page);
  await page.getByRole("button", { name: "שמירת הערך" }).click();
  await expect(page.getByText("בדיקה: עדכון תעריף לפי פרסום").first()).toBeVisible();
  const table = page.getByRole("region", { name: "טבלה: ערכת הרגולציה לישראל" });
  await expect(table.getByText("הוגדר בחברה").first()).toBeVisible();
  await page.getByRole("button", { name: "הסרה" }).click();
  await expect(page.getByText("אין ערכים של החברה. החישובים לפי ערכי הפלטפורמה.")).toBeVisible();
  expect(problems).toEqual([]);
});
