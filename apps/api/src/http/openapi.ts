import { ENGINE_VERSION } from "@spark/engine";
import type { RouteRegistry } from "./route";

/** OpenAPI 3.1 document from the registered routes and their Zod schemas (B-09). */
export function buildOpenApi(registry: RouteRegistry): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const op of registry.operations) {
    // the company header is a credential (scheme "tenant"), not a parameter of each call
    const parameters: unknown[] = [];
    for (const [where, schema] of [
      ["path", op.params],
      ["query", op.query],
    ] as const) {
      const props = (schema as { properties?: Record<string, unknown>; required?: string[] } | undefined)
        ?.properties;
      const required = (schema as { required?: string[] } | undefined)?.required ?? [];
      for (const [name, s] of Object.entries(props ?? {})) {
        parameters.push({
          name,
          in: where,
          required: where === "path" || required.includes(name),
          schema: s,
        });
      }
    }
    paths[op.path] ??= {};
    paths[op.path]![op.method] = {
      summary: op.summary,
      tags: [op.tag],
      // public routes (the customer portal) are authorised by a link token in the path; before choosing a
      // company, a signed-in person sends the bearer token alone
      security: op.public ? [] : op.identityOnly ? [{ bearer: [] }] : [{ bearer: [], tenant: [] }],
      ...(op.permission ? { "x-permission": op.permission } : {}),
      parameters,
      ...(op.body
        ? { requestBody: { required: true, content: { "application/json": { schema: op.body } } } }
        : {}),
      responses: {
        [String(op.successStatus)]: {
          description: "Success",
          ...(op.response ? { content: { "application/json": { schema: op.response } } } : {}),
        },
        "400": { description: "Invalid request" },
        "401": { description: "Not authenticated" },
        "403": { description: "Not a member of the company, or missing permission" },
        "404": { description: "Not found (or belongs to another company)" },
        "422": { description: "The calculation cannot run with these inputs (explained error)" },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "SPARK API",
      version: "0.1.0",
      description: `Engine ${ENGINE_VERSION}. Errors: { error: { code, message, details } }.`,
    },
    components: {
      securitySchemes: {
        bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
        tenant: { type: "apiKey", in: "header", name: "X-Tenant-Id", description: "Company id (uuid)" },
      },
    },
    paths,
  };
}
