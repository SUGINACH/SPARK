import { DEFAULT_COMPANY_SETTINGS } from "@spark/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
});
afterAll(async () => env.close());

describe("accessibility statement (F-13)", () => {
  it("names the company and whom to contact, for the team and through a customer's link", async () => {
    await owner("PUT", "/v1/settings/company", {
      ...DEFAULT_COMPANY_SETTINGS,
      profile: {
        ...DEFAULT_COMPANY_SETTINGS.profile,
        legalName: "חברת סולאר בדויה",
        phone: "03-0000000",
        accessibilityContact: "רכזת נגישות בדויה",
        accessibilityEmail: "access@example.test",
      },
    });
    const mine = (await owner("GET", "/v1/accessibility")).json();
    expect(mine).toMatchObject({
      company: "חברת סולאר בדויה",
      contact: { name: "רכזת נגישות בדויה", phone: "03-0000000", email: "access@example.test" },
    });
    expect(mine.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const c = (await owner("POST", "/v1/customers", customer())).json();
    const p = (await owner("POST", "/v1/projects", { customerId: c.id, title: "גג" })).json();
    const token = (await owner("POST", `/v1/projects/${p.id}/intake-links`, {})).json().token;
    const viaLink = await env.app.inject({ method: "GET", url: `/v1/public/accessibility/${token}` });
    expect(viaLink.statusCode).toBe(200);
    expect(viaLink.json().company).toBe("חברת סולאר בדויה");
    const bad = await env.app.inject({ method: "GET", url: `/v1/public/accessibility/${"z".repeat(43)}` });
    expect(bad.statusCode).toBe(404);
  });
});
