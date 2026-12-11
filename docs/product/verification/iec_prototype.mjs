// Runs the prototype's meter-file reader (consumption.html, branch unified-server) on each CSV in a folder.
// usage: TZ=Asia/Jerusalem npx tsx iec_prototype.mjs <consumption.html> <folder> <path to packages/engine/src/ingest/csv.ts>
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const [html, dir, csvModule] = process.argv.slice(2);
const src = readFileSync(html, "utf8");
const extract = (name) => {
  const i = src.indexOf(`function ${name}(`);
  let depth = 0, k = src.indexOf("{", i);
  for (; k < src.length; k++) { if (src[k] === "{") depth++; else if (src[k] === "}" && --depth === 0) break; }
  return src.slice(i, k + 1);
};
const names = ["parseIsraelDate", "parseKwhNumber", "parseMultimeterRows", "detectGenericColumns"];
const proto = new Function(`${names.map(extract).join("\n")}\nreturn {${names.join(",")}};`)();
const { parseCsv } = await import(csvModule);
const files = readdirSync(dir).filter((f) => f.endsWith(".csv")).sort();
for (const [n, f] of files.entries()) {
  const text = readFileSync(join(dir, f), "utf8").replace(/^﻿/, "");
  const data = parseCsv(text);
  let start = data.findIndex((r) => typeof r?.[0] === "string" && r[0].includes("קוד ומספר מונה"));
  start = start >= 0 ? start + 1 : proto.detectGenericColumns(data);
  if (start < 0) { console.log(`${n + 1} FAILED`); continue; }
  const parsed = proto.parseMultimeterRows(data, start);
  const total = parsed.points.reduce((s, p) => s + p.kwh, 0);
  console.log(`${n + 1} ${Math.round(total)} ${parsed.points.length}`);
}
