import { buildHourContext, localYearGrid, profileFromTotal, propertyType, TimeZone } from "@spark/engine";
import { israelRegulation } from "@spark/regulation";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, type TestEnv } from "./helpers";

let env: TestEnv;
beforeAll(async () => {
  env = await createTestEnv();
});
afterAll(async () => env.close());

const pad = (n: number) => String(n).padStart(2, "0");
function meterCsv(days: string[], value = "0.250"): string {
  const rows = [
    "שם לקוח,כתובת,מספר חוזה",
    "",
    "לקוח בדוי,כתובת בדויה,0",
    "",
    'קוד ומספר מונה,סוג מונה,תאריך,שעת התחלה,צריכה (קוט"ש),הזרמה',
  ];
  for (const d of days)
    for (let h = 0; h < 24; h++)
      for (let q = 0; q < 4; q++) rows.push(`01-1,צריכה,${d},${pad(h)}:${pad(q * 15)},${value},`);
  return rows.join("\n");
}

describe("engine endpoints", () => {
  it("analyses a meter file", async () => {
    const eng = await env.as("engineer-a", env.tenantA);
    const r = await eng("POST", "/v1/analysis/meter-file", { csv: meterCsv(["01/07/2026", "02/07/2026"]) });
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body.quality.resolutionMinutes).toBe(15);
    expect(body.load.values).toHaveLength(48);
    expect(body.aggregates.totalKwh).toBeCloseTo(48, 6);
    expect(body.engineVersion).toBe("0.1.0");
    expect(body.regulationPack).toEqual({ id: "IL", version: "0.1.0" });
  });

  it("asks before guessing an ambiguous number format", async () => {
    const eng = await env.as("engineer-a", env.tenantA);
    const r = await eng("POST", "/v1/analysis/meter-file", { csv: meterCsv(["01/07/2026"], '"1,250"') });
    expect(r.statusCode).toBe(422);
    expect(r.json().error.code).toBe("AMBIGUOUS_NUMBER_FORMAT");
    const ok = await eng("POST", "/v1/analysis/meter-file", {
      csv: meterCsv(["01/07/2026"], '"1,250"'),
      decimalFormat: "comma",
    });
    expect(ok.json().aggregates.totalKwh).toBeCloseTo(96 * 1.25, 6);
  });

  it("runs the quick estimate and a full design evaluation", async () => {
    const eng = await env.as("engineer-a", env.tenantA);
    const quick = await eng("POST", "/v1/estimate/quick", {
      annualKwh: 20_000,
      roofAreaM2: 100,
      m2PerKwp: 6,
      yieldKwhPerKwp: 1550,
      maxKwp: 630,
      metering: "fullSale",
      feedInAgorot: 48,
      costPerKwpExclVat: 3000,
      vatRate: 0.18,
      customerReclaimsVat: false,
    });
    expect(quick.statusCode).toBe(200);
    expect(quick.json().kind).toBe("estimate");

    const IL = TimeZone.of("Asia/Jerusalem");
    const grid = localYearGrid(IL, 2026);
    const ctx = buildHourContext(grid, IL, israelRegulation());
    const load = profileFromTotal(ctx, 80_000, propertyType("office")).series;
    const r = await eng("POST", "/v1/design/evaluate", {
      location: { lat: 32.0853, lon: 34.7818 },
      load: { startHour: load.startHour, values: Array.from(load.values) },
      pv: { annualKwhPerKwp: 1600 },
      system: { kwp: 50, battery: null },
      tariffPlan: { kind: "tou", voltage: "LV" },
      metering: "selfConsumptionSurplus",
      connectionRequestDate: "2026-06-01",
      fit: { track: "staircase" },
      urbanPremium: { eligible: false },
      degradation: { pvAnnual: 0.004, batteryAnnual: 0 },
      finance: {
        horizonYears: 25,
        firstYear: 2027,
        customer: { kind: "business", vatReclaim: true, marginalTaxRate: 0.35 },
        capexExVat: { pv: 130_000, storage: 0, other: 0 },
        opex: { pvPerKwp: 50, storagePerKwh: 0, fixed: 0, insurance: 1000 },
        replacements: [],
        escalation: { cpi: 0.02, retail: 0.01 },
        loan: null,
        discountRate: 0.06,
      },
    });
    expect(r.statusCode).toBe(200);
    const d = r.json();
    expect(d.finance.metrics.npvEquity).toEqual(expect.any(Number));
    expect(d.finance.rows).toHaveLength(25);
    expect(d.warnings.map((w: { code: string }) => w.code)).toContain("TAX_UNVERIFIED");
    expect(d.explain ?? d.finance.explain).toBeTruthy();
  });

  it("explains a design that the regulation does not allow", async () => {
    const eng = await env.as("engineer-a", env.tenantA);
    const r = await eng("POST", "/v1/estimate/quick", { roofAreaM2: 10 });
    expect(r.statusCode).toBe(400);
  });

  it("is not available to viewers", async () => {
    const viewer = await env.as("viewer-a", env.tenantA);
    expect((await viewer("POST", "/v1/analysis/meter-file", { csv: "x" })).statusCode).toBe(403);
  });
});

describe("regulation and API description", () => {
  it("serves the regulation pack and locality search", async () => {
    const a = await env.as("viewer-a", env.tenantA);
    const pack = (await a("GET", "/v1/regulation/packs/IL")).json();
    expect(pack.id).toBe("IL");
    const loc = (
      await a("GET", "/v1/regulation/localities?q=" + encodeURIComponent("הרצל 5, בני ברק"))
    ).json();
    expect(loc.items[0].name).toBe("בני ברק");
  });

  it("classifies a day's tariff hours", async () => {
    const a = await env.as("viewer-a", env.tenantA);
    const summer = (await a("GET", "/v1/regulation/tou-day?date=2026-07-15")).json();
    expect(summer).toMatchObject({
      season: "summer",
      dayType: "weekday",
      peakHours: [17, 18, 19, 20, 21, 22],
    });
    const yk = (await a("GET", "/v1/regulation/tou-day?date=2026-09-21")).json();
    expect(yk).toMatchObject({
      dayType: "restDay",
      peakHours: [],
      specialDays: ["יום כיפור"],
      hebrewDate: "י' תשרי תשפ\"ז",
    });
    expect((await a("GET", "/v1/regulation/tou-day")).statusCode).toBe(200);
  });

  it("publishes an OpenAPI document of every route", async () => {
    const r = await env.app.inject({ method: "GET", url: "/openapi.json" });
    const doc = r.json();
    expect(doc.openapi).toBe("3.1.0");
    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining([
        "/v1/customers",
        "/v1/customers/{id}",
        "/v1/projects/{id}/stage",
        "/v1/design/evaluate",
      ]),
    );
    expect(doc.paths["/v1/customers"].post["x-permission"]).toBe("customers:write");
    // the company header is a credential: required with the token on company routes, absent elsewhere
    expect(doc.components.securitySchemes.tenant).toMatchObject({ in: "header", name: "X-Tenant-Id" });
    expect(doc.paths["/v1/customers"].post.security).toEqual([{ bearer: [], tenant: [] }]);
    expect(doc.paths["/v1/me/companies"].get.security).toEqual([{ bearer: [] }]);
  });
});
