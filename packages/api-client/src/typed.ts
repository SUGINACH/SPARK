import createClient, { type Middleware } from "openapi-fetch";
import type { paths } from "./generated/paths";

export type { paths as ApiPaths } from "./generated/paths";

/**
 * A client generated from the API's OpenAPI document (B-09): every path, method, path parameter, query and
 * request body is typed from the routes' own schemas, so a call that the API would reject does not compile.
 * For integrations and scripts. The apps use the hand-written client (`./index.ts`); a test checks that every
 * path it calls exists in the same document.
 */
export function createTypedClient(options: {
  baseUrl: string;
  /** The bearer token, or a function that returns it (it may refresh). */
  token: string | (() => string | Promise<string>);
  /** The company (X-Tenant-Id); leave out for the calls made before choosing one. */
  tenantId?: string;
  fetch?: typeof fetch;
}) {
  const client = createClient<paths>({
    baseUrl: options.baseUrl,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  const auth: Middleware = {
    async onRequest({ request }) {
      const token = typeof options.token === "string" ? options.token : await options.token();
      request.headers.set("Authorization", `Bearer ${token}`);
      if (options.tenantId) request.headers.set("X-Tenant-Id", options.tenantId);
      return request;
    },
  };
  client.use(auth);
  return client;
}

export type TypedClient = ReturnType<typeof createTypedClient>;
