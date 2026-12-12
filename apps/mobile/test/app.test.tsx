import { fetchFor, legacyPasswordHash, loadSheetScript, type SheetScript } from "@spark/sheet-script/harness";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { FieldProvider } from "../src/field";

// a made-up sheet: the real script (apps/sheet-script/Code.gs) in the Apps Script test double
const URL = "https://script.google.com/macros/s/AKfyTEST-field/exec";
const EDITOR = ["עורכת", "סיסמה-ארוכה-1"] as const;
const VIEWER = ["צופה", "סיסמה-ארוכה-2"] as const;

function deployed(): SheetScript {
  const s = loadSheetScript();
  s.properties.set("BS_AUTH_PEPPER", "pepper-for-tests");
  const user = (name: string, role: string, salt: string, password: string) => [
    name,
    "",
    role,
    salt,
    legacyPasswordHash("pepper-for-tests", salt, password),
    "כן",
    "2026-11-24T18:04:08.812Z",
  ];
  s.book.tab("משתמשים", [
    ["שם משתמש", "אימייל Google", "תפקיד", "salt", "hash", "פעיל", "נוצר"],
    user(EDITOR[0], "editor", "salt-1", EDITOR[1]),
    user(VIEWER[0], "viewer", "salt-2", VIEWER[1]),
  ]);
  s.run("setupV3_oneTime");
  return s;
}
const asEditor = (s: SheetScript, action: string, arg: unknown) => {
  const token = (s.post({ action: "login", args: [...EDITOR] }).result as { token: string }).token;
  const r = s.post({ action, args: [arg], token });
  expect(r).toMatchObject({ ok: true });
  return r.result as { tables: Record<string, Record<string, unknown>[]> };
};
const rows = (s: SheetScript, table: string) => asEditor(s, "pull", {}).tables[table]!;
const plain = (s: string | null) => (s ?? "").replace(/[⁦-⁩]/g, "");

