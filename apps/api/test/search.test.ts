import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
  const a = (
    await owner("POST", "/v1/customers", { ...customer("ישיבת אור בדויה"), phone: "050-123-4567" })
  ).json();
  await owner("POST", "/v1/customers", { ...customer("מאפיית השכונה"), email: "bakery@example.test" });
  await owner("POST", "/v1/projects", { customerId: a.id, title: "גג חדר האוכל" });
});
afterAll(async () => env.close());

describe("search (F-02)", () => {
  it("finds customers by name, email or the digits of a phone, and projects by title or customer", async () => {
    const byName = (await owner("GET", "/v1/search?q=" + encodeURIComponent("אור"))).json();
    expect(byName.customers.map((c: { name: string }) => c.name)).toEqual(["ישיבת אור בדויה"]);
    expect(byName.projects.map((p: { title: string }) => p.title)).toEqual(["גג חדר האוכל"]);

    const byPhone = (await owner("GET", "/v1/search?q=0501234")).json();
    expect(byPhone.customers).toHaveLength(1);
    const byMail = (await owner("GET", "/v1/search?q=bakery")).json();
    expect(byMail.customers.map((c: { name: string }) => c.name)).toEqual(["מאפיית השכונה"]);
    const byTitle = (await owner("GET", "/v1/search?q=" + encodeURIComponent("חדר האוכל"))).json();
    expect(byTitle.projects[0]).toMatchObject({ customerName: "ישיבת אור בדויה", stage: "lead" });
    // a percent sign is a character, not a wildcard
    expect((await owner("GET", "/v1/search?q=%25%25")).json().customers).toEqual([]);
  });

  it("stays within the company and needs two characters", async () => {
    const other = await env.as("owner-b", env.tenantB);
    expect((await other("GET", "/v1/search?q=" + encodeURIComponent("אור"))).json().customers).toEqual([]);
    expect((await owner("GET", "/v1/search?q=א")).statusCode).toBe(400);
  });
});
