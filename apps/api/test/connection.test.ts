import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;
let projectId: string;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const design = (kwp: number) => ({
  name: `${kwp} קוו"ט`,
  load: { kind: "annual", annualKwh: 9_000, propertyType: "private_home" },
  system: { kwp },
  metering: "selfConsumptionSurplus",
  capexExVat: { pv: kwp * 3_000 },
});

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
  const c = (await owner("POST", "/v1/customers", customer("בית בדוי"))).json();
  // a single-phase 25 A connection: 230 V × 25 A = 5.75 kVA
  const site = (
    await owner("POST", `/v1/customers/${c.id}/sites`, {
      name: "בית",
      locality: "חיפה",
      connectionAmps: 25,
      connectionPhases: 1,
    })
  ).json();
  expect(site).toMatchObject({ connectionAmps: 25, connectionPhases: 1 });
  projectId = (await owner("POST", "/v1/projects", { customerId: c.id, siteId: site.id, title: "גג" })).json()
    .id;
});
afterAll(async () => env.close());

describe("the connection's capacity (F-08, F-09)", () => {
  it("states the capacity, and warns when the system is larger", async () => {
    const big = (await owner("POST", `/v1/projects/${projectId}/designs`, design(10))).json();
    const full = (await owner("GET", `/v1/designs/${big.id}`)).json();
    const cap = full.result.assumptions.find((a: { code: string }) => a.code === "CONNECTION_CAPACITY");
    expect(cap.params).toEqual({ amps: "25", phases: "1", kva: "5.8" });
    expect(full.result.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "CONNECTION_EXCEEDED_PANELS", params: { kw: "10", kva: "5.8" } }),
      ]),
    );
    const small = (await owner("POST", `/v1/projects/${projectId}/designs`, design(5))).json();
    const fullSmall = (await owner("GET", `/v1/designs/${small.id}`)).json();
    expect(fullSmall.result.warnings.map((w: { code: string }) => w.code)).not.toContain(
      "CONNECTION_EXCEEDED_PANELS",
    );
  });

  it("keeps a sizing run within the connection", async () => {
    const job = (
      await owner("POST", `/v1/projects/${projectId}/sizing`, {
        load: { kind: "annual", annualKwh: 9_000, propertyType: "private_home" },
        metering: "selfConsumptionSurplus",
        pv: { minKwp: 0, maxKwp: 12, stepKwp: 2 },
        storage: { maxKwh: 0, stepKwh: 10 },
        costs: { pvPerKwp: 3_000, pvFixed: 4_000, storagePerKwh: 1_400, storageFixed: 10_000 },
      })
    ).json();
    let done;
    for (let i = 0; i < 300; i++) {
      done = (await owner("GET", `/v1/jobs/${job.id}`)).json();
      if (done.status === "done" || done.status === "failed") break;
      await sleep(100);
    }
    expect(done.status).toBe("done");
    expect(done.result.best.kwp).toBeLessThanOrEqual(5.75);
    expect(done.result.assumptions.map((a: { code: string }) => a.code)).toContain("CONNECTION_CAP");
  });
});
