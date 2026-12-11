import { describe, expect, expectTypeOf, it } from "vitest";
import type { CustomerDetail } from "../src/index";
import { createTypedClient } from "../src/typed";

/** Records each request openapi-fetch makes (it passes a Request object). */
function recorder(status = 200, body: unknown = {}) {
  const seen: Request[] = [];
  const fn = (async (input: Request) => {
    seen.push(input);
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { fn, seen };
}

describe("generated client (B-09)", () => {
  it("fills path parameters and query, and sends the token and the company", async () => {
    const r = recorder(200, { items: [] });
    const api = createTypedClient({
      baseUrl: "https://api.example.test",
      token: () => "t",
      tenantId: "c",
      fetch: r.fn,
    });
    const res = await api.GET("/v1/customers", { params: { query: { q: "דוגמה" } } });
    expect(res.response.status).toBe(200);
    const req = r.seen[0]!;
    expect(req.method).toBe("GET");
    expect(new URL(req.url).pathname).toBe("/v1/customers");
    expect(new URL(req.url).searchParams.get("q")).toBe("דוגמה");
    expect(req.headers.get("authorization")).toBe("Bearer t");
    expect(req.headers.get("x-tenant-id")).toBe("c");

    await api.GET("/v1/projects/{id}/designs", { params: { path: { id: "p-1" } } });
    expect(new URL(r.seen[1]!.url).pathname).toBe("/v1/projects/p-1/designs");
  });

  it("sends a typed body, and leaves the company out before one is chosen", async () => {
    const r = recorder(201, {});
    const api = createTypedClient({ baseUrl: "https://api.example.test", token: "t", fetch: r.fn });
    await api.POST("/v1/invitations/accept", { body: { token: "x".repeat(43) } });
    const req = r.seen[0]!;
    expect(req.method).toBe("POST");
    expect(await req.json()).toEqual({ token: "x".repeat(43) });
    expect(req.headers.get("x-tenant-id")).toBeNull();
  });

  it("types the answers too, the same as the hand-written client (E-01)", async () => {
    const body = { id: "c-1", name: "לקוח בדוי", contacts: [], sites: [] };
    const api = createTypedClient({
      baseUrl: "https://api.example.test",
      token: "t",
      fetch: recorder(200, body).fn,
    });
    const { data } = await api.GET("/v1/customers/{id}", { params: { path: { id: "c-1" } } });
    type Answer = NonNullable<typeof data>;
    expectTypeOf<Answer["name"]>().toEqualTypeOf<CustomerDetail["name"]>();
    expectTypeOf<Answer["sites"][number]["id"]>().toEqualTypeOf<string>();
    expect(data!.name).toBe("לקוח בדוי");
  });

  it("does not compile a call the API would reject", () => {
    const api = createTypedClient({ baseUrl: "https://api.example.test", token: "t" });
    // these lines are checked by the type checker, not run
    const never = () => {
      // @ts-expect-error: a path the API does not have
      void api.GET("/v1/no-such-path");
      // @ts-expect-error: the path parameter is required
      void api.GET("/v1/projects/{id}/designs", {});
      // @ts-expect-error: a stage the API does not know
      void api.POST("/v1/projects/{id}/stage", { params: { path: { id: "p" } }, body: { stage: "nope" } });
    };
    expect(typeof never).toBe("function");
  });
});
