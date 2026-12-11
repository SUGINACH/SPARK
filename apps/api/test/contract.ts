import { Ajv2020, type ErrorObject, type ValidateFunction } from "ajv/dist/2020.js";
import type { onSendAsyncHookHandler } from "fastify";

type Schema = Record<string, unknown>;
interface OpenApiDoc {
  paths: Record<
    string,
    Record<
      string,
      { security?: unknown[]; responses: Record<string, { content?: Record<string, { schema: Schema }> }> }
    >
  >;
  components?: { schemas?: Record<string, Schema> };
}

/** The same schema with no field allowed beyond those listed (where no index signature allows more). */
function exact(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(exact);
  if (!schema || typeof schema !== "object") return schema;
  const out: Schema = {};
  for (const [k, v] of Object.entries(schema)) out[k] = k === "const" || k === "enum" ? v : exact(v);
  if (out.type === "object" && !("additionalProperties" in out)) out.additionalProperties = false;
  return out;
}

/** "body/items/0: must NOT have additional properties (tenantId)": the field, not only the rule. */
const describe = (errors: ErrorObject[] | null | undefined) =>
  (errors ?? [])
    .map((e) => {
      const p = e.params as {
        additionalProperty?: string;
        missingProperty?: string;
        allowedValues?: unknown[];
      };
      const what =
        p.additionalProperty ?? p.missingProperty ?? (p.allowedValues ? JSON.stringify(p.allowedValues) : "");
      return `body${e.instancePath}: ${e.message}${what ? ` (${what})` : ""}`;
    })
    .filter((m, i, all) => all.indexOf(m) === i)
    .join("; ");

/**
 * The response contract in the tests (E-01): every JSON success answer of the API is checked against the
 * schema the API's own document gives it: the type the client declares for the call
 * (scripts/response-schemas.ts), or the route's own Zod schema. The client may ignore fields, so extra fields
 * pass, except in the answers to people outside the company (operations without credentials), which must
 * hold exactly the listed fields. An answer that does not match becomes a 500 with code RESPONSE_CONTRACT
 * and the reason, so the test that made the call fails there.
 */
export function responseContract(doc: Record<string, unknown>): onSendAsyncHookHandler<unknown> {
  const { paths, components } = doc as unknown as OpenApiDoc;
  const schemas = components?.schemas ?? {};
  const exactSchemas = exact(schemas) as Record<string, Schema>;
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  const operations = new Map<string, { schema: Schema; strict: boolean }>();
  for (const [path, ops] of Object.entries(paths)) {
    for (const [method, op] of Object.entries(ops)) {
      const ok = Object.entries(op.responses).find(([code]) => code.startsWith("2"))?.[1];
      const schema = ok?.content?.["application/json"]?.schema;
      if (!schema) continue;
      const strict = Array.isArray(op.security) && op.security.length === 0;
      operations.set(`${method} ${path.replace(/\{[^}]+\}/g, "{}")}`, { schema, strict });
    }
  }
  const validators = new Map<string, ValidateFunction>();
  const validatorFor = (key: string) => {
    const op = operations.get(key);
    if (!op) return null;
    if (!validators.has(key)) {
      validators.set(
        key,
        ajv.compile({
          ...(op.strict ? (exact(op.schema) as Schema) : op.schema),
          components: { schemas: op.strict ? exactSchemas : schemas },
        }),
      );
    }
    return validators.get(key)!;
  };
  return async (req, reply, payload) => {
    if (reply.statusCode < 200 || reply.statusCode >= 300 || typeof payload !== "string") return payload;
    if (!String(reply.getHeader("content-type") ?? "").startsWith("application/json")) return payload;
    const url = req.routeOptions.url;
    if (!url) return payload;
    const key = `${req.method.toLowerCase()} ${url.replace(/:\w+/g, "{}")}`;
    const validate = validatorFor(key);
    if (!validate || validate(JSON.parse(payload))) return payload;
    void reply.code(500);
    return JSON.stringify({
      error: { code: "RESPONSE_CONTRACT", message: `${key}: ${describe(validate.errors)}` },
    });
  };
}
