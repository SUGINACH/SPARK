import { DEFAULT_COMPANY_SETTINGS } from "@spark/domain";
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
let token: string;

const visitor = (method: "GET" | "POST", url: string, payload?: object) =>
  env.app.inject({ method, url, ...(payload ? { payload } : {}), headers: { "user-agent": "test-browser" } });

/** The last code sent, read from the email (the server keeps only its hash). */
async function lastCode(): Promise<string> {
  await deliverOutbox(env.database, mailer);
  const m = transport.sent[transport.sent.length - 1]!;
  return /\b(\d{6})\b/.exec(m.text)![1]!;
}

beforeAll(async () => {
  env = await createTestEnv({ mailer });
  owner = await env.as("owner-a", env.tenantA);
  const sales = await env.as("sales-a", env.tenantA);
  // the company asks for a code before signing
  await owner("PUT", "/v1/settings/company", {
    ...DEFAULT_COMPANY_SETTINGS,
    proposals: { ...DEFAULT_COMPANY_SETTINGS.proposals, signatureOtp: "email" },
  });
  const c = (
    await owner("POST", "/v1/customers", { ...customer("לקוח לחתימה"), email: "signer@example.test" })
  ).json();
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
  token = (await sales("POST", `/v1/proposals/${p.id}/links`)).json().token;
});
afterAll(async () => env.close());

describe("signing with a one-time code (Q-08)", () => {
  it("tells the page a code is needed, and where it goes", async () => {
    const page = (await visitor("GET", `/v1/portal/${token}`)).json();
    expect(page).toMatchObject({ signatureOtp: "email", otpTo: "s***@example.test" });
  });

  it("refuses to sign without the right code, and signs with it, keeping the evidence", async () => {
    const sign = (otp?: string) =>
      visitor("POST", `/v1/portal/${token}/sign`, {
        name: "לקוח לחתימה",
        consent: true,
        ...(otp ? { otp } : {}),
      });
    expect((await sign()).json().error.code).toBe("OTP_REQUIRED");

    const sent = await visitor("POST", `/v1/portal/${token}/otp`, {});
    expect(sent.statusCode).toBe(200);
    expect(sent.json().sentTo).toBe("s***@example.test");
    const code = await lastCode();
    expect(transport.sent[transport.sent.length - 1]!.to).toBe("signer@example.test");

    const wrong = await sign(code === "000000" ? "111111" : "000000");
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error).toMatchObject({ code: "OTP_INVALID", details: { attemptsLeft: 4 } });

    const ok = await sign(code);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().status).toBe("signed");
    const [event] = await env.admin.queryRaw<{ details: { otp: { channel: string; to: string } } }>(
      "select details from proposal_events where kind = 'signed'",
    );
    expect(event!.details.otp).toMatchObject({ channel: "email", to: "s***@example.test" });
    const [stored] = await env.admin.queryRaw<{ code_sha256: string }>(
      "select code_sha256 from signature_otps",
    );
    expect(stored!.code_sha256).not.toContain(code);
  });

  it("limits how many codes are sent", async () => {
    const [row] = await env.admin.queryRaw<{ n: number }>("select count(*)::int as n from signature_otps");
    expect(row!.n).toBe(1);
    // the proposal is signed now: no more codes for it
    expect((await visitor("POST", `/v1/portal/${token}/otp`, {})).statusCode).toBe(409);
  });
});
