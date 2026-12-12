import { strFromU8, unzipSync } from "fflate";
import { b64, PNG_8x8 } from "./support/images";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sweepAllTenants } from "../src/modules/privacy/routes";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;
let sales: Client;

const visitor = (method: "GET" | "POST", url: string, payload?: object) =>
  env.app.inject({ method, url, ...(payload ? { payload } : {}), headers: { "user-agent": "test-browser" } });

/** A short fictional IEC meter file: two days of 15-minute readings. */
function meterCsv(): string {
  const lines = [
    "שם לקוח,כתובת,מספר חוזה",
    "",
    "לקוח בדוי,כתובת בדויה,0",
    "",
    'קוד ומספר מונה,סוג מונה,תאריך,שעת התחלה,צריכה (קוט"ש),הזרמה',
  ];
  for (const day of ["01/03/2026", "02/03/2026"])
    for (let h = 0; h < 24; h++)
      for (let q = 0; q < 4; q++)
        lines.push(`01-1,צריכה,${day},${String(h).padStart(2, "0")}:${String(q * 15).padStart(2, "0")},0.5,`);
  return lines.join("\n");
}

/** A customer with everything personal the system can hold: contact, site, notes, meter data, proposals. */
async function fullCustomer(name: string, signOne: boolean) {
  const c = (
    await owner("POST", "/v1/customers", {
      ...customer(name),
      phone: "050-0000000",
      email: "fictional@example.com",
      address: "רחוב בדוי 1",
      notes: "הערה פרטית",
    })
  ).json();
  await owner("POST", `/v1/customers/${c.id}/contacts`, { name: "איש קשר בדוי", phone: "050-1111111" });
  const site = (
    await owner("POST", `/v1/customers/${c.id}/sites`, {
      name: "בית",
      address: "רחוב בדוי 1",
      lat: 32.1,
      lon: 34.8,
    })
  ).json();
  const projectId = (
    await owner("POST", "/v1/projects", { customerId: c.id, siteId: site.id, title: `גג ${name}` })
  ).json().id;
  await owner("POST", `/v1/projects/${projectId}/load-profiles`, { name: "מונה", csv: meterCsv() });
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
  const proposal = (await sales("POST", `/v1/projects/${projectId}/proposals`, { designId })).json();
  await sales("POST", `/v1/proposals/${proposal.id}/submit`);
  const token = (await sales("POST", `/v1/proposals/${proposal.id}/links`)).json().token as string;
  await visitor("GET", `/v1/portal/${token}`);
  if (signOne) await visitor("POST", `/v1/portal/${token}/sign`, { name: "חותם בדוי", consent: true });
  // a second, unsigned proposal
  const other = (await sales("POST", `/v1/projects/${projectId}/proposals`, { designId })).json();
  return {
    id: c.id as string,
    projectId: projectId as string,
    token,
    signedId: proposal.id as string,
    otherId: other.id as string,
  };
}

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
  sales = await env.as("sales-a", env.tenantA);
});
afterAll(async () => env.close());