let sheet: SheetScript;
beforeEach(() => {
  sheet = deployed();
  vi.stubGlobal("fetch", fetchFor(sheet, URL));
  window.location.hash = "";
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function connect(user: readonly [string, string] = EDITOR) {
  const u = userEvent.setup();
  render(
    <FieldProvider>
      <App />
    </FieldProvider>,
  );
  await u.type(await screen.findByLabelText(/כתובת הגיליון/), URL);
  await u.type(screen.getByLabelText("שם משתמש"), user[0]);
  await u.type(screen.getByLabelText("סיסמה"), user[1]);
  await u.click(screen.getByRole("button", { name: "התחברות" }));
  await screen.findByRole("heading", { name: "לקוחות" });
  return u;
}

describe("the field app against the sheet", () => {
  it("adds a customer, a project and a note, and the rows are in the sheet, also after the session expires", async () => {
    const u = await connect();
    await u.click(screen.getByRole("link", { name: "לקוח חדש" }));
    await u.type(screen.getByLabelText("שם"), "משפחת בדויה");
    await u.type(screen.getByLabelText(/^טלפון/), "050-1234567");
    await u.click(screen.getByRole("button", { name: "שמירה" }));
    await screen.findByRole("heading", { name: "משפחת בדויה" });
    expect(screen.getByRole("link", { name: "וואטסאפ" }).getAttribute("href")).toBe(
      "https://wa.me/972501234567",
    );

    // the sheet's session lasts six hours; the device token renews it without the password
    sheet.advance(7 * 3600_000);
    await u.click(screen.getByRole("link", { name: "פרויקט חדש" }));
    await u.type(screen.getByLabelText("כותרת"), "גג המחסן");
    await u.click(screen.getByRole("button", { name: "שמירה" }));
    await screen.findByRole("heading", { name: "גג המחסן" });
    await u.type(screen.getByLabelText("תוכן"), "נפגשנו באתר");
    await u.click(screen.getByRole("button", { name: "הוספה ליומן" }));
    await screen.findByText("נפגשנו באתר");

    const [customer] = rows(sheet, "customers");
    expect(customer).toMatchObject({ name: "משפחת בדויה", phone: "050-1234567", kind: "individual" });
    expect(rows(sheet, "projects")).toMatchObject([
      { customerId: customer!.id, title: "גג המחסן", stage: "lead" },
    ]);
    expect(rows(sheet, "activities")).toMatchObject([{ kind: "note", text: "נפגשנו באתר" }]);
  });

  it("keeps a quick estimate in the project, marked as an estimate", async () => {
    asEditor(sheet, "upsert", { table: "customers", rows: [{ id: "c-1", name: "לקוח לדוגמה" }] });
    asEditor(sheet, "upsert", {
      table: "projects",
      rows: [{ id: "p-1", customerId: "c-1", title: "גג לדוגמה", annualKwh: 30000, roofAreaM2: 200 }],
    });
    // made-up assumptions in the shape the computer's SPARK writes
    asEditor(sheet, "upsert", {
      table: "settings",
      rows: [
        {
          id: "estimate",
          value: {
            vatRate: 0.18,
            staircase: { tiers: [{ fromKw: 0, toKw: 100, rate: 40 }], maxKw: 300 },
            residentialPriceIlsExclVat: 0.5,
            m2PerKwp: 6,
            yieldKwhPerKwp: 1500,
          },
        },
      ],
    });
    const u = await connect();
    await u.click(await screen.findByRole("link", { name: /לקוח לדוגמה/ }));
    await u.click(await screen.findByRole("link", { name: /גג לדוגמה/ }));
    await u.click(screen.getByRole("link", { name: "הערכה מהירה" }));
    await u.type(screen.getByLabelText(/עלות מערכת/), "4000");
    await u.click(screen.getByRole("button", { name: "חישוב" }));
    const result = await screen.findByRole("region", { name: /התוצאה/ });
    expect(plain(result.textContent)).toContain('20 קוו"ט');
    await u.click(within(result).getByRole("button", { name: "שמירה בפרויקט" }));
    await screen.findByRole("heading", { name: "גג לדוגמה" });

    expect(rows(sheet, "designs")).toMatchObject([
      { projectId: "p-1", kind: "estimate", pvKwp: 20, annualPvKwh: 30000, capexExVatIls: 80000 },
    ]);
  });

  it("shows the phone's copy without a connection, and signing out removes it", async () => {
    asEditor(sheet, "upsert", { table: "customers", rows: [{ id: "c-1", name: "לקוח שמור" }] });
    const u = await connect();
    await screen.findByText("לקוח שמור");
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
    await u.click(screen.getByRole("button", { name: "רענון" }));
    expect(await screen.findByText(/אין חיבור לגיליון/)).toBeTruthy();
    expect(screen.getByText("לקוח שמור")).toBeTruthy();

    await u.click(screen.getByRole("link", { name: "חיבור" }));
    await u.click(screen.getByRole("button", { name: "התנתקות" }));
    await u.click(
      within(screen.getByRole("group", { name: "התנתקות" })).getByRole("button", { name: "התנתקות" }),
    );
    await screen.findByRole("heading", { name: "חיבור לגיליון של החברה" });
    expect(localStorage.getItem("spark.field.cache")).toBeNull();
    expect(localStorage.getItem("spark.field.connection")).toBeNull();
  });

  it("offers no changes to a view-only user", async () => {
    asEditor(sheet, "upsert", { table: "customers", rows: [{ id: "c-1", name: "לקוח לצפייה" }] });
    const u = await connect(VIEWER);
    await u.click(await screen.findByRole("link", { name: /לקוח לצפייה/ }));
    await screen.findByRole("heading", { name: "לקוח לצפייה" });
    expect(screen.queryByRole("link", { name: "לקוח חדש" })).toBeNull();
    expect(screen.queryByRole("link", { name: "עריכה" })).toBeNull();
    expect(screen.queryByRole("link", { name: "פרויקט חדש" })).toBeNull();
  });
});
