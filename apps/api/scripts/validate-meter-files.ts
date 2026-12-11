/**
 * Runs the meter-file reader over a folder of real IEC exports (E-05, E-17, P0-04) and prints, per file, what
 * it read: the result or the error, resolution, meters, coverage, period, total and warnings. The files stay
 * where they are: they hold customers' names, addresses and consumption, and never enter this repository.
 * The report names files by number only.
 *
 *   pnpm --filter @spark/api exec tsx scripts/validate-meter-files.ts <folder>
 */
import { EngineError, TimeZone, type MeterRole } from "@spark/engine";
import { israelRegulation } from "@spark/regulation";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ingestMeterFile } from "../src/modules/load-profiles/meter-file";

const folder = process.argv[2];
if (!folder) {
  console.error("usage: validate-meter-files.ts <folder>");
  process.exit(2);
}
const tz = TimeZone.of(israelRegulation().timezone);
const decode = (bytes: Buffer) => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1255").decode(bytes);
  }
};

const files = readdirSync(folder)
  .filter((f) => /\.(csv|xlsx)$/i.test(f))
  .sort();
const rows: string[] = [];
let ok = 0;
for (const [n, f] of files.entries()) {
  const bytes = readFileSync(join(folder, f));
  const body = f.toLowerCase().endsWith(".xlsx")
    ? { xlsx: bytes.toString("base64") }
    : { csv: decode(bytes) };
  const label = `file ${String(n + 1).padStart(2, "0")}`;
  const started = performance.now();
  try {
    let r;
    try {
      r = ingestMeterFile(body, { tz });
    } catch (e) {
      // the reader asks instead of guessing: answer the two questions the screens ask, and say so
      if (e instanceof EngineError && e.code === "AMBIGUOUS_NUMBER_FORMAT") {
        r = ingestMeterFile(body, { tz, decimalFormat: "dot" });
        rows.push(`${label}: (asked about the decimal format; answered "dot")`);
      } else if (
        e instanceof EngineError &&
        e.code === "MISSING_PARAMETER" &&
        e.details?.needs === "meterRoles"
      ) {
        // answer with the reader's suggestion, else count the meter as a separate consumption point
        const open = e.details.meters as { code: string; suggestion?: MeterRole }[];
        const meterRoles = Object.fromEntries(open.map((m) => [m.code, m.suggestion ?? "consumption"]));
        r = ingestMeterFile(body, { tz, meterRoles });
        rows.push(
          `${label}: (asked how to count ${open.length} meter(s); answered ${Object.values(meterRoles).join(", ")})`,
        );
      } else if (e instanceof EngineError && e.code === "MISSING_PARAMETER") {
        r = ingestMeterFile(body, { tz, productionWithoutExport: "assumeAllExported" });
        rows.push(`${label}: (asked about production without export; answered "all exported")`);
      } else throw e;
    }
    const q = r.quality;
    let total = 0;
    let first = -1;
    let last = -1;
    for (let i = 0; i < r.load.length; i++) {
      const v = r.load.values[i]!;
      if (!Number.isFinite(v)) continue;
      total += v;
      if (first < 0) first = i;
      last = i;
    }
    const day = (i: number) => new Date((r.load.startHour + i) * 3_600_000).toISOString().slice(0, 10);
    ok++;
    rows.push(
      `${label}: OK in ${Math.round(performance.now() - started)} ms | ${q.resolutionMinutes}-min | meters ${q.meters
        .map(
          (m) =>
            `${m.role}${m.role === m.label ? "" : `(label ${m.label})`}:${m.readings}${m.use === "counted" ? "" : `/${m.use}`}`,
        )
        .join(
          ", ",
        )} | coverage ${(q.coverage.ratio * 100).toFixed(1)}% | ${first >= 0 ? `${day(first)}..${day(last)}` : "no data"} | ${Math.round(total).toLocaleString("en")} kWh | warnings: ${
        q.warnings.map((w) => w.code).join(", ") || "none"
      }`,
    );
  } catch (e) {
    const code = e instanceof EngineError ? e.code : (e as Error).name;
    rows.push(`${label}: FAILED ${code}: ${(e as Error).message.slice(0, 160)}`);
  }
}
console.log(rows.join("\n"));
console.log(`\n${ok} of ${files.length} files read.`);
