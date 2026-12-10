import { describe, expect, it } from "vitest";
import { ApiError, createApiClient } from "../src/index";

function fakeFetch(status: number, body: unknown, headers: Record<string, string> = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "x-request-id": "req-1", ...headers },
    });
  }) as unknown as typeof fetch;
  return { fn, calls };
}

describe("api client", () => {
  it("sends the token and company on every call", async () => {
    const f = fakeFetch(200, { items: [], limit: 50, offset: 0 });
    const api = createApiClient({
      baseUrl: "/api",
      session: () => ({ token: "t", tenantId: "c" }),
      fetch: f.fn,
    });
    await api.customers.list({ q: "דוגמה" });
    expect(f.calls[0]!.url).toBe("/api/v1/customers?q=%D7%93%D7%95%D7%92%D7%9E%D7%94");
    const h = f.calls[0]!.init.headers as Record<string, string>;
    expect(h.authorization).toBe("Bearer t");
    expect(h["x-tenant-id"]).toBe("c");
  });

  it("turns server errors into ApiError with the code and request id", async () => {
    const f = fakeFetch(409, {
      error: { code: "INVALID_STAGE_TRANSITION", message: "no", details: { allowed: ["design"] } },
    });
    const api = createApiClient({ baseUrl: "", session: () => null, fetch: f.fn });
    const err = await api.projects.moveStage("p", "won").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 409,
      code: "INVALID_STAGE_TRANSITION",
      requestId: "req-1",
      details: { allowed: ["design"] },
    });
  });

  it("reports network failures", async () => {
    const api = createApiClient({
      baseUrl: "",
      session: () => null,
      fetch: (async () => {
        throw new TypeError("Failed to fetch");
      }) as unknown as typeof fetch,
    });
    await expect(api.me()).rejects.toMatchObject({ code: "NETWORK", status: 0 });
  });

  it("handles 204 responses", async () => {
    const f = fakeFetch(204, undefined);
    const api = createApiClient({ baseUrl: "", session: () => null, fetch: f.fn });
    await expect(api.customers.remove("x")).resolves.toBeUndefined();
  });
});
