/**
 * Response schemas from the client's types (E-01, B-09).
 *
 * The hand-written client (`packages/api-client/src/index.ts`) declares what each call returns:
 * `request<CustomerDetail>("GET", `/v1/customers/${id}`)`. This reads those calls with the TypeScript
 * compiler, turns each declared type into a JSON Schema (2020-12, as OpenAPI 3.1 uses) and writes
 * `src/http/responses.generated.json`. The API puts the schemas in its OpenAPI document, and the API tests
 * check every JSON response against them, so the server and the client cannot drift apart unnoticed.
 *
 *   pnpm --filter @spark/api exec tsx scripts/response-schemas.ts      # or UPDATE_OPENAPI=1 on the test
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export type Schema = Record<string, unknown>;

export interface ResponseSchemas {
  /** Named types, referenced as #/components/schemas/<name>. */
  schemas: Record<string, Schema>;
  /** "get /v1/customers/{}": each path parameter written {}, no query string. */
  operations: Record<string, Schema>;
}

export const generatedFile = fileURLToPath(new URL("../src/http/responses.generated.json", import.meta.url));
const clientDir = fileURLToPath(new URL("../../../packages/api-client/", import.meta.url));

export function buildResponseSchemas(): ResponseSchemas {
  const configPath = join(clientDir, "tsconfig.json");
  const parsed = ts.getParsedCommandLineOfConfigFile(
    configPath,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (d) => {
        throw new Error(ts.flattenDiagnosticMessageText(d.messageText, "\n"));
      },
    },
  );
  if (!parsed) throw new Error(`Cannot read ${configPath}`);
  const program = ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(join(clientDir, "src/index.ts"));
  if (!source) throw new Error("The client's src/index.ts is missing.");

  const out: ResponseSchemas = { schemas: {}, operations: {} };
  const names = new Map<ts.Type, string>();
  const used = new Set<string>();

  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "request" &&
      node.typeArguments?.length === 1 &&
      node.arguments.length >= 2 &&
      ts.isStringLiteral(node.arguments[0]!)
    ) {
      const method = node.arguments[0].text.toLowerCase();
      const path = pathOf(node.arguments[1]!);
      const type = checker.getTypeFromTypeNode(node.typeArguments[0]!);
      // a type the caller chooses (request<T>), or no body (204)
      const open = type.flags & (ts.TypeFlags.TypeParameter | ts.TypeFlags.Void | ts.TypeFlags.Undefined);
      if (path && !open) {
        const key = `${method} ${path}`;
        const schema = toSchema(type);
        const before = out.operations[key];
        if (before && JSON.stringify(before) !== JSON.stringify(schema)) {
          throw new Error(`${key} is declared with two different response types in the client.`);
        }
        out.operations[key] = schema;
      }
    }
    ts.forEachChild(node, visit);
  };

  /** The path of a call: each ${…} becomes {}, a ${qs(…)} and anything after ? are dropped. */
  function pathOf(node: ts.Expression): string | null {
    let text: string;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text;
    else if (ts.isTemplateExpression(node)) {
      text = node.head.text;
      for (const span of node.templateSpans) {
        const e = span.expression;
        const query = ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === "qs";
        text += (query ? "" : "{}") + span.literal.text;
      }
    } else return null;
    return text.replace(/\?.*$/, "");
  }

  function toSchema(type: ts.Type): Schema {
    if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return {};
    if (type.flags & ts.TypeFlags.Null) return { type: "null" };
    if (type.flags & ts.TypeFlags.StringLiteral) return { const: (type as ts.StringLiteralType).value };
    if (type.flags & ts.TypeFlags.NumberLiteral) return { const: (type as ts.NumberLiteralType).value };
    if (type.flags & ts.TypeFlags.BooleanLiteral) return { const: checker.typeToString(type) === "true" };
    if (type.flags & ts.TypeFlags.String || type.flags & ts.TypeFlags.TemplateLiteral)
      return { type: "string" };
    if (type.flags & ts.TypeFlags.Number) return { type: "number" };
    if (type.flags & ts.TypeFlags.Boolean) return { type: "boolean" };
    if (type.isUnion()) return unionSchema(type.types);
    if (checker.isTupleType(type)) {
      const items = checker.getTypeArguments(type as ts.TypeReference).map(toSchema);
      return { type: "array", prefixItems: items, minItems: items.length, maxItems: items.length };
    }
    if (checker.isArrayType(type)) {
      return { type: "array", items: toSchema(checker.getTypeArguments(type as ts.TypeReference)[0]!) };
    }
    if (type.flags & ts.TypeFlags.Object || type.isIntersection()) return objectSchema(type);
    throw new Error(`No JSON Schema for the type ${checker.typeToString(type)}.`);
  }

  function unionSchema(parts: readonly ts.Type[]): Schema {
    const types = parts.filter((t) => !(t.flags & ts.TypeFlags.Undefined));
    const trueAndFalse =
      types.some((t) => t.flags & ts.TypeFlags.BooleanLiteral && checker.typeToString(t) === "true") &&
      types.some((t) => t.flags & ts.TypeFlags.BooleanLiteral && checker.typeToString(t) === "false");
    const rest = trueAndFalse ? types.filter((t) => !(t.flags & ts.TypeFlags.BooleanLiteral)) : types;
    const schemas = [...(trueAndFalse ? [{ type: "boolean" }] : []), ...rest.map(toSchema)];
    // literals (and null) together: one enum
    if (schemas.every((s) => "const" in s || s.type === "null")) {
      return { enum: schemas.map((s) => ("const" in s ? s.const : null)) };
    }
    return schemas.length === 1 ? schemas[0]! : { anyOf: schemas };
  }

  /** An object: named interfaces and aliases become components (which also allows recursion). */
  function objectSchema(type: ts.Type): Schema {
    const name = nameOf(type);
    if (name) {
      if (!names.has(type)) {
        names.set(type, name);
        out.schemas[name] = {}; // a placeholder while its own properties may refer to it
        out.schemas[name] = inlineObject(type);
      }
      return { $ref: `#/components/schemas/${names.get(type)}` };
    }
    return inlineObject(type);
  }

  function inlineObject(type: ts.Type): Schema {
    const properties: Record<string, Schema> = {};
    const required: string[] = [];
    for (const prop of checker.getPropertiesOfType(type)) {
      const propType = checker.getTypeOfSymbol(prop);
      if (propType.getCallSignatures().length > 0) continue;
      // an optional property, or one whose type allows undefined, may be missing from the JSON
      const optional =
        prop.flags & ts.SymbolFlags.Optional ||
        (propType.isUnion() && propType.types.some((t) => t.flags & ts.TypeFlags.Undefined));
      properties[prop.name] = toSchema(propType);
      if (!optional) required.push(prop.name);
    }
    // fields the client does not list are allowed: the contract is what the client relies on (the tests hold
    // the customer-facing answers to exactly the listed fields, see test/contract.ts)
    const index = checker.getIndexInfosOfType(type).find((i) => i.keyType.flags & ts.TypeFlags.String);
    return {
      type: "object",
      properties,
      ...(required.length ? { required } : {}),
      ...(index ? { additionalProperties: toSchema(index.type) } : {}),
    };
  }

  /** The declared name of an interface or a type alias, unless it is generic or anonymous. */
  function nameOf(type: ts.Type): string | null {
    const alias = type.aliasSymbol;
    if (alias && !type.aliasTypeArguments?.length) return unique(alias.getName(), type);
    const symbol = type.getSymbol();
    const generic =
      (type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference &&
      checker.getTypeArguments(type as ts.TypeReference).length > 0;
    if (symbol && !generic && symbol.flags & ts.SymbolFlags.Interface) return unique(symbol.getName(), type);
    return null;
  }

  /** Two different types with the same name (from different modules) get distinct names. */
  function unique(base: string, type: ts.Type): string {
    const known = names.get(type);
    if (known) return known;
    let name = base;
    for (let i = 2; used.has(name); i++) name = `${base}${i}`;
    used.add(name);
    return name;
  }

  visit(source);
  return {
    schemas: Object.fromEntries(Object.entries(out.schemas).sort(([a], [b]) => a.localeCompare(b))),
    operations: Object.fromEntries(Object.entries(out.operations).sort(([a], [b]) => a.localeCompare(b))),
  };
}

export const responseSchemasText = (r: ResponseSchemas) => `${JSON.stringify(r, null, 2)}\n`;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = buildResponseSchemas();
  writeFileSync(generatedFile, responseSchemasText(r));
  console.log(
    `${Object.keys(r.operations).length} responses and ${Object.keys(r.schemas).length} named types → ${generatedFile}`,
  );
}
