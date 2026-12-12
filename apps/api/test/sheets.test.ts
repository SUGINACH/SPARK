import { randomBytes } from "node:crypto";
import { fetchFor, firstVersionSheet, loadSheetScript, type SheetScript } from "@spark/sheet-script/harness";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

/**
 * Sync with a company's Google Sheet, against the sheet's own script (apps/sheet-script) running on an
 * in-memory sheet that started in the first version's layout and was moved to the new one.
 */
const URL = "https://script.google.com/macros/s/AKfyTEST-sheet_1/exec";
const PASSWORD = "סיסמת-בדיקה-ארוכה";

let env: TestEnv;
let owner: Client;
let sheet: SheetScript;
const phone = () => {
  // the phone app: the same script, signed in as the same sheet user
  const token = (sheet.post({ action: "login", args: ["איש-מכירות", PASSWORD] }).result as { token: string })
    .token;
  return (action: string, arg: unknown) => {
    const r = sheet.post({ action, token, args: [arg] });
    expect(r.ok).toBe(true);
    return r.result as { results: { id: string; status: string; version: number }[] };
  };
};
const tab = (name: string) => sheet.book.getSheetByName(name)!.records();

beforeAll(async () => {
  sheet = firstVersionSheet(loadSheetScript({ now: Date.now() - 3600_000 }));
  sheet.run("migrateFromV2_oneTime");
  sheet.run("upsertUser_", "איש-מכירות", PASSWORD, "", "editor");
  sheet.run("upsertUser_", "צופה", PASSWORD, "", "viewer");
  env = await createTestEnv({ sheets: { key: randomBytes(32), fetch: fetchFor(sheet, URL) } });
  owner = await env.as("owner-a", env.tenantA);
});
afterAll(async () => env.close());

