import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;
let admin: Client;

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
  // an administrator of company A, for the owner-only rules
  const [u] = await env.admin.queryRaw<{ id: string }>(
    "insert into users (external_id, email) values ('admin-a', 'admin-a@example.test') returning id",
  );
  env.users["admin-a"] = u!.id;
  await env.admin.queryRaw("insert into memberships (tenant_id, user_id, roles) values ($1, $2, '{admin}')", [
    env.tenantA,
    u!.id,
  ]);
  admin = await env.as("admin-a", env.tenantA);
});
afterAll(async () => env.close());

const invite = async (by: Client, email: string, roles: string[]) => {
  const r = await by("POST", "/v1/invitations", { email, roles });
  return { status: r.statusCode, body: r.json() };
};

describe("team", () => {
  it("lists members with roles and status for owners and admins only", async () => {
    const r = await owner("GET", "/v1/team");
    expect(r.statusCode).toBe(200);
    const t = r.json();
    const emails = t.members.map((m: { email: string }) => m.email).sort();
    expect(emails).toEqual(
      ["admin-a", "engineer-a", "owner-a", "sales-a", "viewer-a"].map((s) => `${s}@example.test`),
    );
    expect(t.members.find((m: { self: boolean }) => m.self).email).toBe("owner-a@example.test");
    expect((await admin("GET", "/v1/team")).statusCode).toBe(200);
    for (const sub of ["sales-a", "engineer-a", "viewer-a"]) {
      const c = await env.as(sub, env.tenantA);
      expect((await c("GET", "/v1/team")).statusCode, sub).toBe(403);
      // everyone can see whom work can be assigned to
      expect((await c("GET", "/v1/members")).statusCode, sub).toBe(200);
    }
  });

  it("invites by link: the invited email joins with the invited roles, once", async () => {
    const { status, body } = await invite(owner, "New.Person@Example.test", ["sales"]);
    expect(status).toBe(201);
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(body.invitation).toMatchObject({
      email: "new.person@example.test",
      roles: ["sales"],
      status: "open",
    });

    const stranger = await env.identity({ subject: "stranger", email: "someone@else.test" });
    const preview = (await stranger("POST", "/v1/invitations/preview", { token: body.token })).json();
    expect(preview).toMatchObject({ status: "open", company: "חברה א (בדויה)", roles: ["sales"] });
    // the link alone is not enough: the signed-in email must be the invited one, and verified
    const wrong = await stranger("POST", "/v1/invitations/accept", { token: body.token });
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json().error.code).toBe("INVITATION_EMAIL_MISMATCH");
    const unverified = await env.identity({
      subject: "new-person",
      email: "new.person@example.test",
      emailVerified: false,
    });
    expect(
      (await unverified("POST", "/v1/invitations/accept", { token: body.token })).json().error.code,
    ).toBe("EMAIL_NOT_VERIFIED");

    const person = await env.identity({
      subject: "new-person",
      email: "New.Person@example.test",
      name: "אדם חדש",
    });
    const ok = await person("POST", "/v1/invitations/accept", { token: body.token });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ tenantId: env.tenantA, roles: ["sales"], alreadyMember: false });
    const me = (await (await env.as("new-person", env.tenantA))("GET", "/v1/me")).json();
    expect(me.roles).toEqual(["sales"]);
    expect((await person("GET", "/v1/me/companies")).json().items).toEqual([
      { tenantId: env.tenantA, name: "חברה א (בדויה)", roles: ["sales"] },
    ]);
    const again = await person("POST", "/v1/invitations/accept", { token: body.token });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe("INVITATION_USED");

    const log = (await owner("GET", "/v1/audit?entity=invitation")).json();
    expect(log.items.map((i: { action: string }) => i.action)).toEqual(
      expect.arrayContaining(["create", "accept"]),
    );
    const team = (await owner("GET", "/v1/team")).json();
    expect(team.members.find((m: { email: string }) => m.email === "new.person@example.test")).toMatchObject({
      displayName: "אדם חדש",
      roles: ["sales"],
      active: true,
    });
  });

  it("refuses revoked, expired and unknown links, and keeps one live link per email", async () => {
    const first = await invite(owner, "late@example.test", ["viewer"]);
    const second = await invite(owner, "late@example.test", ["engineer"]);
    const late = await env.identity({ subject: "late", email: "late@example.test" });
    // the newer invitation replaced the older one
    const old = await late("POST", "/v1/invitations/accept", { token: first.body.token });
    expect(old.statusCode).toBe(410);
    expect(old.json().error.code).toBe("INVITATION_REVOKED");

    const revoked = await owner("POST", `/v1/invitations/${second.body.invitation.id}/revoke`);
    expect(revoked.json().status).toBe("revoked");
    expect((await late("POST", "/v1/invitations/preview", { token: second.body.token })).json().status).toBe(
      "revoked",
    );

    const third = await invite(owner, "late@example.test", ["engineer"]);
    await env.admin.queryRaw(
      "update invitations set expires_at = now() - interval '1 minute' where id = $1",
      [third.body.invitation.id],
    );
    const expired = await late("POST", "/v1/invitations/accept", { token: third.body.token });
    expect(expired.statusCode).toBe(410);
    expect(expired.json().error.code).toBe("INVITATION_EXPIRED");

    const unknown = await late("POST", "/v1/invitations/accept", { token: "A".repeat(43) });
    expect(unknown.statusCode).toBe(404);
    expect((await late("POST", "/v1/invitations/accept", { token: "short" })).statusCode).toBe(400);
    expect((await late("GET", "/v1/me/companies")).json().items).toEqual([]);
  });

  it("keeps owner rights with owners", async () => {
    const r = await invite(admin, "boss@example.test", ["owner"]);
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("OWNER_ONLY");
    const engineer = env.users["engineer-a"]!;
    expect(
      (await admin("PATCH", `/v1/members/${engineer}`, { roles: ["engineer", "owner"] })).statusCode,
    ).toBe(403);
    expect((await admin("PATCH", `/v1/members/${env.users["owner-a"]}`, { active: false })).statusCode).toBe(
      403,
    );
    expect(
      (await admin("PATCH", `/v1/members/${engineer}`, { roles: ["engineer", "sales"] })).statusCode,
    ).toBe(200);
    expect(
      (await owner("POST", "/v1/invitations", { email: "dup@example.test", roles: [] })).statusCode,
    ).toBe(400);
    const already = await invite(owner, "sales-a@example.test", ["sales"]);
    expect(already.status).toBe(409);
    expect(already.body.error.code).toBe("ALREADY_MEMBER");
  });

  it("never leaves the company without an active owner, and members cannot deactivate themselves", async () => {
    const me = env.users["owner-a"]!;
    const demote = await owner("PATCH", `/v1/members/${me}`, { roles: ["admin"] });
    expect(demote.statusCode).toBe(409);
    expect(demote.json().error.code).toBe("LAST_OWNER");
    const self = await owner("PATCH", `/v1/members/${me}`, { active: false });
    expect(self.statusCode).toBe(409);
    expect(self.json().error.code).toBe("CANNOT_DISABLE_SELF");
  });

  it("deactivates a member immediately, hands their projects on, and can restore them", async () => {
    const sales = await env.as("sales-a", env.tenantA);
    const c = (await sales("POST", "/v1/customers", customer("לקוח של מוכר"))).json();
    const p = (await sales("POST", "/v1/projects", { customerId: c.id, title: "פרויקט של מוכר" })).json();
    // whoever opens a project is responsible for it
    expect(p.ownerUserId).toBe(env.users["sales-a"]);

    const salesId = env.users["sales-a"]!;
    const off = await owner("PATCH", `/v1/members/${salesId}`, { active: false });
    expect(off.statusCode).toBe(200);
    expect(off.json()).toMatchObject({ active: false });
    // the same token is refused from the next request on
    expect((await sales("GET", "/v1/customers")).statusCode).toBe(403);
    expect(
      (await owner("GET", "/v1/members")).json().items.map((m: { userId: string }) => m.userId),
    ).not.toContain(salesId);

    // a project cannot be given to someone who is not an active member
    const bad = await owner("PATCH", `/v1/projects/${p.id}`, { ownerUserId: salesId });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe("NOT_ACTIVE_MEMBER");
    expect(
      (await owner("PATCH", `/v1/projects/${p.id}`, { ownerUserId: env.users["outsider"] })).statusCode,
    ).toBe(400);

    const moved = await owner("POST", `/v1/members/${salesId}/transfer`, {
      toUserId: env.users["engineer-a"],
    });
    expect(moved.json()).toEqual({ projects: 1 });
    expect((await owner("GET", `/v1/projects/${p.id}`)).json().ownerUserId).toBe(env.users["engineer-a"]);
    expect(
      (await owner("POST", `/v1/members/${salesId}/transfer`, { toUserId: salesId })).json().error.code,
    ).toBe("SAME_MEMBER");

    expect((await owner("PATCH", `/v1/members/${salesId}`, { active: true })).statusCode).toBe(200);
    expect((await sales("GET", "/v1/customers")).statusCode).toBe(200);
    const log = (await owner("GET", "/v1/audit?entity=membership")).json();
    expect(log.items.map((i: { action: string }) => i.action)).toEqual(
      expect.arrayContaining(["update", "transfer"]),
    );
  });

  it("restores a deactivated member who accepts a new invitation, with the new roles", async () => {
    const viewer = env.users["viewer-a"]!;
    await owner("PATCH", `/v1/members/${viewer}`, { active: false });
    const r = await invite(owner, "viewer-a@example.test", ["engineer"]);
    expect(r.status).toBe(201);
    const back = await env.identity({ subject: "viewer-a", email: "viewer-a@example.test" });
    expect((await back("POST", "/v1/invitations/accept", { token: r.body.token })).json()).toMatchObject({
      roles: ["engineer"],
      alreadyMember: false,
    });
    const me = (await (await env.as("viewer-a", env.tenantA))("GET", "/v1/me")).json();
    expect(me.roles).toEqual(["engineer"]);
  });

  it("keeps companies apart", async () => {
    const { body } = await invite(owner, "apart@example.test", ["viewer"]);
    const b = await env.as("owner-b", env.tenantB);
    expect((await b("GET", "/v1/team")).json().invitations).toEqual([]);
    expect((await b("POST", `/v1/invitations/${body.invitation.id}/revoke`)).statusCode).toBe(404);
    expect((await b("PATCH", `/v1/members/${env.users["engineer-a"]}`, { active: false })).statusCode).toBe(
      404,
    );
    expect(
      (await b("POST", `/v1/members/${env.users["engineer-a"]}/transfer`, { toUserId: env.users["owner-b"] }))
        .statusCode,
    ).toBe(404);
  });

  it("answers the companies list on every page load, also for an office behind one address", async () => {
    const person = await env.as("owner-a", env.tenantA);
    const statuses = new Set<number>();
    // more than the 30 a minute of the routes that take a token from a link
    for (let i = 0; i < 45; i++) statuses.add((await person("GET", "/v1/me/companies")).statusCode);
    expect([...statuses]).toEqual([200]);
  });
});
