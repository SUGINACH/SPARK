import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mintDevToken } from "../src/auth/tokens";
import { withTenant } from "../src/db/database";
import { TENANT_TABLES } from "../src/db/migrations";
import { customer, createTestEnv, SECRET, type TestEnv } from "./helpers";

let env: TestEnv;

/** Drizzle wraps driver errors ("Failed query: …"); the database's reason is in `cause`. */
async function expectDbError(run: Promise<unknown>, reason: RegExp): Promise<void> {
  try {
    await run;
  } catch (e) {
    const err = e as Error & { cause?: Error };
    expect(`${err.message} ${err.cause?.message ?? ""}`).toMatch(reason);
    return;
  }
  throw new Error("expected the database to refuse");
}
beforeAll(async () => {
  env = await createTestEnv();
});
afterAll(async () => env.close());

describe("authentication and roles", () => {
  it("serves health without authentication", async () => {
    const r = await env.app.inject({ method: "GET", url: "/health" });
    expect(r.statusCode).toBe(200);
  });

  it("rejects missing, invalid and foreign-issuer tokens", async () => {
    expect((await env.app.inject({ method: "GET", url: "/v1/me" })).statusCode).toBe(401);
    const bad = await env.app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: "Bearer nope", "x-tenant-id": env.tenantA },
    });
    expect(bad.statusCode).toBe(401);
    expect(bad.json().error.code).toBe("UNAUTHORIZED");
    const other = await mintDevToken("another-secret-0123456789-0123456789", { subject: "owner-a" });
    const forged = await env.app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: `Bearer ${other}`, "x-tenant-id": env.tenantA },
    });
    expect(forged.statusCode).toBe(401);
  });

  it("requires a company header and membership", async () => {
    const token = await mintDevToken(SECRET, { subject: "owner-a" });
    const noTenant = await env.app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(noTenant.statusCode).toBe(400);
    expect((await (await env.as("outsider", env.tenantA))("GET", "/v1/me")).statusCode).toBe(403);
    expect((await (await env.as("owner-a", env.tenantB))("GET", "/v1/me")).statusCode).toBe(403);
    const me = await (await env.as("engineer-a", env.tenantA))("GET", "/v1/me");
    expect(me.json()).toMatchObject({
      tenantId: env.tenantA,
      roles: ["engineer"],
      userId: env.users["engineer-a"],
    });
  });

  it("enforces permissions by role", async () => {
    const viewer = await env.as("viewer-a", env.tenantA);
    expect((await viewer("GET", "/v1/customers")).statusCode).toBe(200);
    const denied = await viewer("POST", "/v1/customers", customer());
    expect(denied.statusCode).toBe(403);
    expect((await viewer("GET", "/v1/audit")).statusCode).toBe(403);
    const engineer = await env.as("engineer-a", env.tenantA);
    expect((await engineer("POST", "/v1/customers", customer())).statusCode).toBe(403);
    const sales = await env.as("sales-a", env.tenantA);
    expect((await sales("POST", "/v1/customers", customer())).statusCode).toBe(201);
  });
});

describe("tenant isolation (ADR-0006)", () => {
  it("hides one company's customers from another, through every endpoint", async () => {
    const a = await env.as("owner-a", env.tenantA);
    const b = await env.as("owner-b", env.tenantB);
    const created = (await a("POST", "/v1/customers", customer("לקוח של חברה א"))).json();
    const listB = (await b("GET", "/v1/customers")).json();
    expect(listB.items.map((c: { id: string }) => c.id)).not.toContain(created.id);
    expect((await b("GET", `/v1/customers/${created.id}`)).statusCode).toBe(404);
    expect((await b("PATCH", `/v1/customers/${created.id}`, { name: "x" })).statusCode).toBe(404);
    expect((await b("DELETE", `/v1/customers/${created.id}`)).statusCode).toBe(404);
    expect((await b("POST", "/v1/projects", { customerId: created.id, title: "x" })).statusCode).toBe(404);
    expect((await a("GET", `/v1/customers/${created.id}`)).json().name).toBe("לקוח של חברה א");
  });

  it("enforces isolation in the database itself, even for direct SQL", async () => {
    const a = await env.as("owner-a", env.tenantA);
    const created = (await a("POST", "/v1/customers", customer("שורה של א"))).json();
    const seen = await withTenant(env.database, env.tenantB, (tx) =>
      tx.execute(sql`select count(*)::int as n from customers where id = ${created.id}`),
    );
    expect((seen as unknown as { rows: { n: number }[] }).rows[0]!.n).toBe(0);
    await expectDbError(
      withTenant(env.database, env.tenantB, (tx) =>
        tx.execute(
          sql`insert into customers (tenant_id, kind, name) values (${env.tenantA}, 'business', 'הזרקה')`,
        ),
      ),
      /row-level security/,
    );
    const updated = await withTenant(env.database, env.tenantB, (tx) =>
      tx.execute(sql`update customers set name = 'x' where id = ${created.id}`),
    );
    // PGlite reports affectedRows, node-postgres rowCount
    const changed = updated as unknown as { affectedRows?: number; rowCount?: number };
    expect(changed.affectedRows ?? changed.rowCount).toBe(0);
    await expectDbError(
      withTenant(env.database, env.tenantB, (tx) =>
        tx.execute(
          sql`insert into projects (tenant_id, customer_id, title) values (${env.tenantB}, ${created.id}, 'x')`,
        ),
      ),
      /foreign key/,
    );
  });

  it("fails closed when no company is set", async () => {
    const rows = await env.database.db.transaction(async (tx) => {
      await tx.execute(sql`set local role app_user`);
      return tx.execute(sql`select count(*)::int as n from customers`);
    });
    expect((rows as unknown as { rows: { n: number }[] }).rows[0]!.n).toBe(0);
  });

  it("has RLS enabled, forced and a tenant policy on every table with tenant data", async () => {
    const tables = await env.admin.queryRaw<{ table_name: string }>(
      "select table_name from information_schema.columns where table_schema = 'public' and column_name = 'tenant_id' order by 1",
    );
    const names = tables.map((t) => t.table_name).filter((t) => t !== "memberships");
    expect(names.sort()).toEqual([...TENANT_TABLES].sort());
    for (const t of names) {
      const [c] = await env.admin.queryRaw<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
        "select relrowsecurity, relforcerowsecurity from pg_class where relname = $1",
        [t],
      );
      expect(c, t).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
      const policies = await env.admin.queryRaw(
        "select 1 from pg_policies where tablename = $1 and policyname = 'tenant_isolation'",
        [t],
      );
      expect(policies.length, t).toBe(1);
    }
  });

  it("keeps the audit log append-only for the application", async () => {
    await expectDbError(
      withTenant(env.database, env.tenantA, (tx) =>
        tx.execute(sql`update audit_log set action = 'tampered'`),
      ),
      /permission denied/,
    );
    await expectDbError(
      withTenant(env.database, env.tenantA, (tx) => tx.execute(sql`delete from audit_log`)),
      /permission denied/,
    );
  });
});