describe("connecting a company to its Google Sheet", () => {
  it("is for owners and admins", async () => {
    const sales = await env.as("sales-a", env.tenantA);
    expect((await sales("GET", "/v1/integrations/sheets")).statusCode).toBe(403);
    expect((await owner("GET", "/v1/integrations/sheets")).json()).toEqual({
      available: true,
      connected: false,
    });
  });

  it("refuses another address and a wrong password, and keeps no password", async () => {
    const bad = await owner("PUT", "/v1/integrations/sheets", {
      url: "https://example.com/macros/s/x/exec",
      username: "איש-מכירות",
      password: PASSWORD,
    });
    expect(bad.statusCode).toBe(400);
    const wrong = await owner("PUT", "/v1/integrations/sheets", {
      url: URL,
      username: "איש-מכירות",
      password: "לא-זו",
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error.code).toBe("SHEET_BAD_CREDENTIALS");

    const r = await owner("PUT", "/v1/integrations/sheets", {
      url: URL,
      username: "איש-מכירות",
      password: PASSWORD,
      defaultCustomerKind: "nonProfit",
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({
      connected: true,
      username: "איש-מכירות",
      role: "editor",
      lastSync: null,
    });
    // the sheet knows the device; this side keeps its token sealed, and never the password
    const device = tab("מכשירים").find((d) => d["מכשיר"] === "SPARK חברה א (בדויה)")!;
    expect(device["בוטל"]).toBe("");
    const stored = JSON.stringify(await env.admin.queryRaw("select * from sheet_connections"));
    expect(stored).not.toContain(PASSWORD);
    expect(stored).not.toContain(String(device["מזהה"]));
    expect(stored).toMatch(/"device_token_sealed":"v1\./);
  });

  it("checks the connection", async () => {
    expect((await owner("POST", "/v1/integrations/sheets/test")).json()).toEqual({
      version: "3.0.0",
      username: "איש-מכירות",
      role: "editor",
    });
  });
});

describe("syncing", () => {
  it("takes customers, projects, notes and the price list the sheet holds", async () => {
    const r = await owner("POST", "/v1/integrations/sheets/sync");
    expect(r.statusCode).toBe(200);
    const s = r.json();
    expect(s.pulled).toEqual({
      customers: { created: 2, updated: 0 },
      projects: { created: 3, updated: 0 },
      items: { created: 3, updated: 0 },
    });
    // the inverter and the battery lack specs this side requires: they wait in the sheet
    expect(
      s.skipped
        .filter((x: { code: string }) => x.code === "specs_incomplete")
        .map((x: { detail: string }) => x.detail),
    ).toEqual(["specs.mpptCount, specs.phases", "specs.depthOfDischarge, specs.cRate"]);
    // the old totals and each project's notes became notes in the projects' activity
    expect(s.notes).toBe(5);

    const customers = (await owner("GET", "/v1/customers")).json().items as {
      id: string;
      name: string;
      phone: string;
      kind: string;
    }[];
    const a = customers.find((c) => c.name === "לקוח בדוי א")!;
    expect(a).toMatchObject({ phone: "0505333115", kind: "nonProfit" });
    const detail = (await owner("GET", `/v1/customers/${a.id}`)).json();
    expect(detail.sites).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "אתר", address: "רחוב בדוי 1", roofAreaM2: 100 }),
      ]),
    );
    const ofA = (await owner("GET", `/v1/projects?customerId=${a.id}`)).json().items as {
      id: string;
      title: string;
    }[];
    expect(ofA.map((p) => p.title).sort()).toEqual(["מחסן", "פרויקט לקוח בדוי א"]);
    const project = ofA.find((p) => p.title === "פרויקט לקוח בדוי א")!;
    const full = (await owner("GET", `/v1/projects/${project.id}`)).json();
    expect(full.stage).toBe("proposal");
    const texts = full.activities.map((x: { text: string }) => x.text).join("\n---\n");
    expect(texts).toContain("גג רעפים\nטופס 4: כן");
    expect(texts).toContain("מזהה במערכת הקודמת: BS-2944");
    expect(texts).toContain('עלות לפני מע"מ: 3,500 ₪');
    expect(texts).toContain('"תשואה" במערכת הקודמת: 440.80%');

    const items = (await owner("GET", "/v1/catalog/items")).json().items as {
      model: string;
      price: { saleIls: number } | null;
    }[];
    expect(items.map((i) => [i.model, i.price?.saleIls])).toEqual(
      expect.arrayContaining([
        ["PV-550", 600],
        ["התקנה בסיסית", 10000],
        ["כבל 6 ממ", 12],
      ]),
    );
    // nothing changed here, so nothing went back
    expect(s.pushed.customers).toEqual({ created: 0, updated: 0, deleted: 0 });
    expect(s.pushed.settings).toEqual({ created: 1, updated: 0, deleted: 0 });
  });

  it("sends what changed here, with this side's ids, and takes the phone's changes back", async () => {
    const c = (
      await owner("POST", "/v1/customers", { ...customer("לקוח חדש בדוי"), phone: "052-1234567" })
    ).json();
    const p = (await owner("POST", "/v1/projects", { customerId: c.id, title: "פרויקט חדש בדוי" })).json();
    let s = (await owner("POST", "/v1/integrations/sheets/sync")).json();
    expect(s.pushed.customers.created).toBe(1);
    expect(s.pushed.projects.created).toBe(1);
    expect(tab("לקוחות").find((r) => r["מזהה"] === c.id)).toMatchObject({
      שם: "לקוח חדש בדוי",
      טלפון: "052-1234567",
      גרסה: 1,
    });

    // the phone adds a call to the project, and moves it on
    sheet.advance(60_000);
    const call = phone();
    const added = call("upsert", {
      table: "activities",
      rows: [{ projectId: p.id, kind: "call", text: "שיחה עם הלקוח מהשטח" }],
    });
    call("upsert", { table: "projects", rows: [{ id: p.id, baseVersion: 1, stage: "survey" }] });
    s = (await owner("POST", "/v1/integrations/sheets/sync")).json();
    expect(s.pulled).toMatchObject({
      activities: { created: 1, updated: 0 },
      projects: { created: 0, updated: 1 },
    });
    const after = (await owner("GET", `/v1/projects/${p.id}`)).json();
    expect(after.stage).toBe("survey");
    expect(
      after.activities.map((x: { id: string; text: string }) => [x.id === added.results[0]!.id, x.text]),
    ).toEqual(
      expect.arrayContaining([
        [true, "שיחה עם הלקוח מהשטח"],
        [false, "lead → survey: מהגיליון"],
      ]),
    );

    // a change here goes out as an update of the same row
    await owner("PATCH", `/v1/customers/${c.id}`, { locality: "חיפה" });
    s = (await owner("POST", "/v1/integrations/sheets/sync")).json();
    expect(s.pushed.customers).toEqual({ created: 0, updated: 1, deleted: 0 });
    expect(tab("לקוחות").find((r) => r["מזהה"] === c.id)).toMatchObject({ יישוב: "חיפה", גרסה: 2 });
    // and a sync with nothing new sends nothing
    s = (await owner("POST", "/v1/integrations/sheets/sync")).json();
    expect(
      Object.values(s.pushed).every(
        (x) => (x as { created: number; updated: number }).created + (x as { updated: number }).updated === 0,
      ),
    ).toBe(true);
  });

  it("keeps the later change when both sides changed a row", async () => {
    const c = (await owner("POST", "/v1/customers", customer("לקוח בדוי לשתי עריכות"))).json();
    await owner("POST", "/v1/integrations/sheets/sync");
    // here first, then the phone a minute later: the phone's change wins
    await owner("PATCH", `/v1/customers/${c.id}`, { locality: "עכו" });
    sheet.clock.now = Date.now() + 60_000;
    phone()("upsert", { table: "customers", rows: [{ id: c.id, baseVersion: 1, locality: "צפת" }] });
    const s = (await owner("POST", "/v1/integrations/sheets/sync")).json();
    expect(s.conflicts).toEqual([{ table: "customers", id: c.id, kept: "sheet" }]);
    expect((await owner("GET", `/v1/customers/${c.id}`)).json().locality).toBe("צפת");
  });

  it("erases a customer's details in the sheet when they are erased here, and marks a deleted one", async () => {
    const erased = (
      await owner("POST", "/v1/customers", { ...customer("לקוחה למחיקת פרטים"), phone: "0541112222" })
    ).json();
    const project = (
      await owner("POST", "/v1/projects", { customerId: erased.id, title: "הבית של הלקוחה" })
    ).json();
    const call = (
      await owner("POST", `/v1/projects/${project.id}/activities`, {
        kind: "call",
        text: "ביקשה שנתקשר לנייד שלה",
      })
    ).json();
    const removed = (await owner("POST", "/v1/customers", customer("לקוח שיימחק"))).json();
    await owner("POST", "/v1/integrations/sheets/sync");
    expect(tab("פעילות").find((r) => r["מזהה"] === call.id)!["תוכן"]).toBe("ביקשה שנתקשר לנייד שלה");
    expect((await owner("POST", `/v1/customers/${erased.id}/erase`, { confirm: true })).statusCode).toBe(200);
    expect((await owner("DELETE", `/v1/customers/${removed.id}`)).statusCode).toBe(204);
    const s = (await owner("POST", "/v1/integrations/sheets/sync")).json();
    expect(s.pushed.customers).toMatchObject({ updated: 1, deleted: 2 });
    const rows = tab("לקוחות");
    const e = rows.find((r) => r["מזהה"] === erased.id)!;
    expect(e).toMatchObject({ שם: "-", טלפון: "", נמחק: "כן" });
    expect(rows.find((r) => r["מזהה"] === removed.id)!["נמחק"]).toBe("כן");
    // the project and its activity go too, without what they said
    expect(tab("פרויקטים").find((r) => r["מזהה"] === project.id)).toMatchObject({ כותרת: "-", נמחק: "כן" });
    expect(tab("פעילות").find((r) => r["מזהה"] === call.id)).toMatchObject({ תוכן: "-", נמחק: "כן" });
  });

  it("sends the phone what its quick estimate needs, without costs or margins", async () => {
    const settings = tab("הגדרות").find((r) => r["מזהה"] === "estimate")!;
    const value = JSON.parse(String(settings["ערך (JSON)"]));
    expect(value).toMatchObject({ vatRate: 0.18, m2PerKwp: 5.5, yieldKwhPerKwp: 1600 });
    expect(value.staircase.tiers.length).toBeGreaterThan(0);
    expect(JSON.stringify(tab("פריטים"))).not.toMatch(/cost|margin|supplier|עלות/i);
  });

  it("adds a sample project and sends it to the sheet in one step", async () => {
    const r = await owner("POST", "/v1/integrations/sheets/sample");
    expect(r.statusCode).toBe(201);
    const { customerId, projectId, sync } = r.json();
    expect(sync.pushed.projects.created).toBe(1);
    expect(tab("לקוחות").find((x) => x["מזהה"] === customerId)).toMatchObject({ שם: "לקוח לדוגמה (SPARK)" });
    expect(tab("פרויקטים").find((x) => x["מזהה"] === projectId)).toMatchObject({
      כותרת: 'פרויקט לדוגמה: מערכת 50 קוו"ט ואגירה',
      'שטח גג (מ"ר)': 300,
      שלב: "ליד",
    });
    expect(
      tab("פעילות").some(
        (x) => x["מזהה פרויקט"] === projectId && String(x["תוכן"]).startsWith("פרויקט לדוגמה"),
      ),
    ).toBe(true);
  });

  it("is the company's alone", async () => {
    const other = await env.as("owner-b", env.tenantB);
    expect((await other("GET", "/v1/integrations/sheets")).json()).toEqual({
      available: true,
      connected: false,
    });
    expect((await other("POST", "/v1/integrations/sheets/sync")).statusCode).toBe(404);
    expect(
      (
        await env.admin.queryRaw<{ n: number }>(
          "select count(*)::int as n from sheet_sync_state where tenant_id = $1",
          [env.tenantB],
        )
      )[0]!.n,
    ).toBe(0);
  });

  it("disconnects by signing the device out of the sheet", async () => {
    expect((await owner("DELETE", "/v1/integrations/sheets")).statusCode).toBe(204);
    expect(tab("מכשירים").find((d) => d["מכשיר"] === "SPARK חברה א (בדויה)")!["בוטל"]).toBe("כן");
    expect((await owner("GET", "/v1/integrations/sheets")).json()).toEqual({
      available: true,
      connected: false,
    });
    expect((await owner("POST", "/v1/integrations/sheets/sync")).statusCode).toBe(404);
  });
});

describe("an installation without a sealing key", () => {
  it("does not offer the connection", async () => {
    const plain = await createTestEnv();
    const o = await plain.as("owner-a", plain.tenantA);
    expect((await o("GET", "/v1/integrations/sheets")).json()).toEqual({
      available: false,
      connected: false,
    });
    const r = await o("PUT", "/v1/integrations/sheets", { url: URL, username: "x", password: "y" });
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe("SHEETS_NOT_CONFIGURED");
    await plain.close();
  });
});
