#!/usr/bin/env node
// Fails when a production dependency has a license outside the policy (docs/security/license-policy.md).
import { execFileSync } from "node:child_process";

const ALLOWED = new Set([
  "MIT",
  // MIT without the attribution condition (nodemailer)
  "MIT-0",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
  "0BSD",
  "Unlicense",
  "CC0-1.0",
  "BlueOak-1.0.0",
  "Python-2.0",
  // Fonts bundled into the client (SIL Open Font License permits bundling in commercial software)
  "OFL-1.1",
]);
const REVIEW = new Set(["MPL-2.0", "CC-BY-4.0", "LGPL-3.0", "LGPL-2.1"]);
// Packages approved after review: name -> reason
const APPROVED = new Map([]);

const raw = execFileSync("pnpm", ["licenses", "list", "--prod", "--json"], { encoding: "utf8" });
const byLicense = JSON.parse(raw || "{}");

const problems = [];
let count = 0;
for (const [license, packages] of Object.entries(byLicense)) {
  for (const pkg of packages) {
    count++;
    if (APPROVED.has(pkg.name)) continue;
    const parts = license.replace(/[()]/g, "").split(/\s+OR\s+/);
    if (parts.some((p) => ALLOWED.has(p.trim()))) continue;
    const kind = parts.some((p) => REVIEW.has(p.trim())) ? "needs review" : "not allowed";
    problems.push(`${pkg.name}@${pkg.versions?.join(",") ?? "?"}: ${license} (${kind})`);
  }
}

if (problems.length > 0) {
  console.error(`License policy violations (${problems.length}):\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(`License check passed for ${count} production packages.`);
