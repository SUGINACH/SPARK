import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deliverOutbox, memoryTransport, type Mailer } from "../src/email/mailer";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

const transport = memoryTransport();
const mailer: Mailer = {
  from: "Spark <no-reply@example.test>",
  appUrl: "https://app.example.test",
  transport,
};

let env: TestEnv;
let owner: Client;
let sales: Client;
let proposalId: string;

const visitor = (method: "GET" | "POST", url: string, payload?: object) =>
  env.app.inject({ method, url, ...(payload ? { payload } : {}), headers: { "user-agent": "test-browser" } });

async function approvedProposal(): Promise<string> {
  const c = (await owner("POST", "/v1/customers", customer('לקוח לדוא"ל'))).json();
  const projectId = (await owner("POST", "/v1/projects", { customerId: c.id, title: "גג" })).json().id;
  for (const stage of ["analysis", "design", "proposal"])
    await owner("POST", `/v1/projects/${projectId}/stage`, { stage });
  const designId = (
    await owner("POST", `/v1/projects/${projectId}/designs`, {
      name: "חלופה",
      load: { kind: "annual", annualKwh: 12_000, propertyType: "private_home" },
      system: { kwp: 10, batteryKwh: 0 },
      metering: "fullSale",
      capexExVat: { pv: 40_000 },
    })
  ).json().id;
  const p = (await sales("POST", `/v1/projects/${projectId}/proposals`, { designId })).json();
  await sales("POST", `/v1/proposals/${p.id}/submit`);
  return p.id;
}

const outbox = () =>
  env.admin.queryRaw<{ kind: string; status: string; attempts: number; to_address: string }>(
    "select kind, status, attempts, to_address from email_outbox order by created_at",
  );

beforeAll(async () => {
  env = await createTestEnv({ mailer });
  owner = await env.as("owner-a", env.tenantA);
  sales = await env.as("sales-a", env.tenantA);
  proposalId = await approvedProposal();
});
afterAll(async () => env.close());

describe("outgoing email", () => {
  it("emails a share link through the outbox, after the request", async () => {
    expect((await sales("GET", "/v1/email/status")).json()).toEqual({ enabled: true });
    const r = await sales("POST", `/v1/proposals/${proposalId}/links`, {
      email: "customer@example.test",
      note: "כפי שדיברנו בטלפון.",
    });
    expect(r.statusCode).toBe(201);
    expect(r.json().emailed).toBe(true);
    // nothing is sent inside the request: the message waits in the outbox
    expect(transport.sent).toHaveLength(0);
    expect(await outbox()).toEqual([
      { kind: "proposalLink", status: "queued", attempts: 0, to_address: "customer@example.test" },
    ]);
    expect(await deliverOutbox(env.database, mailer)).toEqual({ sent: 1, failed: 0 });
    const m = transport.sent[0]!;
    expect(m.subject).toMatch(/^הצעת מחיר \d{4}-\d{4} מ-חברה א \(בדויה\)$/);
    expect(m.text).toContain(`https://app.example.test/p/${r.json().token}`);
    expect(m.text).toContain("כפי שדיברנו בטלפון.");
    expect(m.html).toContain('dir="rtl"');
    expect((await outbox())[0]).toMatchObject({ status: "sent", attempts: 1 });
  });

  it("retries a message the mail server refused, and gives up after five attempts", async () => {
    await sales("POST", `/v1/proposals/${proposalId}/links`, { email: "retry@example.test" });
    transport.fail = 1;
    expect(await deliverOutbox(env.database, mailer)).toEqual({ sent: 0, failed: 1 });
    const due = "update email_outbox set next_attempt_at = now() where to_address = 'retry@example.test'";
    let [row] = (await outbox()).filter((x) => x.to_address === "retry@example.test");
    expect(row).toMatchObject({ status: "queued", attempts: 1 });
    // not due yet: the retry waits
    expect(await deliverOutbox(env.database, mailer)).toEqual({ sent: 0, failed: 0 });
    await env.admin.queryRaw(due);
    expect(await deliverOutbox(env.database, mailer)).toEqual({ sent: 1, failed: 0 });

    await sales("POST", `/v1/proposals/${proposalId}/links`, { email: "never@example.test" });
    transport.fail = 5;
    for (let i = 0; i < 5; i++) {
      await env.admin.queryRaw(
        "update email_outbox set next_attempt_at = now() where to_address = 'never@example.test'",
      );
      await deliverOutbox(env.database, mailer);
    }
    [row] = (await outbox()).filter((x) => x.to_address === "never@example.test");
    expect(row).toMatchObject({ status: "failed", attempts: 5 });
  });

  it("emails an invitation, and tells the proposal's author when it is signed", async () => {
    transport.sent.length = 0;
    const inv = await owner("POST", "/v1/invitations", {
      email: "new@example.test",
      roles: ["sales"],
      sendEmail: true,
    });
    expect(inv.statusCode).toBe(201);
    expect(inv.json().emailed).toBe(true);
    const link = (await sales("POST", `/v1/proposals/${proposalId}/links`)).json();
    expect(link.emailed).toBe(false);
    await visitor("GET", `/v1/portal/${link.token}`);
    expect(
      (await visitor("POST", `/v1/portal/${link.token}/sign`, { name: "חותם בדוי", consent: true }))
        .statusCode,
    ).toBe(200);
    await deliverOutbox(env.database, mailer);
    const invite = transport.sent.find((m) => m.to === "new@example.test")!;
    expect(invite.text).toContain(`https://app.example.test/invite/${inv.json().token}`);
    const signed = transport.sent.find((m) => m.to === "sales-a@example.test")!;
    expect(signed.subject).toMatch(/נחתמה$/);
    expect(signed.text).toContain("חותם בדוי");
    expect(signed.text).toContain(`https://app.example.test/proposals/${proposalId}`);
  });

  it("shows the outbox to those who manage settings, within the company", async () => {
    expect((await sales("GET", "/v1/email/outbox")).statusCode).toBe(403);
    const items = (await owner("GET", "/v1/email/outbox")).json().items;
    expect(items.length).toBeGreaterThan(3);
    expect(items[0]).not.toHaveProperty("html");
    const other = await env.as("owner-b", env.tenantB);
    expect((await other("GET", "/v1/email/outbox")).json().items).toEqual([]);
  });
});

describe("without outgoing email", () => {
  it("refuses to email, and says so", async () => {
    const off = await createTestEnv();
    try {
      const o = await off.as("owner-a", off.tenantA);
      expect((await o("GET", "/v1/email/status")).json()).toEqual({ enabled: false });
      const r = await o("POST", "/v1/invitations", {
        email: "x@example.test",
        roles: ["sales"],
        sendEmail: true,
      });
      expect(r.statusCode).toBe(409);
      expect(r.json().error.code).toBe("MAIL_OFF");
    } finally {
      await off.close();
    }
  });
});
