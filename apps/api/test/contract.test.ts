import { readFileSync } from "node:fs";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { responseContract } from "./contract";

/** The API's document as committed (packages/api-client/openapi.json). */
const doc = JSON.parse(
  readFileSync(new URL("../../../packages/api-client/openapi.json", import.meta.url), "utf8"),
) as Record<string, unknown>;

/** The response contract itself (E-01), on stand-in routes with the API's paths. */
describe("response contract", () => {
  const statement = {
    company: "חברה בדויה",
    contact: { name: null, phone: "03-0000000", email: null, address: null },
    updated: "2026-12-01",
  };

  const app = () => {
    const a = Fastify();
    a.addHook("onSend", responseContract(doc));
    return a;
  };

  it("turns an answer that breaks the client's type into a 500 that names the field", async () => {
    const a = app();
    a.get("/v1/me", async () => ({ userId: "u", tenantId: "t", roles: ["owner"], permissions: [] }));
    const r = await a.inject({ method: "GET", url: "/v1/me" });
    expect(r.statusCode).toBe(500);
    expect(r.json().error).toMatchObject({ code: "RESPONSE_CONTRACT" });
    expect(r.json().error.message).toBe("get /v1/me: body: must have required property 'subject' (subject)");
  });

  it("lets the team's answers carry fields the client does not list", async () => {
    const a = app();
    a.get("/v1/accessibility", async () => ({ ...statement, extra: 1 }));
    expect((await a.inject({ method: "GET", url: "/v1/accessibility" })).statusCode).toBe(200);
  });

  it("holds answers to people outside the company to exactly the listed fields", async () => {
    const a = app();
    a.get("/v1/public/accessibility/:token", async () => ({
      ...statement,
      contact: { ...statement.contact, tenantId: "t" },
    }));
    const r = await a.inject({ method: "GET", url: "/v1/public/accessibility/abc" });
    expect(r.statusCode).toBe(500);
    expect(r.json().error.message).toContain("body/contact: must NOT have additional properties (tenantId)");
    const ok = app();
    ok.get("/v1/public/accessibility/:token", async () => statement);
    expect((await ok.inject({ method: "GET", url: "/v1/public/accessibility/abc" })).statusCode).toBe(200);
  });

  it("leaves alone what the client does not type: errors, files, and calls it does not make", async () => {
    const a = app();
    a.get("/v1/me", async (_req, reply) => reply.code(404).send({ error: { code: "NOT_FOUND" } }));
    a.get("/v1/not-in-the-client", async () => ({ anything: true }));
    expect((await a.inject({ method: "GET", url: "/v1/me" })).statusCode).toBe(404);
    expect((await a.inject({ method: "GET", url: "/v1/not-in-the-client" })).statusCode).toBe(200);
  });
});