describe("privacy", () => {
  it("exports everything held about a customer, to those who manage privacy", async () => {
    const c = await fullCustomer("לקוח לייצוא", false);
    expect((await sales("GET", `/v1/customers/${c.id}/personal-data`)).statusCode).toBe(403);
    const r = await owner("GET", `/v1/customers/${c.id}/personal-data`);
    expect(r.statusCode).toBe(200);
    expect(String(r.headers["content-disposition"])).toContain("personal-data-");
    const data = r.json();
    expect(data.customer).toMatchObject({ name: "לקוח לייצוא", phone: "050-0000000", notes: "הערה פרטית" });
    expect(data.contacts[0].name).toBe("איש קשר בדוי");
    expect(data.sites[0]).toMatchObject({ lat: 32.1, lon: 34.8 });
    expect(data.meterData[0].hourlyKwh.length).toBe(48);
    expect(data.proposals).toHaveLength(2);
    expect(data.proposals[0].versions[0].document).toContain("לקוח לייצוא");
    expect(data.proposalEvents.some((e: { ip: string | null }) => e.ip !== undefined)).toBe(true);
    // another company cannot reach it
    const other = await env.as("owner-b", env.tenantB);
    expect((await other("GET", `/v1/customers/${c.id}/personal-data`)).statusCode).toBe(404);
  });

  it("erases a customer on request, keeping only the signed proposal as a record", async () => {
    const c = await fullCustomer("לקוח למחיקה", true);
    expect((await owner("POST", `/v1/customers/${c.id}/erase`, {})).statusCode).toBe(400); // must confirm
    const r = await owner("POST", `/v1/customers/${c.id}/erase`, { confirm: true });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({
      loadProfiles: 1,
      contacts: 1,
      links: 1,
      proposalsRemoved: 1,
      signedKept: 1,
    });

    const [row] = await env.admin.queryRaw<Record<string, unknown>>(
      "select name, phone, email, address, notes, erased_at, deleted_at from customers where id = $1",
      [c.id],
    );
    expect(row).toMatchObject({ name: "-", phone: null, email: null, address: null, notes: null });
    expect(row!.erased_at).not.toBeNull();
    const count = async (q: string) => (await env.admin.queryRaw<{ n: number }>(q, [c.projectId]))[0]!.n;
    expect(await count("select count(*)::int as n from load_profiles where project_id = $1")).toBe(0);
    expect(
      await count(
        "select count(*)::int as n from sites s join projects p on p.site_id = s.id where p.id = $1 and s.lat is not null",
      ),
    ).toBe(0);
    expect(await count("select count(*)::int as n from proposals where project_id = $1")).toBe(1);
    // the signed version and its evidence stay; the portal link is gone
    const [kept] = await env.admin.queryRaw<{ status: string }>(
      "select v.status from proposal_versions v join proposals p on p.id = v.proposal_id where p.project_id = $1",
      [c.projectId],
    );
    expect(kept!.status).toBe("signed");
    expect((await visitor("GET", `/v1/portal/${c.token}`)).statusCode).toBe(404);
    // the customer is gone from the lists, the audit has the counts and no personal values
    const list = (await owner("GET", "/v1/customers?q=" + encodeURIComponent("לקוח למחיקה"))).json();
    expect(list.items).toHaveLength(0);
    const [entry] = await env.admin.queryRaw<{ changes: Record<string, unknown> }>(
      "select changes from audit_log where action = 'erase' and entity_id = $1",
      [c.id],
    );
    expect(entry!.changes).toMatchObject({ signedKept: 1 });
    expect(JSON.stringify(entry!.changes)).not.toContain("050-0000000");
    expect((await owner("POST", `/v1/customers/${c.id}/erase`, { confirm: true })).statusCode).toBe(409);
  });

  it("removes meter data older than the company's limit, on request and in the daily sweep", async () => {
    const c = await fullCustomer("לקוח לשמירה", false);
    expect((await owner("POST", "/v1/privacy/retention")).json()).toEqual({ months: null, removed: 0 });
    const settings = (await owner("GET", "/v1/settings/company")).json();
    await owner("PUT", "/v1/settings/company", { ...settings, privacy: { loadProfileMonths: 6 } });
    await env.admin.queryRaw(
      "update load_profiles set created_at = now() - interval '7 months' where project_id = $1",
      [c.projectId],
    );
    expect((await owner("POST", "/v1/privacy/retention")).json()).toEqual({ months: 6, removed: 1 });

    await owner("POST", `/v1/projects/${c.projectId}/load-profiles`, { name: "מונה ישן", csv: meterCsv() });
    await env.admin.queryRaw(
      "update load_profiles set created_at = now() - interval '8 months' where project_id = $1",
      [c.projectId],
    );
    const swept = await sweepAllTenants(env.database);
    expect(swept).toEqual({ tenants: 1, removed: 1 });
  });

  it("exports everything the company holds, to the owner only", async () => {
    const engineer = await env.as("engineer-a", env.tenantA);
    expect((await engineer("GET", "/v1/company/export")).statusCode).toBe(403);
    // the picture library goes along as files, and its table without the bytes
    const image = (
      await owner("POST", "/v1/images", { name: "התקנה: גג/מערבי", base64: b64(PNG_8x8) })
    ).json();
    const r = await owner("GET", "/v1/company/export");
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toBe("application/zip");
    const files = unzipSync(new Uint8Array(r.rawPayload));
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining([
        "customers.json",
        "proposal_versions.json",
        "company.json",
        "team.json",
        "company_images.json",
        `images/${image.id}-התקנה_ גג_מערבי`,
      ]),
    );
    expect(Buffer.from(files[`images/${image.id}-התקנה_ גג_מערבי`]!).equals(PNG_8x8)).toBe(true);
    const library = JSON.parse(strFromU8(files["company_images.json"]!)) as Record<string, unknown>[];
    expect(library.map((x) => x.name)).toEqual(["התקנה: גג/מערבי"]);
    expect(library[0]).not.toHaveProperty("data");
    const customers = JSON.parse(strFromU8(files["customers.json"]!)) as { tenant_id: string }[];
    expect(customers.length).toBeGreaterThan(0);
    expect(customers.every((x) => x.tenant_id === env.tenantA)).toBe(true);
  });
});
