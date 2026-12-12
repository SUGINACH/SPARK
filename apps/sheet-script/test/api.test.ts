import { describe, expect, it } from "vitest";
import { legacyPasswordHash, loadSheetScript, type ScriptResponse, type SheetScript } from "../harness";

/** A sheet with the v3 tabs and two users of the first version's format (same pepper, same hash). */
function deployed(): SheetScript {
  const s = loadSheetScript();
  s.properties.set("BS_AUTH_PEPPER", "pepper-from-the-first-version");
  s.properties.set("BS_API_KEY", "11111111111111111111111111111111");
  s.book.tab("משתמשים", [
    ["שם משתמש", "אימייל Google", "תפקיד", "salt", "hash", "פעיל", "נוצר"],
    [
      "עורכת",
      "",
      "editor",
      "salt-1",
      legacyPasswordHash("pepper-from-the-first-version", "salt-1", "סיסמה-ארוכה-1"),
      "כן",
      "2026-11-24T18:04:08.812Z",
    ],
    [
      "צופה",
      "",
      "viewer",
      "salt-2",
      legacyPasswordHash("pepper-from-the-first-version", "salt-2", "סיסמה-ארוכה-2"),
      "כן",
      "2026-11-24T18:04:08.812Z",
    ],
  ]);
  s.run("setupV3_oneTime");
  return s;
}

const ok = <T>(r: ScriptResponse): T => {
  expect(r).toMatchObject({ ok: true });
  return r.result as T;
};
const signIn = (s: SheetScript, user = "עורכת", password = "סיסמה-ארוכה-1") =>
  ok<{ token: string; role: string }>(s.post({ action: "login", args: [user, password] })).token;

interface Result {
  id: string;
  status: string;
  version?: number;
  stale?: boolean;
  code?: string;
  field?: string;
}

