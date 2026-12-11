import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import openapiTS, { astToString } from "openapi-typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildResponseSchemas, generatedFile, responseSchemasText } from "../scripts/response-schemas";
import type { TestEnv } from "./helpers";

/**
 * The generated client (B-09): `packages/api-client/openapi.json` is the API's OpenAPI document, and
 * `src/generated/paths.ts` its TypeScript types (openapi-typescript). Both are committed; this test rebuilds
 * them from the routes and fails when they are stale. `UPDATE_OPENAPI=1` writes them instead.
 */
const root = fileURLToPath(new URL("../../../packages/api-client/", import.meta.url));
const docPath = `${root}openapi.json`;
const typesPath = `${root}src/generated/paths.ts`;
const HEADER = `/**
 * Generated from openapi.json by openapi-typescript (B-09). Do not edit: run
 * UPDATE_OPENAPI=1 pnpm --filter @spark/api exec vitest run test/openapi-client.test.ts
 */
`;

let env: TestEnv;
let responses: string;
beforeAll(async () => {
  // the response schemas first: the API reads them when it loads (hence the import below, not at the top)
  responses = responseSchemasText(buildResponseSchemas());
  if (process.env.UPDATE_OPENAPI) writeFileSync(generatedFile, responses);
  const { createTestEnv } = await import("./helpers");
  env = await createTestEnv();
}, 60_000);
afterAll(async () => env.close());

async function build(): Promise<{ doc: string; types: string }> {
  const r = await env.app.inject({ method: "GET", url: "/openapi.json" });
  const json = r.json();
  const doc = `${JSON.stringify(json, null, 2)}\n`;
  const types = HEADER + astToString(await openapiTS(json));
  return { doc, types };
}

describe("generated API client", () => {
  it("has the response schemas of the client's types (E-01)", () => {
    expect(readFileSync(generatedFile, "utf8")).toBe(responses);
  });

  it("is up to date with the routes", async () => {
    const { doc, types } = await build();
    if (process.env.UPDATE_OPENAPI) {
      writeFileSync(docPath, doc);
      writeFileSync(typesPath, types);
    }
    expect(readFileSync(docPath, "utf8")).toBe(doc);
    expect(readFileSync(typesPath, "utf8")).toBe(types);
  });

  it("calls only paths and methods the API has (hand-written client)", () => {
    const doc = JSON.parse(readFileSync(docPath, "utf8")) as {
      paths: Record<string, Record<string, unknown>>;
    };
    const known = new Set(
      Object.entries(doc.paths).flatMap(([path, ops]) =>
        Object.keys(ops).map((m) => `${m.toUpperCase()} ${path.replace(/\{[^}]+\}/g, "{}")}`),
      ),
    );
    const source = readFileSync(`${root}src/index.ts`, "utf8");
    // the path of each call: query strings dropped, each ${…} parameter as {}
    const norm = (path: string) =>
      path
        .replace(/\$\{qs\((?:\{[^}]*\}|[^)]*)\)\}/g, "")
        .replace(/\?.*$/, "")
        .replace(/\$\{[^}]+\}/g, "{}");
    const calls = [
      ...source.matchAll(/request(?:<[^>]*>)?\(\s*"(GET|POST|PUT|PATCH|DELETE)",\s*([`"])(\/v1\/[^`"]*)\2/g),
    ].map((m) => `${m[1]} ${norm(m[3]!)}`);
    const blobs = [...source.matchAll(/requestBlob\(\s*([`"])(\/v1\/[^`"]*)\1(,)?/g)].map(
      (m) => `${m[3] ? "POST" : "GET"} ${norm(m[2]!)}`,
    );
    const all = [...calls, ...blobs];
    expect(all.length).toBeGreaterThan(80);
    const unknown = all.filter((c) => !known.has(c));
    expect(unknown).toEqual([]);
  });
});
