import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;
let projectId: string;

const sizing = (over: Record<string, unknown> = {}) => ({
  load: { kind: "annual", annualKwh: 120_000, propertyType: "office" },
  metering: "selfConsumptionSurplus",
  connectionRequestDate: "2026-06-01",
  firstYear: 2027,
  pv: { minKwp: 0, maxKwp: 80, stepKwp: 20 },
  storage: { maxKwh: 100, stepKwh: 50 },
  costs: { pvPerKwp: 2_600, pvFixed: 5_000, storagePerKwh: 1_400, storageFixed: 15_000 },
  ...over,
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Polls a job until it is done or failed. */
async function finished(c: Client, id: string) {
  for (let i = 0; i < 300; i++) {
    const job = (await c("GET", `/v1/jobs/${id}`)).json();
    if (job.status === "done" || job.status === "failed") return job;
    await sleep(100);
  }
  throw new Error("the job did not finish");
}

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
  const c = (
    await owner("POST", "/v1/customers", { ...customer("עסק בדוי"), kind: "business", vatReclaim: true })
  ).json();
  const site = (
    await owner("POST", `/v1/customers/${c.id}/sites`, {
      name: "גג",
      locality: "באר שבע",
      tariffPlan: { kind: "tou", voltage: "LV" },
    })
  ).json();
  projectId = (
    await owner("POST", "/v1/projects", { customerId: c.id, siteId: site.id, title: "מידוד" })
  ).json().id;
});
afterAll(async () => env.close());

