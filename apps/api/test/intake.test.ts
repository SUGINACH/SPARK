import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;
let customerId: string;
let projectId: string;

const pad = (n: number) => String(n).padStart(2, "0");
const b64 = (s: string | Uint8Array) => Buffer.from(s).toString("base64");

/** A fictional IEC export: hourly readings for a number of days. */
function meterCsv(fromIso: string, days: number): string {
  const rows = ['קוד ומספר מונה,סוג מונה,תאריך,שעת התחלה,צריכה (קוט"ש),הזרמה'];
  const start = new Date(`${fromIso}T12:00:00Z`);
  for (let d = 0; d < days; d++) {
    const date = new Date(start.getTime() + d * 86_400_000);
    const label = `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`;
    for (let h = 0; h < 24; h++)
      rows.push(`01-1,צריכה,${label},${pad(h)}:00,${h >= 8 && h < 18 ? "6.000" : "2.000"},`);
  }
  return rows.join("\n");
}

const PDF = "%PDF-1.4\n% a fictional bill\n%%EOF\n";

/** The customer's side: no sign-in header at all. */
async function anon(method: string, url: string, body?: unknown) {
  return env.app.inject({
    method: method as "GET",
    url,
    ...(body !== undefined ? { payload: body as object } : {}),
  });
}

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
  customerId = (await owner("POST", "/v1/customers", customer("ישיבה בדויה"))).json().id;
  projectId = (await owner("POST", "/v1/projects", { customerId, title: "גג הישיבה" })).json().id;
});
afterAll(async () => env.close());

describe("project files (B-06)", () => {
  it("keeps a bill, downloads it as an attachment, and refuses what is not a document or a photo", async () => {
    const up = await owner("POST", `/v1/projects/${projectId}/files`, {
      name: "חשבון מאי.pdf",
      base64: b64(PDF),
    });
    expect(up.statusCode).toBe(201);
    expect(up.json()).toMatchObject({
      contentType: "application/pdf",
      origin: "staff",
      sizeBytes: PDF.length,
    });
    const dl = await owner("GET", `/v1/files/${up.json().id}/content`);
    expect(dl.statusCode).toBe(200);
    expect(dl.headers["content-disposition"]).toMatch(/^attachment;/);
    expect(dl.body).toBe(PDF);
    // a program renamed to .pdf is refused by its content
    const exe = await owner("POST", `/v1/projects/${projectId}/files`, {
      name: "bill.pdf",
      base64: b64("MZ\x90\x00binary"),
    });
    expect(exe.statusCode).toBe(415);
    expect(exe.json().error.code).toBe("UNSUPPORTED_FILE_TYPE");

    const other = await env.as("owner-b", env.tenantB);
    expect((await other("GET", `/v1/files/${up.json().id}/content`)).statusCode).toBe(404);
    expect((await other("GET", `/v1/projects/${projectId}/files`)).statusCode).toBe(404);
  });
});

describe("thumbnails (B-06)", () => {
  // a real 8×8 PNG, and the start of a JPEG (the server reads a preview's type from its first bytes)
  const PNG_8x8 = Buffer.from(
    "89504e470d0a1a0a0000000d49484452000000080000000808020000004b6d29dc0000001149" +
      "444154789c633861a38115310c2d0900767b4b011b3bf9a70000000049454e44ae426082",
    "hex",
  );
  const JPEG_HEAD = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);

  it("keeps a photo's preview and serves it to the company only", async () => {
    const up = await owner("POST", `/v1/projects/${projectId}/files`, {
      name: "גג.png",
      base64: b64(PNG_8x8),
      thumbnail: b64(JPEG_HEAD),
    });
    expect(up.statusCode).toBe(201);
    expect(up.json().hasThumbnail).toBe(true);
    const list = (await owner("GET", `/v1/projects/${projectId}/files`)).json().items;
    expect(list.find((f: { id: string }) => f.id === up.json().id).hasThumbnail).toBe(true);
    const th = await owner("GET", `/v1/files/${up.json().id}/thumbnail`);
    expect(th.statusCode).toBe(200);
    expect(th.headers["content-type"]).toBe("image/jpeg");
    expect(th.headers["x-content-type-options"]).toBe("nosniff");
    expect(th.rawPayload.equals(JPEG_HEAD)).toBe(true);
    const other = await env.as("owner-b", env.tenantB);
    expect((await other("GET", `/v1/files/${up.json().id}/thumbnail`)).statusCode).toBe(404);
  });

  it("drops a preview that is not an image, or that comes with a document", async () => {
    const fake = await owner("POST", `/v1/projects/${projectId}/files`, {
      name: "גג2.png",
      base64: b64(PNG_8x8),
      thumbnail: b64("<svg onload=alert(1)>"),
    });
    expect(fake.json().hasThumbnail).toBe(false);
    expect((await owner("GET", `/v1/files/${fake.json().id}/thumbnail`)).statusCode).toBe(404);
    const pdf = await owner("POST", `/v1/projects/${projectId}/files`, {
      name: "מסמך.pdf",
      base64: b64(PDF),
      thumbnail: b64(JPEG_HEAD),
    });
    expect(pdf.json().hasThumbnail).toBe(false);
    const big = await owner("POST", `/v1/projects/${projectId}/files`, {
      name: "גג3.png",
      base64: b64(PNG_8x8),
      thumbnail: b64(Buffer.concat([JPEG_HEAD, Buffer.alloc(70_000)])),
    });
    expect(big.statusCode).toBe(400); // longer than the schema allows
  });
});

