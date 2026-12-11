import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { evaluateProjectDesign } from "../src/modules/designs/evaluate";
import { DEFAULT_COMPANY_SETTINGS, DesignInput } from "@spark/domain";
import { todayInIsrael } from "../src/util/today";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;
let projectId: string;

const design = (over: Record<string, unknown> = {}) => ({
  name: "חלופה א",
  load: { kind: "annual", annualKwh: 150_000, propertyType: "yeshiva_dormitory" },
  system: { kwp: 100 },
  metering: "selfConsumptionSurplus",
  capexExVat: { pv: 100 * 2600 },
  connectionRequestDate: "2026-06-01",
  firstYear: 2027,
  ...over,
});

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
  const c = (
    await owner("POST", "/v1/customers", { ...customer("ישיבה בדויה"), kind: "nonProfit", vatReclaim: false })
  ).json();
  const site = (
    await owner("POST", `/v1/customers/${c.id}/sites`, {
      name: "בניין",
      locality: "ירושלים",
      tariffPlan: { kind: "tou", voltage: "LV" },
    })
  ).json();
  projectId = (
    await owner("POST", "/v1/projects", { customerId: c.id, siteId: site.id, title: "פרויקט בדוי" })
  ).json().id;
});
afterAll(async () => env.close());

describe("company settings", () => {
  it("returns the defaults until a company saves its own, and audits the change", async () => {
    const before = (await owner("GET", "/v1/settings/company")).json();
    expect(before.production.yieldKwhPerKwp).toBe(1600);
    expect(before.finance.horizonYears).toBe(25);

    const next = { ...before, finance: { ...before.finance, discountRate: 0.06, insurance: 1200 } };
    const saved = await owner("PUT", "/v1/settings/company", next);
    expect(saved.statusCode).toBe(200);
    const after = (await owner("GET", "/v1/settings/company")).json();
    expect(after.finance.discountRate).toBe(0.06);

    const log = (await owner("GET", "/v1/audit?entity=company_settings")).json();
    expect(log.items[0]).toMatchObject({ action: "update", entity: "company_settings" });

    // put the defaults back for the other tests
    await owner("PUT", "/v1/settings/company", before);
  });

  it("lets only owners and admins change settings, and keeps companies apart", async () => {
    const engineer = await env.as("engineer-a", env.tenantA);
    expect((await engineer("PUT", "/v1/settings/company", DEFAULT_COMPANY_SETTINGS)).statusCode).toBe(403);
    expect((await engineer("GET", "/v1/settings/company")).statusCode).toBe(200);
    const b = await env.as("owner-b", env.tenantB);
    await b("PUT", "/v1/settings/company", {
      ...DEFAULT_COMPANY_SETTINGS,
      proposals: { validityDays: 7, discountApprovalThreshold: 0 },
    });
    expect((await owner("GET", "/v1/settings/company")).json().proposals.validityDays).toBe(30);
  });

  it("rejects values out of range", async () => {
    const bad = {
      ...DEFAULT_COMPANY_SETTINGS,
      battery: { ...DEFAULT_COMPANY_SETTINGS.battery, depthOfDischarge: 1.5 },
    };
    expect((await owner("PUT", "/v1/settings/company", bad)).statusCode).toBe(400);
  });
});

