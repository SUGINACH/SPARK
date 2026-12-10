import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { customer, createTestEnv, type TestEnv } from "./helpers";

let env: TestEnv;
beforeAll(async () => {
  env = await createTestEnv();
});
afterAll(async () => env.close());

describe("customers, contacts and sites", () => {
  it("creates, searches, updates and soft-deletes, with an audit trail", async () => {
    const a = await env.as("owner-a", env.tenantA);
    const created = await a("POST", "/v1/customers", {
      ...customer("ישיבת דוגמה (בדויה)"),
      kind: "nonProfit",
      vatReclaim: false,
      locality: "ירושלים",
    });
    expect(created.statusCode).toBe(201);
    const c = created.json();
    expect(c).toMatchObject({ kind: "nonProfit", vatReclaim: false, locality: "ירושלים" });

    await a("POST", "/v1/customers", customer("מפעל לדוגמה"));
    const search = (await a("GET", "/v1/customers?q=" + encodeURIComponent("ישיבת"))).json();
    expect(search.items.map((x: { name: string }) => x.name)).toEqual(["ישיבת דוגמה (בדויה)"]);
    const wildcard = (await a("GET", "/v1/customers?q=" + encodeURIComponent("%"))).json();
    expect(wildcard.items).toHaveLength(0); // LIKE wildcards are escaped

    const patched = await a("PATCH", `/v1/customers/${c.id}`, { phone: "02-5555555", notes: "פרטי" });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().phone).toBe("02-5555555");

    const contact = await a("POST", `/v1/customers/${c.id}/contacts`, { name: "איש קשר בדוי", role: "גזבר" });
    expect(contact.statusCode).toBe(201);
    const site = await a("POST", `/v1/customers/${c.id}/sites`, {
      name: "בניין ראשי",
      roofAreaM2: 400,
      tariffPlan: { kind: "tou", voltage: "LV" },
    });
    expect(site.statusCode).toBe(201);
    const full = (await a("GET", `/v1/customers/${c.id}`)).json();
    expect(full.contacts).toHaveLength(1);
    expect(full.sites[0]).toMatchObject({ name: "בניין ראשי", roofAreaM2: 400, existingKwp: 0 });

    const audit = (await a("GET", `/v1/audit?entity=customer&entityId=${c.id}`)).json();
    expect(audit.items.map((x: { action: string }) => x.action)).toEqual(["update", "create"]);
    const update = audit.items[0];
    expect(update.changes.phone).toEqual({ from: "050-0000000", to: "02-5555555" });
    expect(update.changes.notes).toEqual({ changed: true }); // free text is not copied into the log
    expect(update.actorUserId).toBe(env.users["owner-a"]);

    expect((await a("DELETE", `/v1/customers/${c.id}`)).statusCode).toBe(204);
    expect((await a("GET", `/v1/customers/${c.id}`)).statusCode).toBe(404);
  });

  it("returns explained validation errors", async () => {
    const a = await env.as("owner-a", env.tenantA);
    const r = await a("POST", "/v1/customers", { kind: "other", name: "", vatReclaim: "yes" });
    expect(r.statusCode).toBe(400);
    const body = r.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.details.map((d: { path: string }) => d.path)).toEqual(
      expect.arrayContaining(["kind", "name", "vatReclaim"]),
    );
    expect((await a("GET", "/v1/customers/not-a-uuid")).statusCode).toBe(400);
  });
});

describe("projects and pipeline", () => {
  it("moves through allowed stages only, logging activities", async () => {
    const a = await env.as("sales-a", env.tenantA);
    const c = (await a("POST", "/v1/customers", customer("לקוח פרויקט"))).json();
    const p = (
      await a("POST", "/v1/projects", {
        customerId: c.id,
        title: 'מערכת 100 קוו"ט + אגירה',
        expectedValueIls: 450000,
      })
    ).json();
    expect(p.stage).toBe("lead");
    const ok = await a("POST", `/v1/projects/${p.id}/stage`, { stage: "analysis", note: 'התקבל קובץ חח"י' });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().stage).toBe("analysis");
    const bad = await a("POST", `/v1/projects/${p.id}/stage`, { stage: "won" });
    expect(bad.statusCode).toBe(409);
    expect(bad.json().error.details.allowed).toEqual(["design", "lost"]);

    const task = (
      await a("POST", `/v1/projects/${p.id}/activities`, {
        kind: "task",
        text: "לתאם סקר גג",
        dueAt: "2027-01-05T09:00:00+02:00",
      })
    ).json();
    expect(task.dueAt).toBe("2027-01-05T07:00:00.000Z");
    expect((await a("POST", `/v1/activities/${task.id}/done`)).json().doneAt).not.toBeNull();

    const detail = (await a("GET", `/v1/projects/${p.id}`)).json();
    expect(detail.activities.map((x: { kind: string }) => x.kind)).toEqual(["task", "stageChange"]);
    expect(detail.nextStages).toEqual(["design", "lost"]);
    const list = (await a("GET", "/v1/projects?stage=analysis")).json();
    expect(list.items.map((x: { id: string }) => x.id)).toContain(p.id);
    expect(list.items.find((x: { id: string }) => x.id === p.id).customerName).toBe("לקוח פרויקט");
    expect(detail.customerName).toBe("לקוח פרויקט");
  });

  it("rejects a site of another customer", async () => {
    const a = await env.as("owner-a", env.tenantA);
    const c1 = (await a("POST", "/v1/customers", customer("לקוח 1"))).json();
    const c2 = (await a("POST", "/v1/customers", customer("לקוח 2"))).json();
    const s2 = (await a("POST", `/v1/customers/${c2.id}/sites`, { name: "אתר של 2" })).json();
    const r = await a("POST", "/v1/projects", { customerId: c1.id, siteId: s2.id, title: "x" });
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe("INVALID_SITE");
  });
});
