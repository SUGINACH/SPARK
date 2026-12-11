import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;

const vat = (rate: number) => ({
  family: "vat",
  validFrom: "2026-01-01",
  validTo: null,
  value: { rate },
  note: 'בדיקה: שיעור מע"מ אחר',
  source: "https://example.test/vat",
});

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
});
afterAll(async () => env.close());

describe("company regulation overrides (B-08, F-11)", () => {
  it("checks overrides against the pack, and only someone who manages settings may set them", async () => {
    const family = await owner("PUT", "/v1/regulation/overrides", {
      overrides: [{ ...vat(0.2), family: "vat.rate" }],
    });
    expect(family.statusCode).toBe(400);
    expect(family.json().error.code).toBe("INVALID_OVERRIDE");
    expect(family.json().error.details.problems[0]).toMatch(/vat\.rate/);
    expect((await owner("PUT", "/v1/regulation/overrides", { overrides: [vat(7)] })).statusCode).toBe(400);
    const sales = await env.as("sales-a", env.tenantA);
    expect((await sales("PUT", "/v1/regulation/overrides", { overrides: [vat(0.2)] })).statusCode).toBe(403);
  });

  it("puts the company's value in its calculations and marks it, without touching other companies", async () => {
    const before = (await owner("GET", "/v1/regulation/packs/IL")).json().version as string;
    const r = await owner("PUT", "/v1/regulation/overrides", { overrides: [vat(0.2)] });
    expect(r.statusCode).toBe(200);
    expect(r.json().version).toMatch(new RegExp(`^${before.replace(/\./g, "\\.")}\\+t[0-9a-f]{8}$`));

    const pack = (await owner("GET", "/v1/regulation/packs/IL")).json();
    expect(pack.version).toBe(r.json().version);
    const mine = pack.vat.find((e: { confidence: string }) => e.confidence === "tenant");
    expect(mine).toMatchObject({ validFrom: "2026-01-01", value: { rate: 0.2 } });
    expect(pack.sources[mine.sources[0]]).toMatchObject({
      kind: "internal",
      url: "https://example.test/vat",
    });
    // the overrides travel with the company settings
    expect((await owner("GET", "/v1/settings/company")).json().regulationOverrides).toHaveLength(1);

    // a design records the version it was evaluated with
    const c = (await owner("POST", "/v1/customers", customer("לקוח בדוי"))).json();
    const p = (await owner("POST", "/v1/projects", { customerId: c.id, title: "גג" })).json();
    const d = await owner("POST", `/v1/projects/${p.id}/designs`, {
      name: "חלופה",
      load: { kind: "annual", annualKwh: 20000, propertyType: "office" },
      system: { kwp: 15 },
      metering: "selfConsumptionSurplus",
      capexExVat: { pv: 50000 },
    });
    expect(d.statusCode).toBe(201);
    expect(d.json().regulationVersion).toBe(r.json().version);

    const other = await env.as("owner-b", env.tenantB);
    expect((await other("GET", "/v1/regulation/packs/IL")).json().version).toBe(before);
    // and clearing them returns to the pack
    expect((await owner("PUT", "/v1/regulation/overrides", { overrides: [] })).json().version).toBe(before);
  });
});
