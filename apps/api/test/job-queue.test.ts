import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { JobRunner } from "../src/jobs/runner";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;
let projectId: string;

const sizing = {
  load: { kind: "annual", annualKwh: 60_000, propertyType: "office" },
  metering: "selfConsumptionSurplus",
  connectionRequestDate: "2026-06-01",
  firstYear: 2027,
  pv: { minKwp: 0, maxKwp: 40, stepKwp: 20 },
  storage: { maxKwh: 0, stepKwh: 10 },
  costs: { pvPerKwp: 2_600, pvFixed: 5_000, storagePerKwh: 1_400, storageFixed: 15_000 },
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function settle(id: string) {
  for (let i = 0; i < 300; i++) {
    const job = (await owner("GET", `/v1/jobs/${id}`)).json();
    if (job.status === "done" || job.status === "failed") return job;
    await sleep(100);
  }
  throw new Error("the job did not finish");
}

beforeAll(async () => {
  // JOBS_MODE=worker: the API only queues; worker processes run the jobs
  env = await createTestEnv({ jobs: (db) => new JobRunner(db, { runsJobs: false }) });
  owner = await env.as("owner-a", env.tenantA);
  const c = (await owner("POST", "/v1/customers", { ...customer("עסק בדוי"), kind: "business" })).json();
  projectId = (await owner("POST", "/v1/projects", { customerId: c.id, title: "תור משותף" })).json().id;
});
afterAll(async () => env.close());

describe("the shared job queue (B-07)", () => {
  it("keeps a job queued until a worker takes it, and each job runs once across workers", async () => {
    const first = (await owner("POST", `/v1/projects/${projectId}/sizing`, sizing)).json();
    const second = (await owner("POST", `/v1/projects/${projectId}/sizing`, sizing)).json();
    await sleep(300);
    expect((await owner("GET", `/v1/jobs/${first.id}`)).json().status).toBe("queued");

    // two worker processes, each running one job at a time
    const a = new JobRunner(env.database, { workerId: "worker-a", pollMs: 100 });
    const b = new JobRunner(env.database, { workerId: "worker-b", pollMs: 100 });
    try {
      a.notify();
      b.notify();
      const done = [await settle(first.id), await settle(second.id)];
      expect(done.map((j) => j.status)).toEqual(["done", "done"]);
      const rows = await env.admin.queryRaw<{ attempts: number; worker: string; payload: unknown }>(
        "select attempts, worker, payload from jobs where id = any($1::uuid[])",
        [[first.id, second.id]],
      );
      expect(rows.map((r) => r.attempts)).toEqual([1, 1]);
      expect(rows.every((r) => r.worker === "worker-a" || r.worker === "worker-b")).toBe(true);
      // what was needed to run the job is gone once it ended
      expect(rows.map((r) => r.payload)).toEqual([null, null]);
    } finally {
      await a.close();
      await b.close();
    }
  });

  it("reports a job nobody took, or one whose worker stopped, as interrupted", async () => {
    const [queued] = await env.admin.queryRaw<{ id: string }>(
      `insert into jobs (tenant_id, project_id, kind, status, input, created_at)
       values ($1, $2, 'sizing', 'queued', $3::jsonb, now() - interval '11 minutes') returning id`,
      [env.tenantA, projectId, JSON.stringify(sizing)],
    );
    expect((await owner("GET", `/v1/jobs/${queued!.id}`)).json()).toMatchObject({
      status: "failed",
      error: { code: "INTERRUPTED" },
    });
    const [silent] = await env.admin.queryRaw<{ id: string }>(
      `insert into jobs (tenant_id, project_id, kind, status, input, started_at, heartbeat_at)
       values ($1, $2, 'sizing', 'running', $3::jsonb, now() - interval '5 minutes', now() - interval '3 minutes')
       returning id`,
      [env.tenantA, projectId, JSON.stringify(sizing)],
    );
    expect((await owner("GET", `/v1/jobs/${silent!.id}`)).json().status).toBe("failed");
    const [alive] = await env.admin.queryRaw<{ id: string }>(
      `insert into jobs (tenant_id, project_id, kind, status, input, started_at, heartbeat_at)
       values ($1, $2, 'sizing', 'running', $3::jsonb, now() - interval '5 minutes', now() - interval '10 seconds')
       returning id`,
      [env.tenantA, projectId, JSON.stringify(sizing)],
    );
    expect((await owner("GET", `/v1/jobs/${alive!.id}`)).json().status).toBe("running");
  });
});
