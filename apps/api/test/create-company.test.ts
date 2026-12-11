import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCompany } from "../src/admin/create-company";
import { createTestEnv, type TestEnv } from "./helpers";

let env: TestEnv;
beforeAll(async () => {
  env = await createTestEnv();
});
afterAll(async () => env.close());

/** Onboarding (H-07): a company and its first owner, from the operator's command. */
describe("creating a company", () => {
  it("makes the company and an owner's invitation that the invited person accepts", async () => {
    const c = await createCompany(env.admin, {
      name: " סולאר בדוי בע״מ ",
      ownerEmail: "First.Owner@Example.test",
    });
    expect(c.ownerEmail).toBe("first.owner@example.test");
    expect(c.token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const person = await env.identity({
      subject: "first-owner",
      email: "first.owner@example.test",
      name: "בעלים",
    });
    const preview = (await person("POST", "/v1/invitations/preview", { token: c.token })).json();
    expect(preview).toMatchObject({ status: "open", company: "סולאר בדוי בע״מ", roles: ["owner"] });
    const accepted = await person("POST", "/v1/invitations/accept", { token: c.token });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toMatchObject({ tenantId: c.tenantId, roles: ["owner"] });

    const owner = await env.as("first-owner", c.tenantId);
    expect((await owner("GET", "/v1/me")).json().roles).toEqual(["owner"]);
    const log = (await owner("GET", "/v1/audit?entity=tenant")).json().items;
    expect(log[0]).toMatchObject({ action: "create", entityId: c.tenantId, actorUserId: null });
    // nothing of it is visible to another company
    const other = await env.as("owner-a", env.tenantA);
    expect((await other("GET", "/v1/audit?entity=tenant")).json().items).toEqual([]);
  });

  it("refuses a bad email or an empty name, and creates nothing", async () => {
    const before = await env.admin.queryRaw<{ n: number }>("select count(*)::int as n from tenants");
    await expect(createCompany(env.admin, { name: "חברה", ownerEmail: "not-an-email" })).rejects.toThrow();
    await expect(createCompany(env.admin, { name: "  ", ownerEmail: "a@example.test" })).rejects.toThrow();
    const after = await env.admin.queryRaw<{ n: number }>("select count(*)::int as n from tenants");
    expect(after[0]!.n).toBe(before[0]!.n);
  });
});
