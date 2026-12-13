import { nextQuestion, SizingWizardAnswers, type SizingWizardAnswers as Answers } from "@spark/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;
let projectId: string;
let siteId: string;
let customerId: string;

const answers = (over: Record<string, unknown> = {}): Answers =>
  SizingWizardAnswers.parse({
    v: 1,
    state: "none",
    goals: ["bill", "sale"],
    propertyType: "business",
    consumption: { kind: "annual", annualKwh: 100_000 },
    timing: "day",
    site: { areaM2: 100 },
    connection: { kind: "3x40" },
    budget: { maxIls: 100_000, includesVat: true, loan: null },
    vat: "yes",
    costSource: "manual",
    costs: { pvPerKwp: 2_600, storagePerKwh: 1_400 },
    ...over,
  });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  customerId = c.id;
  const site = (
    await owner("POST", `/v1/customers/${customerId}/sites`, {
      name: "גג",
      locality: "באר שבע",
      roofAreaM2: 100,
      connectionAmps: 40,
      connectionPhases: 3,
      tariffPlan: { kind: "tou", voltage: "LV" },
    })
  ).json();
  siteId = site.id;
  projectId = (await owner("POST", "/v1/projects", { customerId, siteId, title: "אשף מידוד" })).json().id;
});
afterAll(async () => env.close());

describe("sizing wizard (W-01)", () => {
  it("saves partial answers and returns the assumptions and confidence", async () => {
    const partial = answers({ timing: undefined, skipped: ["timing"] });
    const saved = await owner("PUT", `/v1/projects/${projectId}/sizing-wizard`, partial);
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({
      ready: true,
      confidence: "low",
      vatReclaim: true,
      catalog: { available: false },
    });
    expect(saved.json().assumptions.map((a: { code: string }) => a.code)).toContain("TIMING_SKIPPED");
    const read = (await owner("GET", `/v1/projects/${projectId}/sizing-wizard`)).json();
    expect(read.answers).toMatchObject({ v: 1, consumption: { kind: "annual", annualKwh: 100_000 } });
    expect(read.profiles).toEqual([]);
    expect(nextQuestion(read.answers)).toBeNull();
  });

  it("starts a background run from the saved answers and records its job", async () => {
    expect((await owner("PUT", `/v1/projects/${projectId}/sizing-wizard`, answers())).statusCode).toBe(200);
    const started = await owner("POST", `/v1/projects/${projectId}/sizing-wizard/run`);
    expect(started.statusCode).toBe(202);
    const job = started.json();
    expect(job).toMatchObject({ kind: "sizing", status: "queued", projectId });
    const done = await finished(owner, job.id);
    expect(done.status).toBe("done");
    expect(done.result.best).toMatchObject({ kwp: expect.any(Number), storageKwh: expect.any(Number) });
    expect(done.result.best.billSavingsIls).toEqual(expect.any(Number));
    expect(done.result.best.batteryKw).toBeGreaterThanOrEqual(0);
    expect(done.result.best.inverterKva).toBeGreaterThanOrEqual(0);
    // the wizard keeps the run, so the screen can reopen its result
    const read = (await owner("GET", `/v1/projects/${projectId}/sizing-wizard`)).json();
    expect(read.lastJobId).toBe(job.id);
    expect(read.limits).toMatchObject({ roofKwp: 18 });
    expect(read.limits.connectionKva).toBeCloseTo(27.71, 1);
  }, 30_000);

  it("refuses a run that is not complete, and one without costs or a catalog", async () => {
    await owner("PUT", `/v1/projects/${projectId}/sizing-wizard`, answers({ timing: undefined }));
    const incomplete = await owner("POST", `/v1/projects/${projectId}/sizing-wizard/run`);
    expect(incomplete.statusCode).toBe(400);
    expect(incomplete.json().error.code).toBe("WIZARD_NOT_READY");
    expect(incomplete.json().error.details.code).toBe("INCOMPLETE");
    await owner(
      "PUT",
      `/v1/projects/${projectId}/sizing-wizard`,
      answers({ costs: { pvPerKwp: 0, storagePerKwh: 0 } }),
    );
    const noCosts = await owner("POST", `/v1/projects/${projectId}/sizing-wizard/run`);
    expect(noCosts.statusCode).toBe(400);
    expect(noCosts.json().error.details.code).toBe("COSTS_REQUIRED");
  });

  it("hides another company's wizard, and refuses to change it", async () => {
    const b = await env.as("owner-b", env.tenantB);
    const read = await b("GET", `/v1/projects/${projectId}/sizing-wizard`);
    expect(read.statusCode).toBe(404);
    const put = await b("PUT", `/v1/projects/${projectId}/sizing-wizard`, answers());
    expect(put.statusCode).toBe(404);
    const run = await b("POST", `/v1/projects/${projectId}/sizing-wizard/run`);
    expect(run.statusCode).toBe(404);
  });
});
