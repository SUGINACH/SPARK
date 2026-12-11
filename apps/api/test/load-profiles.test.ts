import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;
let projectId: string;
let otherProjectId: string;

const pad = (n: number) => String(n).padStart(2, "0");

/** A fictional business's meter file: 15-minute readings, weekday office hours, lighter weekends. */
function meterCsv(fromIso: string, days: number, skip?: { from: number; to: number }): string {
  const rows = [
    "שם לקוח,כתובת,מספר חוזה",
    "",
    "לקוח בדוי,כתובת בדויה,0",
    "",
    'קוד ומספר מונה,סוג מונה,תאריך,שעת התחלה,צריכה (קוט"ש),הזרמה',
  ];
  const start = new Date(`${fromIso}T12:00:00Z`);
  for (let d = 0; d < days; d++) {
    if (skip && d >= skip.from && d < skip.to) continue;
    const date = new Date(start.getTime() + d * 86_400_000);
    const dow = date.getUTCDay();
    const label = `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`;
    for (let h = 0; h < 24; h++) {
      const kw = dow === 6 ? 2 : h >= 8 && h < 18 ? 12 : 4;
      for (let q = 0; q < 4; q++)
        rows.push(`01-1,צריכה,${label},${pad(h)}:${pad(q * 15)},${(kw / 4).toFixed(3)},`);
    }
  }
  return rows.join("\n");
}

const design = (profileId: string) => ({
  name: "לפי מונה",
  load: { kind: "meter", profileId, propertyType: "office" },
  system: { kwp: 50 },
  metering: "selfConsumptionSurplus",
  capexExVat: { pv: 130_000 },
  connectionRequestDate: "2026-06-01",
  firstYear: 2027,
});

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
  const c = (await owner("POST", "/v1/customers", customer("משרד בדוי"))).json();
  projectId = (await owner("POST", "/v1/projects", { customerId: c.id, title: "גג משרדים" })).json().id;
  otherProjectId = (await owner("POST", "/v1/projects", { customerId: c.id, title: "פרויקט אחר" })).json().id;
});
afterAll(async () => env.close());