describe("the sheet's data server, version 3", () => {
  it("answers a liveness check and a ping without signing in, and nothing else", () => {
    const s = deployed();
    expect(s.get()).toMatchObject({ ok: true, result: { service: "spark-sheet-api", version: "3.0.0" } });
    expect(s.post({ action: "ping" })).toMatchObject({
      ok: true,
      result: { login: { password: true, google: false } },
    });
    expect(s.post({ action: "pull", args: [{}] })).toMatchObject({ ok: false, code: "unauthorized" });
    expect(s.post("not json")).toMatchObject({ ok: false, code: "bad_request" });
  });

  it("drops the first version's service key, so it opens nothing", () => {
    const s = deployed();
    expect(s.properties.has("BS_API_KEY")).toBe(false);
    expect(s.post({ action: "pull", key: "11111111111111111111111111111111", args: [{}] })).toMatchObject({
      ok: false,
      code: "unauthorized",
    });
  });

  it("signs in the first version's users with their passwords, and locks out guessing", () => {
    const s = deployed();
    expect(signIn(s)).toMatch(/^[0-9a-f]{64}$/);
    for (let i = 0; i < 5; i++) {
      expect(s.post({ action: "login", args: ["צופה", "לא-הסיסמה-הנכונה"] })).toMatchObject({
        code: "bad_credentials",
      });
    }
    expect(s.post({ action: "login", args: ["צופה", "סיסמה-ארוכה-2"] })).toMatchObject({ code: "locked" });
    s.advance(16 * 60 * 1000);
    expect(signIn(s, "צופה", "סיסמה-ארוכה-2")).toBeTruthy();
  });

  it("keeps a session for six hours, and a viewer only reads", () => {
    const s = deployed();
    const viewer = signIn(s, "צופה", "סיסמה-ארוכה-2");
    expect(ok(s.post({ action: "whoami", token: viewer }))).toEqual({
      username: "צופה",
      role: "viewer",
      method: "password",
    });
    expect(
      s.post({ action: "upsert", token: viewer, args: [{ table: "customers", rows: [{ name: "x" }] }] }),
    ).toMatchObject({
      code: "forbidden",
    });
    s.advance(6 * 3600 * 1000 + 1000);
    expect(s.post({ action: "whoami", token: viewer })).toMatchObject({ code: "session_expired" });
  });

  it("remembers a device for 90 days with a token kept only as a hash, until it is revoked", () => {
    const s = deployed();
    const r = ok<{ token: string; deviceToken: string }>(
      s.post({ action: "login", args: ["עורכת", "סיסמה-ארוכה-1", { name: "טלפון בדוי", remember: true }] }),
    );
    const [id, secret] = r.deviceToken.split(".");
    const devices = s.book.getSheetByName("מכשירים")!.records();
    expect(devices).toHaveLength(1);
    expect(devices[0]).toMatchObject({ מזהה: id, "שם משתמש": "עורכת", מכשיר: "טלפון בדוי", בוטל: "" });
    expect(JSON.stringify(devices)).not.toContain(secret);

    const again = ok<{ token: string; method: string }>(s.post({ action: "refresh", args: [r.deviceToken] }));
    expect(again.method).toBe("device");
    expect(s.post({ action: "refresh", args: [`${id}.wrong`] })).toMatchObject({ code: "device_expired" });
    // signing out of the device revokes it
    expect(s.post({ action: "logout", token: again.token, args: [r.deviceToken] })).toMatchObject({
      ok: true,
    });
    expect(s.post({ action: "refresh", args: [r.deviceToken] })).toMatchObject({ code: "device_expired" });

    const other = ok<{ deviceToken: string }>(
      s.post({ action: "login", args: ["עורכת", "סיסמה-ארוכה-1", { name: "מחשב", remember: true }] }),
    ).deviceToken;
    s.advance(91 * 24 * 3600 * 1000);
    expect(s.post({ action: "refresh", args: [other] })).toMatchObject({ code: "device_expired" });
  });

  it("creates rows with ids, versions and text that stays text", () => {
    const s = deployed();
    const token = signIn(s);
    const created = ok<{ results: Result[] }>(
      s.post({
        action: "upsert",
        token,
        args: [
          {
            table: "customers",
            rows: [
              {
                id: "c-1",
                kind: "nonProfit",
                name: '=IMPORTXML("http://example.com")',
                phone: "0501234567",
                vatReclaim: false,
                notes: "+972 בדיקה",
              },
            ],
          },
        ],
      }),
    ).results;
    expect(created).toEqual([{ id: "c-1", status: "created", version: 1, stale: false }]);
    const sheet = s.book.getSheetByName("לקוחות")!;
    const [row] = sheet.records();
    // no formula, no number: the value as typed
    expect(row).toMatchObject({
      מזהה: "c-1",
      סוג: 'מלכ"ר / מוסד',
      שם: '=IMPORTXML("http://example.com")',
      טלפון: "0501234567",
      'מקזז מע"מ': "לא",
      גרסה: 1,
      "עודכן על ידי": "עורכת",
      נמחק: "",
    });
    expect(sheet.rows.flat().some((c) => typeof c === "object" && c !== null && "formula" in c)).toBe(false);

    const project = ok<{ results: Result[] }>(
      s.post({
        action: "upsert",
        token,
        args: [
          {
            table: "projects",
            rows: [{ customerId: "c-1", title: "גג בדוי", roofAreaM2: 120.5, stage: "survey" }],
          },
        ],
      }),
    ).results[0]!;
    expect(project.status).toBe("created");
    expect(project.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(s.book.getSheetByName("פרויקטים")!.records()[0]).toMatchObject({
      "מזהה לקוח": "c-1",
      'שטח גג (מ"ר)': 120.5,
      שלב: "סקר אתר",
    });
  });

  it("refuses what does not fit the schema, row by row", () => {
    const s = deployed();
    const token = signIn(s);
    s.post({
      action: "upsert",
      token,
      args: [{ table: "customers", rows: [{ id: "c-1", name: "לקוח בדוי" }] }],
    });
    const results = ok<{ results: Result[] }>(
      s.post({
        action: "upsert",
        token,
        args: [
          {
            table: "projects",
            rows: [
              { title: "בלי לקוח" },
              { customerId: "no-such-customer", title: "לקוח שלא קיים" },
              { customerId: "c-1", title: "שדה זר", secret: 1 },
              { customerId: "c-1", title: "x", roofAreaM2: "120" },
              { customerId: "c-1", title: "x", stage: "unknown" },
            ],
          },
        ],
      }),
    ).results;
    expect(results.map((r) => [r.status, r.code, r.field])).toEqual([
      ["error", "required", "customerId"],
      ["error", "ref_not_found", "customerId"],
      ["error", "unknown_field", "secret"],
      ["error", "invalid_value", "roofAreaM2"],
      ["error", "invalid_value", "stage"],
    ]);
    expect(s.post({ action: "upsert", token, args: [{ table: "secrets", rows: [{}] }] })).toMatchObject({
      code: "unknown_table",
    });
  });

  it("updates only the fields sent, and says when the row changed since the client read it", () => {
    const s = deployed();
    const token = signIn(s);
    const upsert = (rows: unknown[]) =>
      ok<{ results: Result[] }>(s.post({ action: "upsert", token, args: [{ table: "customers", rows }] }))
        .results;
    upsert([{ id: "c-1", name: "לקוח בדוי", phone: "0501234567" }]);
    expect(upsert([{ id: "c-1", baseVersion: 1, phone: "0527654321" }])).toEqual([
      { id: "c-1", status: "updated", version: 2, stale: false },
    ]);
    // another device still holds version 1: its change is written, and it is told to read again
    expect(upsert([{ id: "c-1", baseVersion: 1, notes: "מהטלפון" }])).toEqual([
      { id: "c-1", status: "updated", version: 3, stale: true },
    ]);
    expect(s.book.getSheetByName("לקוחות")!.records()[0]).toMatchObject({
      שם: "לקוח בדוי",
      טלפון: "0527654321",
      הערות: "מהטלפון",
      גרסה: 3,
    });
    // the same row twice in one request builds on itself
    expect(
      upsert([
        { id: "c-1", notes: "א" },
        { id: "c-1", locality: "חיפה" },
      ]).map((r) => r.version),
    ).toEqual([4, 5]);
    expect(upsert([{ id: "c-1", name: null }])[0]).toMatchObject({ status: "error", code: "required" });
  });

  it("marks deletions instead of removing rows, and does not bring them back", () => {
    const s = deployed();
    const token = signIn(s);
    s.post({
      action: "upsert",
      token,
      args: [{ table: "customers", rows: [{ id: "c-1", name: "לקוח בדוי" }] }],
    });
    expect(
      ok<{ results: Result[] }>(
        s.post({ action: "remove", token, args: [{ table: "customers", ids: ["c-1", "c-9"] }] }),
      ).results,
    ).toEqual([
      { id: "c-1", status: "deleted", version: 2 },
      { id: "c-9", status: "error", code: "not_found", error: "השורה לא נמצאה" },
    ]);
    expect(s.book.getSheetByName("לקוחות")!.records()[0]).toMatchObject({ נמחק: "כן", גרסה: 2 });
    const again = ok<{ results: Result[] }>(
      s.post({ action: "upsert", token, args: [{ table: "customers", rows: [{ id: "c-1", name: "x" }] }] }),
    ).results[0];
    expect(again).toMatchObject({ status: "error", code: "deleted" });
    // a deleted customer cannot take new projects
    expect(
      ok<{ results: Result[] }>(
        s.post({
          action: "upsert",
          token,
          args: [{ table: "projects", rows: [{ customerId: "c-1", title: "x" }] }],
        }),
      ).results[0],
    ).toMatchObject({ code: "ref_not_found" });
  });

  it("pulls what changed since the last pull, deletions and edits made by hand in the sheet included", () => {
    const s = deployed();
    const token = signIn(s);
    s.post({
      action: "upsert",
      token,
      args: [
        {
          table: "customers",
          rows: [
            { id: "c-1", name: "א" },
            { id: "c-2", name: "ב" },
          ],
        },
      ],
    });
    const first = ok<{ serverTime: string; tables: Record<string, { id: string; version: number }[]> }>(
      s.post({ action: "pull", token, args: [{}] }),
    );
    expect(first.tables.customers!.map((c) => c.id)).toEqual(["c-1", "c-2"]);
    expect(Object.keys(first.tables)).toEqual([
      "customers",
      "projects",
      "designs",
      "proposals",
      "activities",
      "items",
      "settings",
    ]);

    s.advance(1000);
    s.post({ action: "remove", token, args: [{ table: "customers", ids: ["c-2"] }] });
    // someone types in the sheet: a change to a row, and a new row without an id
    const sheet = s.book.getSheetByName("לקוחות")!;
    sheet.set(2, 3, "א מתוקן");
    s.run("onEdit", { range: sheet.getRange(2, 3) });
    sheet.set(4, 3, "לקוח שהוקלד ביד");
    s.run("onEdit", { range: sheet.getRange(4, 3) });

    const next = ok<{
      tables: Record<
        string,
        { id: string; name: string; version: number; deleted: boolean; updatedBy: string }[]
      >;
    }>(s.post({ action: "pull", token, args: [{ since: first.serverTime, tables: ["customers"] }] }));
    expect(next.tables.customers!.map((c) => [c.name, c.version, c.deleted, c.updatedBy])).toEqual([
      ["א מתוקן", 2, false, "עריכה בגיליון"],
      ["ב", 2, true, "עורכת"],
      ["לקוח שהוקלד ביד", 1, false, "עריכה בגיליון"],
    ]);
    expect(next.tables.customers![2]!.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("keeps columns a person added to a tab, wherever they are", () => {
    const s = deployed();
    const token = signIn(s);
    s.post({
      action: "upsert",
      token,
      args: [{ table: "customers", rows: [{ id: "c-1", name: "לקוח בדוי" }] }],
    });
    const sheet = s.book.getSheetByName("לקוחות")!;
    sheet.insertColumnBefore(3);
    sheet.set(1, 3, "הערה שלי");
    sheet.set(2, 3, "=SUM(1,2)");
    const last = sheet.getLastColumn() + 1;
    sheet.set(1, last, "סטטוס גבייה");
    sheet.set(2, last, "שולם");
    s.post({
      action: "upsert",
      token,
      args: [
        {
          table: "customers",
          rows: [
            { id: "c-1", notes: "עודכן" },
            { id: "c-2", name: "חדש" },
          ],
        },
      ],
    });
    const [first, second] = sheet.records();
    expect(first).toMatchObject({
      "הערה שלי": "=SUM(1,2)",
      "סטטוס גבייה": "שולם",
      הערות: "עודכן",
      שם: "לקוח בדוי",
    });
    expect(second).toMatchObject({ "הערה שלי": "", "סטטוס גבייה": "", שם: "חדש" });
  });

  it("describes its tables, fields and the Hebrew words of each choice", () => {
    const s = deployed();
    const token = signIn(s);
    const schema = ok<{
      api: string;
      tables: Record<string, { tab: string; fields: { key: string; values?: Record<string, string> }[] }>;
    }>(s.post({ action: "schema", token }));
    expect(schema.api).toBe("3.0.0");
    expect(schema.tables.projects!.tab).toBe("פרויקטים");
    expect(schema.tables.projects!.fields.find((f) => f.key === "stage")!.values!.won).toBe("נסגר");
    expect(schema.tables.items!.fields.map((f) => f.key)).toEqual([
      "id",
      "category",
      "manufacturer",
      "model",
      "sku",
      "unit",
      "priceExVatIls",
      "description",
      "specs",
      "active",
      "createdAt",
      "updatedAt",
      "updatedBy",
      "version",
      "deleted",
    ]);
  });

  it("keeps settings as JSON under a name", () => {
    const s = deployed();
    const token = signIn(s);
    const value = { yieldKwhPerKwp: 1650, vatRate: 0.18 };
    s.post({ action: "upsert", token, args: [{ table: "settings", rows: [{ id: "estimate", value }] }] });
    const pulled = ok<{ tables: { settings: { id: string; value: unknown }[] } }>(
      s.post({ action: "pull", token, args: [{ tables: ["settings"] }] }),
    );
    expect(pulled.tables.settings).toMatchObject([{ id: "estimate", value }]);
    const big = { text: "x".repeat(46_000) };
    expect(
      ok<{ results: Result[] }>(
        s.post({ action: "upsert", token, args: [{ table: "settings", rows: [{ id: "big", value: big }] }] }),
      ).results[0],
    ).toMatchObject({ code: "too_long" });
  });

  it("creates a user with a hashed password, and a new sheet gets its own pepper", () => {
    const s = loadSheetScript();
    s.run("setupV3_oneTime");
    s.run("upsertUser_", "משתמשת", "סיסמה-חדשה-ארוכה", "", "editor");
    expect(s.properties.get("SPARK_AUTH_PEPPER")).toMatch(/^[0-9a-f-]{72}$/);
    const users = s.book.getSheetByName("משתמשים")!.records();
    expect(JSON.stringify(users)).not.toContain("סיסמה-חדשה-ארוכה");
    expect(signIn(s, "משתמשת", "סיסמה-חדשה-ארוכה")).toBeTruthy();
    expect(() => s.run("upsertUser_", "קצרה", "123", "", "editor")).toThrow(/10/);
  });
});