describe("sizing (F-09)", () => {
  it("runs in the background and finds the best PV × storage size in the ranges", async () => {
    const r = await owner("POST", `/v1/projects/${projectId}/sizing`, sizing());
    expect(r.statusCode).toBe(202);
    expect(r.json()).toMatchObject({ kind: "sizing", status: "queued", projectId });
    const job = await finished(owner, r.json().id);
    expect(job.status).toBe("done");
    expect(job.progress).toBe(1);
    const res = job.result;
    expect(res.pvCandidates).toEqual([0, 20, 40, 60, 80]);
    expect(res.storageCandidates).toEqual([0, 50, 100]);
    expect(res.rows).toHaveLength(15);
    expect(
      res.rows.find((x: { kwp: number; storageKwh: number }) => x.kwp === 0 && x.storageKwh === 0),
    ).toMatchObject({
      feasible: false,
      reason: "EMPTY",
    });
    // the best by NPV at the company's discount rate (ties go to the cheaper system)
    const top = Math.max(
      ...res.rows.filter((x: { feasible: boolean }) => x.feasible).map((x: { npvIls: number }) => x.npvIls),
    );
    const bestRow = res.rows.find(
      (x: { kwp: number; storageKwh: number }) =>
        x.kwp === res.best.kwp && x.storageKwh === res.best.storageKwh,
    );
    expect(bestRow.npvIls).toBeGreaterThanOrEqual(top * 0.995 - 1);
    expect(res.alternatives).toHaveLength(3);
    expect(res.best.capexExVat.pv).toBe(res.best.kwp > 0 ? 5_000 + 2_600 * res.best.kwp : 0);
    expect(res.hurdleRate).toBe(0.035);
    expect(res.estimate).toBe(true);
    expect(res.assumptions.map((a: { code: string }) => a.code)).toContain("PROFILE_TYPICAL");
    expect(["PV_ONLY_BEST", "STORAGE_IMPROVES", "STORAGE_REQUIRED"]).toContain(res.rationale.code);

    const list = (await owner("GET", `/v1/projects/${projectId}/sizing`)).json();
    expect(list.items[0]).toMatchObject({ id: job.id, status: "done", best: { kwp: res.best.kwp } });
    expect(list.items[0]).not.toHaveProperty("result");
  });

  it("sizes from the catalog: whole panels and modules, priced with their parts", async () => {
    const add = async (body: Record<string, unknown>) =>
      (await owner("POST", "/v1/catalog/items", { manufacturer: "יצרן בדוי", ...body })).json().id as string;
    const panelId = await add({
      category: "panel",
      model: "P-500",
      specs: { powerW: 500, lengthMm: 2000, widthMm: 1134, efficiency: 0.22 },
    });
    const inverterId = await add({
      category: "inverter",
      model: "H-50",
      specs: { type: "hybrid", acKw: 50, mpptCount: 4, phases: 3, maxDcAcRatio: 1.5, batteryGroups: ["HV"] },
      rules: { maxParallel: 4 },
    });
    const batteryId = await add({
      category: "battery",
      model: "B-16",
      specs: { nominalKwh: 16, depthOfDischarge: 0.9, roundTripEfficiency: 0.92, cRate: 0.5 },
      rules: { maxParallel: 6, maxPerInverter: 6, compatGroup: "HV" },
    });
    const unpriced = await add({
      category: "battery",
      model: "B-X",
      specs: { nominalKwh: 10, depthOfDischarge: 0.9, roundTripEfficiency: 0.9, cRate: 0.5 },
    });
    expect(unpriced).toEqual(expect.any(String));
    const list = (
      await owner("POST", "/v1/catalog/price-lists", { name: "מחירון", validFrom: "2026-01-01" })
    ).json();
    for (const [id, saleIls] of [
      [panelId, 300],
      [inverterId, 30_000],
      [batteryId, 20_000],
    ] as const) {
      await owner("PUT", `/v1/catalog/price-lists/${list.id}/prices/${id}`, { saleIls });
    }
    const body = sizing({
      pv: { minKwp: 0, maxKwp: 60, stepKwp: 20.2 },
      storage: { maxKwh: 120, stepKwh: 40 },
      // installation and the rest, on top of the parts
      costs: { pvPerKwp: 1_000, pvFixed: 0, storagePerKwh: 0, storageFixed: 0 },
      catalog: { panelId, batteryId },
    });
    const job = await finished(
      owner,
      (await owner("POST", `/v1/projects/${projectId}/sizing`, body)).json().id,
    );
    expect(job.status).toBe("done");
    const res = job.result;
    // 20.2 → 41 panels → 20.5 kWp; 40.4 → 81 → 40.5; 60 = 120 panels; 40 kWh → 3 modules → 48; 80 → 5;
    // 120 → 8 modules, more than the 6 allowed in parallel
    expect(res.pvCandidates).toEqual([0, 20.5, 40.5, 60]);
    expect(res.storageCandidates).toEqual([0, 48, 80, 128]);
    expect(
      res.rows
        .filter((x: { reason: string }) => x.reason === "NO_COMBINATION")
        .map((x: { storageKwh: number }) => x.storageKwh),
    ).toEqual([128, 128, 128, 128]);
    expect(res.catalog).toMatchObject({
      priceList: { id: list.id },
      panel: { id: panelId, name: "יצרן בדוי P-500" },
      battery: { id: batteryId },
    });
    const row = res.rows.find(
      (x: { kwp: number; storageKwh: number }) => x.kwp === 20.5 && x.storageKwh === 48,
    );
    // 41 panels × ₪300 + one hybrid inverter + 1,000 × 20.5 kWp; 3 modules × ₪20,000
    expect(row.capexExVat).toBe(41 * 300 + 30_000 + 1_000 * 20.5 + 3 * 20_000);
    if (res.best.kwp > 0) {
      expect(res.best.parts.panel).toEqual({ itemId: panelId, count: res.best.kwp / 0.5 });
      expect(res.best.capexExVat.pv).toBeGreaterThan(1_000 * res.best.kwp);
    }

    const bad = await owner("POST", `/v1/projects/${projectId}/sizing`, {
      ...body,
      catalog: { panelId, batteryId: unpriced },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toMatchObject({ code: "SIZING_CATALOG", details: { missing: "battery" } });
  });

  it("keeps the backup floor, and fails clearly when nothing fits", async () => {
    const floor = await finished(
      owner,
      (await owner("POST", `/v1/projects/${projectId}/sizing`, sizing({ minStorageKwh: 75 }))).json().id,
    );
    expect(floor.result.storageCandidates).toEqual([0, 50, 75, 100]);
    expect(floor.result.best.storageKwh).toBeGreaterThanOrEqual(75);

    const none = await finished(
      owner,
      (await owner("POST", `/v1/projects/${projectId}/sizing`, sizing({ budgetExVat: 1_000 }))).json().id,
    );
    expect(none).toMatchObject({ status: "failed", error: { code: "NO_FEASIBLE" }, result: null });
  });

  it("validates the ranges, limits open runs and keeps companies apart", async () => {
    const big = await owner(
      "POST",
      `/v1/projects/${projectId}/sizing`,
      sizing({ pv: { maxKwp: 1000, stepKwp: 1 } }),
    );
    expect(big.statusCode).toBe(400);
    const first = await owner("POST", `/v1/projects/${projectId}/sizing`, sizing());
    const second = await owner("POST", `/v1/projects/${projectId}/sizing`, sizing());
    const third = await owner("POST", `/v1/projects/${projectId}/sizing`, sizing());
    expect([first.statusCode, second.statusCode]).toEqual([202, 202]);
    expect(third.statusCode).toBe(429);
    expect(third.json().error.code).toBe("TOO_MANY_JOBS");
    const other = await env.as("owner-b", env.tenantB);
    expect((await other("GET", `/v1/jobs/${first.json().id}`)).statusCode).toBe(404);
    expect((await other("POST", `/v1/projects/${projectId}/sizing`, sizing())).statusCode).toBe(404);
    const viewer = await env.as("viewer-a", env.tenantA);
    expect((await viewer("POST", `/v1/projects/${projectId}/sizing`, sizing())).statusCode).toBe(403);
    expect((await viewer("GET", `/v1/jobs/${first.json().id}`)).statusCode).toBe(200);
    await finished(owner, first.json().id);
    await finished(owner, second.json().id);
  });

  it("reports a job whose process stopped as interrupted", async () => {
    const [row] = await env.admin.queryRaw<{ id: string }>(
      `insert into jobs (tenant_id, project_id, kind, status, input, created_at)
       values ($1, $2, 'sizing', 'running', $3::jsonb, now() - interval '11 minutes') returning id`,
      [env.tenantA, projectId, JSON.stringify(sizing())],
    );
    const job = (await owner("GET", `/v1/jobs/${row!.id}`)).json();
    expect(job).toMatchObject({ status: "failed", error: { code: "INTERRUPTED" } });
  });
});