describe("the customer's data form (Q-09)", () => {
  let token: string;
  let linkId: string;

  it("opens a link, keeps a draft, and takes files until the form is sent", async () => {
    const created = await owner("POST", `/v1/projects/${projectId}/intake-links`, {});
    expect(created.statusCode).toBe(201);
    token = created.json().token;
    linkId = created.json().id;
    expect(created.json()).toMatchObject({ status: "open", path: `/d/${token}`, emailed: false });

    const page = await anon("GET", `/v1/intake/${token}`);
    expect(page.statusCode).toBe(200);
    expect(page.json()).toMatchObject({ status: "open", customerName: "ישיבה בדויה", draft: {}, files: [] });

    expect(
      (await anon("PUT", `/v1/intake/${token}/draft`, { draft: { step: 2, notes: "טיוטה" } })).statusCode,
    ).toBe(200);
    expect((await anon("GET", `/v1/intake/${token}`)).json().draft).toEqual({ step: 2, notes: "טיוטה" });

    const csv = await anon("POST", `/v1/intake/${token}/files`, {
      name: "מונה.csv",
      base64: b64(meterCsv("2026-01-01", 30)),
    });
    expect(csv.statusCode).toBe(201);
    const photo = await anon("POST", `/v1/intake/${token}/files`, { name: "חשבון.pdf", base64: b64(PDF) });
    expect(photo.statusCode).toBe(201);
    expect((await anon("DELETE", `/v1/intake/${token}/files/${photo.json().id}`)).statusCode).toBe(204);
    expect((await anon("GET", `/v1/intake/${token}`)).json().files).toHaveLength(1);

    // the team reads the customer's meter export into a meter file of the project
    const imported = await owner("POST", `/v1/files/${csv.json().id}/import-meter`, {});
    expect(imported.statusCode).toBe(201);
    expect(imported.json()).toMatchObject({ name: "מונה", from: "2026-01-01", to: "2026-01-30" });
  });

  it("checks what is sent: consent, and a property type with bills", async () => {
    const devices = [
      {
        name: "מזגן",
        category: "hvac",
        watts: 2500,
        quantity: 4,
        dutyFactor: 0.6,
        schedule: { days: [0, 1, 2, 3, 4], fromHour: 9, toHour: 17, offOnHolyDays: true },
      },
    ];
    const bills = [{ months: [1, 2], kwh: 3200 }];
    expect((await anon("POST", `/v1/intake/${token}/submit`, { devices })).statusCode).toBe(400);
    const noType = await anon("POST", `/v1/intake/${token}/submit`, { consent: true, bills });
    expect(noType.statusCode).toBe(400);
    expect(noType.json().error.code).toBe("PROPERTY_TYPE_REQUIRED");

    const sent = await anon("POST", `/v1/intake/${token}/submit`, {
      consent: true,
      contact: { name: "גבאי בדוי", phone: "050-0000000" },
      propertyType: "yeshiva_dormitory",
      tariff: "tou",
      meter: "smart",
      bills,
      devices,
      notes: "פנימייה פעילה גם בבין הזמנים",
    });
    expect(sent.statusCode).toBe(200);
    expect(sent.json()).toMatchObject({ status: "submitted", reference: linkId.slice(0, 8).toUpperCase() });

    // the team sees what was sent, and two estimates from the customer
    const links = (await owner("GET", `/v1/projects/${projectId}/intake-links`)).json().items;
    expect(links[0]).toMatchObject({ status: "submitted", files: 1 });
    expect(links[0].submission).toMatchObject({ tariff: "tou", contact: { name: "גבאי בדוי" } });
    expect(links[0].submission.consent).toBeUndefined();
    const estimates = (await owner("GET", `/v1/projects/${projectId}/load-estimates`)).json().items;
    expect(estimates.map((e: { kind: string; origin: string }) => `${e.kind}:${e.origin}`).sort()).toEqual([
      "bills:portal",
      "inventory:portal",
    ]);

    // the form is closed: nothing typed is shown again, nothing can be changed
    const after = (await anon("GET", `/v1/intake/${token}`)).json();
    expect(after).toMatchObject({ status: "submitted", draft: {}, files: [] });
    const again = await anon("PUT", `/v1/intake/${token}/draft`, { draft: {} });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe("ALREADY_SUBMITTED");
  });

  it("stops a cancelled link at once, says when a link has expired, and erases forms with the customer", async () => {
    const second = (await owner("POST", `/v1/projects/${projectId}/intake-links`, {})).json();
    await env.admin.queryRaw("update intake_links set expires_at = now() - interval '1 day' where id = $1", [
      second.id,
    ]);
    expect((await anon("GET", `/v1/intake/${second.token}`)).json().status).toBe("expired");
    expect(
      (await anon("POST", `/v1/intake/${second.token}/files`, { name: "a.pdf", base64: b64(PDF) }))
        .statusCode,
    ).toBe(409);

    const third = (await owner("POST", `/v1/projects/${projectId}/intake-links`, {})).json();
    expect((await owner("POST", `/v1/intake-links/${third.id}/revoke`)).statusCode).toBe(200);
    expect((await anon("GET", `/v1/intake/${third.token}`)).statusCode).toBe(404);
    expect((await anon("GET", `/v1/intake/${"x".repeat(43)}`)).statusCode).toBe(404);

    const personal = JSON.parse((await owner("GET", `/v1/customers/${customerId}/personal-data`)).body);
    expect(personal.dataForms).toHaveLength(3);
    expect(personal.files.length).toBeGreaterThanOrEqual(2);
    const erased = await owner("POST", `/v1/customers/${customerId}/erase`, { confirm: true });
    expect(erased.statusCode).toBe(200);
    expect(erased.json().files).toBeGreaterThanOrEqual(2);
    expect((await anon("GET", `/v1/intake/${token}`)).statusCode).toBe(404);
  });
});
