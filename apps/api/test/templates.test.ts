import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;
let sales: Client;
let projectId: string;
let designId: string;

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
  sales = await env.as("sales-a", env.tenantA);
  const c = (
    await owner("POST", "/v1/customers", { ...customer("לקוח בדוי"), kind: "business", vatReclaim: true })
  ).json();
  projectId = (await owner("POST", "/v1/projects", { customerId: c.id, title: "פרויקט בדוי" })).json().id;
  designId = (
    await owner("POST", `/v1/projects/${projectId}/designs`, {
      name: "חלופה",
      load: { kind: "annual", annualKwh: 60_000, propertyType: "office" },
      system: { kwp: 30 },
      metering: "selfConsumptionSurplus",
      connectionRequestDate: "2026-06-01",
      firstYear: 2027,
      capexExVat: { pv: 90_000 },
    })
  ).json().id;
});
afterAll(async () => env.close());

describe("proposal templates (Q-03)", () => {
  let id: string;

  it("lists the built-in templates and copies one for the company to edit", async () => {
    const list = (await sales("GET", "/v1/proposal-templates")).json();
    expect(list.items.map((i: { id: string; builtIn: boolean }) => [i.id, i.builtIn])).toEqual([
      ["standard", true],
      ["short", true],
    ]);
    expect(list.defaultId).toBe("standard");
    expect(list.mergeFields).toContain("customer.name");
    expect(
      (await sales("POST", "/v1/proposal-templates", { copyFrom: "standard", name: "שלנו" })).statusCode,
    ).toBe(403);
    const r = await owner("POST", "/v1/proposal-templates", { copyFrom: "standard", name: "ההצעה שלנו" });
    expect(r.statusCode).toBe(201);
    id = r.json().template.id;
    expect(r.json().template).toMatchObject({ id, name: "ההצעה שלנו" });
    expect(r.json().template.sections.length).toBeGreaterThan(3);
  });

  it("saves edits, refuses unknown merge fields and leaves built-ins alone", async () => {
    const sections = [
      { kind: "cover", title: "הצעה לחשמל מהשמש" },
      {
        kind: "text",
        heading: "פתיחה",
        body: "שלום {{customer.name}}, ההצעה בתוקף עד {{proposal.validUntil}}.",
      },
      { kind: "pricing", heading: "המחיר" },
      { kind: "signature", heading: "אישור" },
    ];
    const saved = await owner("PUT", `/v1/proposal-templates/${id}`, {
      name: "ההצעה שלנו",
      accent: "#0f6b4f",
      sections,
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().template.sections).toHaveLength(4);
    const bad = await owner("PUT", `/v1/proposal-templates/${id}`, {
      name: "x",
      sections: [{ kind: "text", body: "{{customer.secret}}" }],
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toMatchObject({
      code: "UNKNOWN_MERGE_FIELDS",
      details: { fields: ["customer.secret"] },
    });
    const builtIn = await owner("PUT", "/v1/proposal-templates/standard", { name: "x", sections });
    expect(builtIn.json().error.code).toBe("TEMPLATE_BUILT_IN");
    const preview = (await owner("POST", "/v1/proposal-templates/preview", { name: "x", sections })).json();
    expect(preview.html).toContain("לקוח לדוגמה");
    expect(preview.html).toContain("הצעה לחשמל מהשמש");
    // whoever may read templates may look at one; the data is made up
    expect((await sales("POST", "/v1/proposal-templates/preview", { name: "x", sections })).statusCode).toBe(
      200,
    );
  });

  it("makes new proposals from the company default, and keeps each version's template as it was", async () => {
    expect((await owner("PUT", `/v1/proposal-templates/${id}/default`)).statusCode).toBe(200);
    expect((await owner("GET", "/v1/settings/company")).json().proposals.defaultTemplateId).toBe(id);
    const p = (await sales("POST", `/v1/projects/${projectId}/proposals`, { designId })).json();
    expect(p.current.templateId).toBe(id);
    const doc = () => sales("GET", `/v1/proposals/${p.id}/versions/${p.current.id}/document`);
    const before = (await doc()).json().html;
    expect(before).toContain("הצעה לחשמל מהשמש");
    // editing the template later changes new versions only
    await owner("PUT", `/v1/proposal-templates/${id}`, {
      name: "ההצעה שלנו",
      sections: [
        { kind: "cover", title: "כותרת אחרת" },
        { kind: "pricing", heading: "המחיר" },
      ],
    });
    expect((await doc()).json().html).toBe(before);
  });

  it("archives a company template; the default then falls back to a built-in", async () => {
    expect((await owner("DELETE", `/v1/proposal-templates/${id}`)).statusCode).toBe(204);
    const list = (await owner("GET", "/v1/proposal-templates")).json();
    expect(list.items.map((i: { id: string }) => i.id)).toEqual(["standard", "short"]);
    expect(list.defaultId).toBe("standard");
    const p = (await sales("POST", `/v1/projects/${projectId}/proposals`, { designId })).json();
    expect(p.current.templateId).toBe("standard");
    const gone = await sales("POST", `/v1/projects/${projectId}/proposals`, { designId, templateId: id });
    expect(gone.json().error.code).toBe("UNKNOWN_TEMPLATE");
    const other = await env.as("owner-b", env.tenantB);
    expect((await other("GET", `/v1/proposal-templates/${id}`)).statusCode).toBe(404);
  });
});