describe("designs", () => {
  it("evaluates a design on the server and lists it with its summary", async () => {
    const created = await owner("POST", `/v1/projects/${projectId}/designs`, design());
    expect(created.statusCode).toBe(201);
    const d = created.json();
    expect(d.summary).toMatchObject({
      kwp: 100,
      batteryKwh: 0,
      metering: "selfConsumptionSurplus",
      estimate: true,
      horizonYears: 25,
    });
    expect(d.summary.annualPvKwh).toBeGreaterThan(150_000); // 100 kWp × 1,600 kWh/kWp, first year
    expect(d.summary.annualPvKwh).toBeLessThan(165_000);
    expect(d.summary.selfConsumptionShare).toBeGreaterThan(0);
    expect(d.summary.selfConsumptionShare).toBeLessThan(1);
    // a non-profit that does not reclaim VAT pays VAT on the investment (V-05)
    expect(d.summary.investmentIls).toBeCloseTo(100 * 2600 * 1.18, 0);
    expect(d.engineVersion).toBe("0.1.0");

    const list = (await owner("GET", `/v1/projects/${projectId}/designs`)).json();
    expect(list.items.map((x: { id: string }) => x.id)).toContain(d.id);

    const full = (await owner("GET", `/v1/designs/${d.id}`)).json();
    expect(full.result.finance.rows).toHaveLength(25);
    expect(full.result.assumptions.map((a: { code: string }) => a.code)).toEqual(
      expect.arrayContaining(["PROFILE_TYPICAL", "LOCATION_LOCALITY", "TARIFF_SITE", "OPEX_NOT_SET"]),
    );
    expect(full.result.location.lat).toBeCloseTo(31.77, 1); // Jerusalem, from the site's locality
    expect(full.customerName).toBe("ישיבה בדויה");
    // "why this number?" (CALC-21): the energy and the economics, the profile-based load marked an estimate
    const explain = full.result.explain;
    expect(explain.children.map((n: { id: string }) => n.id)).toEqual([
      "pv1",
      "load",
      "selfConsumption1",
      "billSavings1",
      "npvEquity",
    ]);
    expect(explain.children[1].confidence).toBe("estimate");
    expect(explain.children[4].value).toBeCloseTo(d.summary.npvIls, 6);
  });

  it("adds a battery with the company's storage assumptions and a Shabbat reserve", async () => {
    const r = await owner(
      "POST",
      `/v1/projects/${projectId}/designs`,
      design({
        name: "עם אגירה",
        system: { kwp: 100, batteryKwh: 200 },
        capexExVat: { pv: 260_000, storage: 300_000 },
        holyBackup: true,
      }),
    );
    expect(r.statusCode).toBe(201);
    const full = (await owner("GET", `/v1/designs/${r.json().id}`)).json();
    expect(full.input.system.batteryKwh).toBe(200);
    expect(full.result.year1.project.batteryInWindows).toBeGreaterThan(0);
    // inverter (year 14) and battery (year 15) replacements from the company settings
    expect(full.result.finance.rows[13].replacement).toBeGreaterThan(0);
    expect(full.result.finance.rows[14].replacement).toBeGreaterThan(0);
  });

  it("analyses the sensitivity of a design from its own assumptions (SIZ-10)", async () => {
    const created = await owner(
      "POST",
      `/v1/projects/${projectId}/designs`,
      design({
        name: "רגישות",
        system: { kwp: 100, batteryKwh: 100 },
        capexExVat: { pv: 260_000, storage: 150_000 },
        loan: { fraction: 0.5, rate: 0.06, years: 10 },
      }),
    );
    expect(created.statusCode).toBe(201);
    const d = created.json();
    const started = performance.now();
    const r = await owner("GET", `/v1/designs/${d.id}/sensitivity`);
    const ms = performance.now() - started;
    expect(r.statusCode).toBe(200);
    const s = r.json();
    // the base case is the saved design, evaluated again with the same settings and date
    expect(s.current).toBe(true);
    expect(s.base.npvIls).toBeCloseTo(d.summary.npvIls, 6);
    expect(s.saved.npvIls).toBeCloseTo(d.summary.npvIls, 6);
    expect(s.rows.map((x: { variable: string }) => x.variable)).toEqual([
      "capex",
      "yield",
      "tariff",
      "retailEscalation",
      "cpi",
      "discountRate",
      "loanRate",
      "batteryDegradation",
    ]);
    const capex = s.rows.find((x: { variable: string }) => x.variable === "capex");
    expect(capex).toMatchObject({ kind: "relative", step: 0.1, base: 1, low: 0.9, high: 1.1 });
    expect(capex.atHigh.npvIls).toBeLessThan(s.base.npvIls);
    const loan = s.rows.find((x: { variable: string }) => x.variable === "loanRate");
    expect(loan.base).toBeCloseTo(0.06, 12);
    expect(loan.atHigh.npvIls).toBeLessThan(loan.atLow.npvIls);
    // 15 evaluations that share the site preparation; generous bound for a slow CI machine
    expect(ms).toBeLessThan(20_000);

    const viewer = await env.as("viewer-a", env.tenantA);
    expect((await viewer("GET", `/v1/designs/${d.id}/sensitivity`)).statusCode).toBe(200);
    const b = await env.as("owner-b", env.tenantB);
    expect((await b("GET", `/v1/designs/${d.id}/sensitivity`)).statusCode).toBe(404);
  });

  it("exports a design to Excel: summary, cash flow, energy and the regulation values", async () => {
    const created = (
      await owner("POST", `/v1/projects/${projectId}/designs`, design({ name: "חלופה לייצוא" }))
    ).json();
    const viewer = await env.as("viewer-a", env.tenantA);
    const r = await viewer("GET", `/v1/designs/${created.id}/export.xlsx`);
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(r.headers["content-disposition"]).toContain(
      `filename*=UTF-8''${encodeURIComponent("חלופה לייצוא.xlsx")}`,
    );
    const files = unzipSync(new Uint8Array(r.rawPayload));
    const wb = strFromU8(files["xl/workbook.xml"]!);
    expect([...wb.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "סיכום",
      "תזרים",
      "אנרגיה",
      "ערכים רגולטוריים",
    ]);
    const summary = strFromU8(files["xl/worksheets/sheet1.xml"]!);
    expect(summary).toContain("חלופה לייצוא");
    // the NPV is a number in the shekel format, not text
    expect(summary).toMatch(new RegExp(`<c r="B\\d+" s="5"><v>${created.summary.npvIls}</v></c>`));
    const cash = strFromU8(files["xl/worksheets/sheet2.xml"]!);
    expect((cash.match(/<row /g) ?? []).length).toBe(3 + 1 + 26); // title, note, gap, header, year 0..25
    const log = (await owner("GET", `/v1/audit?entity=design`)).json();
    expect(
      log.items.some(
        (i: { action: string; entityId: string }) => i.action === "export" && i.entityId === created.id,
      ),
    ).toBe(true);
    const b = await env.as("owner-b", env.tenantB);
    expect((await b("GET", `/v1/designs/${created.id}/export.xlsx`)).statusCode).toBe(404);
  });

  it("keeps designs inside the company and checks permissions", async () => {
    const d = (await owner("POST", `/v1/projects/${projectId}/designs`, design({ name: "לבדיקה" }))).json();
    const b = await env.as("owner-b", env.tenantB);
    expect((await b("GET", `/v1/designs/${d.id}`)).statusCode).toBe(404);
    expect((await b("POST", `/v1/projects/${projectId}/designs`, design())).statusCode).toBe(404);
    const viewer = await env.as("viewer-a", env.tenantA);
    expect((await viewer("GET", `/v1/designs/${d.id}`)).statusCode).toBe(200);
    expect((await viewer("POST", `/v1/projects/${projectId}/designs`, design())).statusCode).toBe(403);
    expect((await viewer("DELETE", `/v1/designs/${d.id}`)).statusCode).toBe(403);
    expect((await owner("DELETE", `/v1/designs/${d.id}`)).statusCode).toBe(204);
    expect((await owner("GET", `/v1/designs/${d.id}`)).statusCode).toBe(404);
  });

  it("validates the input", async () => {
    const r = await owner("POST", `/v1/projects/${projectId}/designs`, design({ metering: "barter" }));
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe("VALIDATION_ERROR");
    // a storage price on a design without storage would distort every figure
    const orphan = await owner(
      "POST",
      `/v1/projects/${projectId}/designs`,
      design({ system: { kwp: 100, batteryKwh: 0 }, capexExVat: { pv: 260_000, storage: 300_000 } }),
    );
    expect(orphan.statusCode).toBe(400);
    expect(orphan.json().error.code).toBe("STORAGE_COST_WITHOUT_BATTERY");
  });
});

describe("design evaluation assumptions", () => {
  const base = DesignInput.parse(design());
  const ctx = {
    customer: { kind: "business" as const, vatReclaim: true, locality: null, address: null },
    site: null,
    settings: DEFAULT_COMPANY_SETTINGS,
    today: "2026-12-10",
  };

  it("falls back to the company's default location and the default tariff plan, and says so", () => {
    const { result } = evaluateProjectDesign(base, ctx);
    const codes = result.assumptions.map((a) => a.code);
    expect(codes).toEqual(expect.arrayContaining(["LOCATION_DEFAULT", "TARIFF_DEFAULT"]));
    expect(result.location).toEqual(DEFAULT_COMPANY_SETTINGS.defaultLocation);
  });

  it("finds the locality in an address", () => {
    const { result } = evaluateProjectDesign(base, {
      ...ctx,
      customer: { ...ctx.customer, address: "רחוב הרצל 1, חדרה" },
    });
    expect(result.assumptions).toContainEqual({ code: "LOCATION_LOCALITY", params: { name: "חדרה" } });
  });

  it("uses the Israeli date for the base year", () => {
    expect(todayInIsrael(new Date("2026-12-31T22:30:00Z"))).toBe("2027-01-01");
  });
});
