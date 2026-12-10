#!/usr/bin/env node
/**
 * ADR-0003: the full calculation engine, the regulation pack data and server code never ship to clients.
 * Checks a built client (default apps/web/dist):
 *  1. its source maps list no forbidden module (the build emits hidden source maps for this and for error
 *     reporting; deployments must not serve *.map files);
 *  2. its JavaScript contains none of the marker strings that exist only in those modules.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const dist = process.argv[2] ?? "apps/web/dist";
if (!existsSync(dist)) {
  console.error(`No build at ${dist}. Run the client build first.`);
  process.exit(1);
}

/** Module paths that must never be part of a client bundle. */
const FORBIDDEN_SOURCES = [
  /packages\/engine\/src\//,
  /packages\/regulation\/packs\//,
  /packages\/regulation\/src\/(?!formulas\.ts$)/,
  /apps\/api\//,
  // proposal documents are rendered by the server (one source of truth for what is signed)
  /packages\/templates\//,
  /node_modules\/(?:\.pnpm\/)?(?:drizzle-orm|fastify|pg|jose|@electric-sql)[@/]/,
];

/**
 * Strings that exist only in server-side modules: engine messages (warning *codes* are fine: the client
 * translates them), SQL policy names and regulation pack source ids.
 */
const FORBIDDEN_MARKERS = [
  "The profile matches its targets only to",
  "Income tax for a non-profit is not determined",
  "pvPerKwp must be on the load grid",
  "monthlyFactors needs 12 values",
  "No Shabbat or holiday window is fully covered",
  "app_current_tenant",
  "tenant_isolation",
  "app_resolve_membership",
  "EA-70103",
  "Files_Hachlatot",
];

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const files = walk(dist);
const maps = files.filter((f) => f.endsWith(".js.map"));
const scripts = files.filter((f) => f.endsWith(".js"));
const problems = [];

if (scripts.length === 0) problems.push(`no JavaScript found under ${dist}`);
if (maps.length === 0)
  problems.push("no source maps found: the build must emit hidden source maps for this check");

for (const map of maps) {
  const { sources = [] } = JSON.parse(readFileSync(map, "utf8"));
  for (const source of sources) {
    const normalized = source.replaceAll("\\", "/");
    if (FORBIDDEN_SOURCES.some((re) => re.test(normalized)))
      problems.push(`${relative(dist, map)} includes ${normalized}`);
  }
}
for (const script of scripts) {
  const text = readFileSync(script, "utf8");
  for (const marker of FORBIDDEN_MARKERS)
    if (text.includes(marker)) problems.push(`${relative(dist, script)} contains "${marker}"`);
  if (/sourceMappingURL=/.test(text))
    problems.push(`${relative(dist, script)} links its source map; use hidden source maps`);
}

if (problems.length > 0) {
  console.error(`Client bundle check failed (ADR-0003):\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
const sourceCount = maps.reduce((n, m) => n + (JSON.parse(readFileSync(m, "utf8")).sources?.length ?? 0), 0);
console.log(
  `Client bundle check passed: ${scripts.length} scripts, ${sourceCount} source modules, no server-only code or data.`,
);