describe("meter files on a project", () => {
  let profileId: string;

  it("reads a year of readings and keeps the hourly series", async () => {
    const r = await owner("POST", `/v1/projects/${projectId}/load-profiles`, {
      name: "מונה ראשי",
      csv: meterCsv("2025-10-01", 365),
    });
    expect(r.statusCode).toBe(201);
    const p = r.json();
    profileId = p.id;
    expect(p).toMatchObject({ name: "מונה ראשי", from: "2025-10-01", to: "2026-09-30" });
    expect(p.coverage).toBeGreaterThan(0.99);
    expect(p.quality.resolutionMinutes).toBe(15);
    const list = (await owner("GET", `/v1/projects/${projectId}/load-profiles`)).json();
    expect(list.items).toHaveLength(1);
    expect(list.items[0].hourly).toBeUndefined();
  });

  it("evaluates a design on the measured year, not an estimate", async () => {
    const r = await owner("POST", `/v1/projects/${projectId}/designs`, design(profileId));
    expect(r.statusCode).toBe(201);
    expect(r.json().summary.estimate).toBe(false);
    const full = (await owner("GET", `/v1/designs/${r.json().id}`)).json();
    expect(full.result.assumptions).toContainEqual({
      code: "LOAD_METER",
      params: { name: "מונה ראשי", from: "2025-10-01", to: "2026-09-30" },
    });
    const listed = (await owner("GET", `/v1/projects/${projectId}/load-profiles`)).json().items[0];
    // the measured year, plus the one hour the file lacks (summer time ends), filled
    expect(Math.abs(full.result.year1.project.load / listed.totalKwh - 1)).toBeLessThan(0.001);
  });

  it("asks how to count a consumption meter that does not match the bidirectional meter, then uses the answer", async () => {
    // a bidirectional meter and a "consumption" meter that reads only by day, never less than the export
    const rows = ['קוד ומספר מונה,סוג מונה,תאריך,מועד תחילת הפעימה,צריכה/ייצור בקוט"ש,הזרמה בקוט"ש'];
    for (let d = 1; d <= 3; d++) {
      for (let h = 0; h < 24; h++) {
        for (let q = 0; q < 4; q++) {
          const t = `0${d}/07/2026,${pad(h)}:${pad(q * 15)}`;
          const sun = h >= 8 && h < 16 ? 0.6 : 0;
          rows.push(`502-0000001,צריכה,${t},${sun},0`);
          rows.push(`739-0000002,דו-כיווני,${t},.5,${h >= 10 && h < 14 ? 0.3 : 0}`);
        }
      }
    }
    const body = { name: "דו-כיווני ומונה נוסף", csv: rows.join("\n") };
    const asked = await owner("POST", `/v1/projects/${projectId}/load-profiles`, body);
    expect(asked.statusCode).toBe(422);
    expect(asked.json().error).toMatchObject({
      code: "MISSING_PARAMETER",
      details: { needs: "meterRoles", meters: [{ code: "502-0000001", suggestion: "production" }] },
    });
    const bad = await owner("POST", `/v1/projects/${projectId}/load-profiles`, {
      ...body,
      meterRoles: { "502-0000001": "solar" },
    });
    expect(bad.statusCode).toBe(400);
    const saved = await owner("POST", `/v1/projects/${projectId}/load-profiles`, {
      ...body,
      meterRoles: { "502-0000001": "production" },
    });
    expect(saved.statusCode).toBe(201);
    const p = saved.json();
    // a day: import 48, production 19.2, export 4.8 → 62.4 kWh; three days
    expect(p.totalKwh).toBeCloseTo(3 * 62.4, 6);
    expect(p.quality.meters).toEqual([
      { code: "502-0000001", label: "consumption", role: "production", readings: 288, use: "counted" },
      { code: "739-0000002", label: "bidirectional", role: "bidirectional", readings: 288, use: "counted" },
    ]);
    await owner("DELETE", `/v1/load-profiles/${p.id}`);
  });

  it("fills a missing week from a typical profile scaled to the meter, and says so", async () => {
    const gap = (
      await owner("POST", `/v1/projects/${projectId}/load-profiles`, {
        name: "עם חוסר",
        csv: meterCsv("2025-10-01", 365, { from: 100, to: 107 }),
      })
    ).json();
    const d = (await owner("POST", `/v1/projects/${projectId}/designs`, design(gap.id))).json();
    const full = (await owner("GET", `/v1/designs/${d.id}`)).json();
    const filled = full.result.assumptions.find((a: { code: string }) => a.code === "GAPS_FILLED_TYPICAL");
    // the week alone: the repeated hour of the night summer time ends is listed once, as IEC does, and is
    // split between its two hours (E-17)
    expect(filled.params.hours).toBe(String(7 * 24));
    expect(d.summary.estimate).toBe(false);
  });

  it("measures every Shabbat and holiday window and sizes the backup from the worst one", async () => {
    const r = await owner("GET", `/v1/load-profiles/${profileId}/holy-backup`);
    expect(r.statusCode).toBe(200);
    const b = r.json();
    // a year of data: about 52 Shabbatot plus the holidays that do not fall on one
    expect(b.windows.length).toBeGreaterThan(52);
    expect(b.windows.length).toBeLessThan(70);
    expect(b.settings).toMatchObject({ entryOffsetMinutes: -20, exitOffsetMinutes: 40, margin: 0.1 });
    expect(b.location.assumption.code).toBe("LOCATION_DEFAULT");
    const yomKippur = b.windows.find((w: { firstDay: string }) => w.firstDay === "2026-09-21");
    expect(yomKippur.label).toContain("יום כיפור");
    expect(b.windows.find((w: { label: string }) => w.label === "שבת")).toBeTruthy();
    // Rosh Hashana 5787 falls on Shabbat and Sunday: one two-day chain, named by both
    const rh = b.windows.find((w: { firstDay: string }) => w.firstDay === "2026-09-12");
    expect(rh.chainLength).toBe(2);
    expect(rh.label).toContain("ראש השנה");
    expect(rh.label).toContain("שבת");
    expect(b.requirements.map((q: { chainLength: number }) => q.chainLength)).toEqual([1, 2, 3]);
    const one = b.requirements.find((q: { chainLength: number }) => q.chainLength === 1);
    expect(one.basis).toBe("measured");
    const worst = Math.max(
      ...b.windows
        .filter((w: { chainLength: number }) => w.chainLength === 1)
        .map((w: { energyKwh: number }) => w.energyKwh),
    );
    expect(one.energyKwh).toBeCloseTo(worst, 6);
    expect(one.nominalRequiredKwh).toBeCloseTo(((worst / 0.94) * 1.1) / 0.95, 6);
    expect(one.futureOccurrences).toBeGreaterThan(450);
    expect(one.nextOccurrences[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const b2 = await env.as("owner-b", env.tenantB);
    expect((await b2("GET", `/v1/load-profiles/${profileId}/holy-backup`)).statusCode).toBe(404);
  });

  it("exports a saved meter file to Excel, hour by hour, with the tariff and Shabbat windows", async () => {
    const r = await owner("GET", `/v1/load-profiles/${profileId}/export.xlsx`);
    expect(r.statusCode).toBe(200);
    const files = unzipSync(new Uint8Array(r.rawPayload));
    const wb = strFromU8(files["xl/workbook.xml"]!);
    const names = [...wb.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]);
    expect(names).toEqual([
      "טבלת-על",
      "שעתי",
      "יומי",
      "חודשי",
      "ימי פסגה",
      "ימים חריגים",
      "שבת וחג - חלונות",
      "שבת וחג - קיבולת",
      "מקור ואיכות",
      "מבנה התעריף",
    ]);
    // the overview folds by year, season and day; its labels are merged down their rows
    const overview = strFromU8(files["xl/worksheets/sheet1.xml"]!);
    expect(overview).toContain('<outlinePr summaryBelow="1"');
    expect(overview).toContain('outlineLevel="3"');
    expect(overview).toContain("<mergeCells ");
    expect(overview).toContain(">סה״כ ");
    expect(overview).not.toContain("<autoFilter ");
    const hourly = strFromU8(files["xl/worksheets/sheet2.xml"]!);
    const profile = (await owner("GET", `/v1/projects/${projectId}/load-profiles`)).json().items[0];
    // title, note, gap, header, then one row per hour of the saved series
    const rows = (hourly.match(/<row /g) ?? []).length - 4;
    expect(rows).toBeGreaterThan(365 * 24 - 2);
    expect(hourly).toContain('<sheetView rightToLeft="1"');
    expect(hourly).toContain("<autoFilter ");
    expect(hourly).toContain('cfRule type="colorScale"');
    expect(hourly).toContain(">פסגה<");
    const tariff = strFromU8(files["xl/worksheets/sheet10.xml"]!);
    expect(tariff).toContain("17:00–22:00");
    const windows = strFromU8(files["xl/worksheets/sheet7.xml"]!);
    expect(windows).toContain("יום כיפור");
    expect(profile.name).toBeTruthy();
  });

  it("refuses a meter file of another project, and keeps one that a design uses", async () => {
    const r = await owner("POST", `/v1/projects/${otherProjectId}/designs`, design(profileId));
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe("INVALID_LOAD_PROFILE");
    const del = await owner("DELETE", `/v1/load-profiles/${profileId}`);
    expect(del.statusCode).toBe(409);
    expect(del.json().error.code).toBe("PROFILE_IN_USE");
  });

  it("asks how to read ambiguous numbers instead of guessing", async () => {
    // every value is "1,250": a decimal comma or a thousands separator, the file cannot tell
    const csv = meterCsv("2026-07-01", 1).replace(/,\d+\.\d{3},$/gm, ',"1,250",');
    const r = await owner("POST", `/v1/projects/${projectId}/load-profiles`, { name: "x", csv });
    expect(r.statusCode).toBe(422);
    expect(r.json().error.code).toBe("AMBIGUOUS_NUMBER_FORMAT");
  });

  it("keeps meter files inside the company", async () => {
    const b = await env.as("owner-b", env.tenantB);
    expect((await b("GET", `/v1/projects/${projectId}/load-profiles`)).statusCode).toBe(404);
    expect((await b("DELETE", `/v1/load-profiles/${profileId}`)).statusCode).toBe(404);
    const viewer = await env.as("viewer-a", env.tenantA);
    expect(
      (await viewer("POST", `/v1/projects/${projectId}/load-profiles`, { name: "x", csv: "x" })).statusCode,
    ).toBe(403);
  });
});
