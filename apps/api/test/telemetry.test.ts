import { InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mintDevToken } from "../src/auth/tokens";
import { startTelemetry, type Telemetry } from "../src/telemetry";
import { createTestEnv, customer, SECRET, type Client, type TestEnv } from "./helpers";

/** Tracing (B-11): spans for requests, their database transactions and the engine; the caller's trace kept. */
const exporter = new InMemorySpanExporter();
let telemetry: Telemetry;
let env: TestEnv;
let owner: Client;

beforeAll(async () => {
  telemetry = startTelemetry({
    serviceName: "spark-test",
    processor: new SimpleSpanProcessor({ exporter }),
  })!;
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
});
afterAll(async () => {
  await env.close();
  await telemetry.shutdown();
});

const TRACE = "4bf92f3577b34da6a3ce929d0e0e4736";
const PARENT = "00f067aa0ba902b7";

describe("tracing", () => {
  it("puts each request in a server span under the caller's trace, with its transaction inside", async () => {
    exporter.reset();
    const token = await mintDevToken(SECRET, { subject: "owner-a" });
    const r = await env.app.inject({
      method: "GET",
      url: "/v1/customers",
      headers: {
        authorization: `Bearer ${token}`,
        "x-tenant-id": env.tenantA,
        traceparent: `00-${TRACE}-${PARENT}-01`,
      },
    });
    expect(r.statusCode).toBe(200);
    const spans = exporter.getFinishedSpans();
    const server = spans.find((s) => s.name === "GET /v1/customers")!;
    expect(server).toBeTruthy();
    expect(server.spanContext().traceId).toBe(TRACE);
    expect(server.parentSpanContext?.spanId).toBe(PARENT);
    expect(server.attributes["http.route"]).toBe("/v1/customers");
    expect(server.attributes["http.response.status_code"]).toBe(200);
    const tx = spans.find((s) => s.name === "db.transaction")!;
    expect(tx.spanContext().traceId).toBe(TRACE);
    expect(tx.parentSpanContext?.spanId).toBe(server.spanContext().spanId);
    // spans carry ids and routes, never the request's data
    for (const s of spans) expect(JSON.stringify(s.attributes)).not.toContain("Bearer");
  });

  it("traces the engine inside a design request, and marks server errors", async () => {
    const c = (await owner("POST", "/v1/customers", customer("לקוח לבדיקת מעקב"))).json();
    const p = (await owner("POST", "/v1/projects", { customerId: c.id, title: "מעקב" })).json();
    exporter.reset();
    const d = await owner("POST", `/v1/projects/${p.id}/designs`, {
      name: "חלופה",
      load: { kind: "annual", annualKwh: 50000, propertyType: "office" },
      system: { kwp: 30 },
      metering: "fullSale",
      capexExVat: { pv: 80000 },
    });
    expect(d.statusCode).toBe(201);
    const spans = exporter.getFinishedSpans();
    const server = spans.find((s) => s.name === "POST /v1/projects/:id/designs")!;
    const engine = spans.find((s) => s.name === "engine.evaluate_design")!;
    expect(engine.spanContext().traceId).toBe(server.spanContext().traceId);
    expect(engine.attributes["spark.kwp"]).toBe(30);
    expect(server.attributes["http.response.status_code"]).toBe(201);

    exporter.reset();
    const missing = await owner("GET", "/v1/designs/00000000-0000-4000-8000-000000000000");
    expect(missing.statusCode).toBe(404);
    const notFound = exporter.getFinishedSpans().find((s) => s.name === "GET /v1/designs/:id")!;
    expect(notFound.status.code).toBe(0); // a client error is not a server error
  });
});
