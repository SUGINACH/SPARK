/**
 * Load and performance test (H-02) against a real PostgreSQL with the production roles, over real HTTP.
 *
 *   TEST_PG_ADMIN_URL=postgresql://postgres@127.0.0.1:5433/postgres \
 *     pnpm --filter @spark/api exec tsx scripts/load-test.ts [--out results.json] [--quick]
 *
 * It creates a fresh database, fills it with fictional companies (20 of them, 500 customers and projects
 * each, and 2,000 in the company under test), starts the API, and runs the scenarios against the budgets of
 * NFR-01. A scenario over its budget makes the exit code 1. The database is dropped at the end.
 *
 * --seed-only stops after the data is in and keeps the database, for looking at query plans by hand; it
 * prints the database's name and the company under test (drop it yourself afterwards).
 * --breakdown adds each screen read alone, and the mix at 5 and 10 connections.
 * The PDF scenario needs Chromium (`playwright install chromium`, or PDF_CHROME_PATH); --no-pdf skips it.
 */
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import autocannon from "autocannon";
import { buildApp } from "../src/app";
import { devVerifier, mintDevToken } from "../src/auth/tokens";
import { migrate } from "../src/db/database";
import { openPostgres } from "../src/db/postgres";
import { chromiumPdf } from "../src/modules/proposals/pdf";

const adminUrl = process.env.TEST_PG_ADMIN_URL;
if (!adminUrl) {
  console.error("Set TEST_PG_ADMIN_URL to a PostgreSQL server that has the production roles.");
  process.exit(2);
}
const quick = process.argv.includes("--quick");
const seedOnly = process.argv.includes("--seed-only");
const withPdf = !process.argv.includes("--no-pdf");
const outAt = process.argv.indexOf("--out");
const outFile = outAt > 0 ? process.argv[outAt + 1] : undefined;
const SECRET = "load-test-only-secret-0123456789-0123456789";
const TENANTS = quick ? 4 : 20;
const PER_TENANT = quick ? 100 : 500;
const MAIN_CUSTOMERS = quick ? 400 : 2_000;
const SECONDS = quick ? 5 : 15;

interface Outcome {
  scenario: string;
  requests: number;
  errors: number;
  p50: number;
  p90: number;
  /** p97.5 from autocannon (stricter than the p95 of the budgets), or the exact p95 for timed runs. */
  high: number;
  highLabel: "p97.5" | "p95";
  budgetMs: number;
  throughputPerSec: number | null;
  pass: boolean;
}

const at = (user: string, db: string) => {
  const u = new URL(adminUrl);
  u.username = user;
  u.pathname = `/${db}`;
  return u.toString();
};
const percentile = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] ?? Number.NaN;
};

async function main(): Promise<void> {
  const name = `spark_load_${randomUUID().replaceAll("-", "").slice(0, 10)}`;
  const server = openPostgres(adminUrl!, { assumeRole: false, max: 1 });
  await server.execRaw(`create database ${name} owner spark_owner`);
  const owner = openPostgres(at("spark_owner", name), { assumeRole: false, max: 1 });
  await migrate(owner);
  await owner.close();
  const admin = openPostgres(at(new URL(adminUrl!).username, name), { assumeRole: false, max: 4 });
  // the API's pool as deployed (DATABASE_URL as spark_app; node-postgres default of 10)
  const database = openPostgres(at("spark_app", name), { assumeRole: false, max: 10 });
  const outcomes: Outcome[] = [];
  let close = async () => undefined as void;
  try {
    // --- data: fictional companies, customers and projects (bulk SQL, as the superuser) ---
    const started = performance.now();
    const one = async (sql: string, params: unknown[] = []) =>
      (await admin.queryRaw<{ id: string }>(sql, params))[0]!.id;
    const userId = await one("insert into users (external_id, email) values ($1, $2) returning id", [
      "load-owner",
      "load-owner@example.test",
    ]);
    const tenants: string[] = [];
    for (let i = 0; i < TENANTS; i++) {
      const t = await one("insert into tenants (name) values ($1) returning id", [`חברה ${i + 1} (בדויה)`]);
      tenants.push(t);
      const n = i === 0 ? MAIN_CUSTOMERS : PER_TENANT;
      await admin.execRaw(`
        with c as (
          insert into customers (tenant_id, kind, name, phone, email, vat_reclaim)
          select '${t}', 'business', 'לקוח בדוי ' || g, '050' || lpad(g::text, 7, '0'),
                 'c' || g || '@example.test', true
          from generate_series(1, ${n}) g
          returning id, name
        )
        insert into projects (tenant_id, customer_id, title, stage)
        select '${t}', c.id, 'פרויקט של ' || c.name,
               (array['lead','survey','analysis','design','proposal','won'])[1 + (abs(hashtext(c.name)) % 6)]
        from c`);
    }
    const tenantId = tenants[0]!;
    await admin.queryRaw("insert into memberships (tenant_id, user_id, roles) values ($1, $2, $3)", [
      tenantId,
      userId,
      ["owner"],
    ]);
    console.warn(
      `seeded ${TENANTS} companies, ${MAIN_CUSTOMERS + (TENANTS - 1) * PER_TENANT} customers and projects in ${Math.round(performance.now() - started)} ms`,
    );
    if (seedOnly) {
      console.warn(`kept database ${name}; the company under test is ${tenantId}`);
      return;
    }

    // --- the API over real HTTP ---
    const app = await buildApp({
      database,
      verifier: devVerifier(SECRET),
      rateLimitPerMinute: 10_000_000,
      // as deployed: two documents at a time in the process (PDF_CONCURRENCY), the rest wait
      pdf: withPdf
        ? chromiumPdf({
            concurrency: 2,
            ...(process.env.PDF_CHROME_PATH ? { executablePath: process.env.PDF_CHROME_PATH } : {}),
          })
        : null,
      mailer: null,
    });
    await app.listen({ port: 0, host: "127.0.0.1" });
    close = async () => {
      await app.close();
    };
    const address = app.server.address();
    const base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
    const token = await mintDevToken(SECRET, { subject: "load-owner" }, "2h");
    const headers = {
      authorization: `Bearer ${token}`,
      "x-tenant-id": tenantId,
      "content-type": "application/json",
    };
    const call = async (method: string, path: string, body?: unknown) => {
      const r = await fetch(`${base}${path}`, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
      return r.status === 204 ? null : ((await r.json()) as Record<string, unknown>);
    };

    // a site and a design in a few projects, for the reads
    const projects = (await call("GET", "/v1/projects?limit=20"))!.items as {
      id: string;
      customerId: string;
    }[];
    const designIds: string[] = [];
    for (const p of projects.slice(0, 5)) {
      const d = await call("POST", `/v1/projects/${p.id}/designs`, design());
      designIds.push(d!.id as string);
    }

    // 1. the screens' reads, 20 people at once (NFR-01: a screen in 2 s; the API's share well under it)
    const reads = [
      { method: "GET" as const, path: "/v1/projects?limit=50" },
      { method: "GET" as const, path: "/v1/customers?limit=50" },
      { method: "GET" as const, path: `/v1/projects/${projects[0]!.id}` },
      { method: "GET" as const, path: `/v1/designs/${designIds[0]}` },
      { method: "GET" as const, path: `/v1/search?q=${encodeURIComponent("לקוח בדוי 15")}` },
    ];
    outcomes.push(
      await bench("screens: lists, a project, a design, search", base, headers, {
        connections: 20,
        duration: SECONDS,
        budgetMs: 500,
        requests: reads,
      }),
    );
    // each read alone, to see which one costs what
    if (process.argv.includes("--breakdown")) {
      for (const c of [5, 10]) {
        outcomes.push(
          await bench(`  the mix with ${c} connections`, base, headers, {
            connections: c,
            duration: 5,
            budgetMs: 500,
            requests: reads,
          }),
        );
      }
      for (const r of reads) {
        outcomes.push(
          await bench(`  alone: ${r.path.split("?")[0]!.replace(/[0-9a-f-]{36}/, ":id")}`, base, headers, {
            connections: 20,
            duration: 5,
            budgetMs: 500,
            requests: [r],
          }),
        );
      }
    }

    // 2. a design evaluated and saved (hour by hour, the lifetime cash flow), 4 at once
    outcomes.push(
      await bench("design: evaluate and save", base, headers, {
        connections: 4,
        duration: SECONDS,
        budgetMs: 2_000,
        requests: [
          {
            method: "POST",
            path: `/v1/projects/${projects[1]!.id}/designs`,
            body: JSON.stringify(design()),
          },
        ],
      }),
    );

    // 3. a two-year meter file at 15 minutes (NFR-01: 5 s)
    const csv = meterCsv(2);
    const times: number[] = [];
    let errors = 0;
    for (let i = 0; i < (quick ? 3 : 8); i++) {
      const t0 = performance.now();
      try {
        await call("POST", "/v1/analysis/meter-file", { csv });
      } catch {
        errors++;
      }
      times.push(performance.now() - t0);
    }
    outcomes.push(timed("meter file: two years at 15 minutes", times, errors, 5_000));

    // 4. sizing runs (NFR-01: 10 s at p95), two at a time (the company's limit)
    const runs: number[] = [];
    let failed = 0;
    for (let round = 0; round < (quick ? 1 : 3); round++) {
      await Promise.all(
        [0, 1].map(async (k) => {
          const t0 = performance.now();
          const job = await call("POST", `/v1/projects/${projects[2 + k]!.id}/sizing`, {
            load: { kind: "annual", annualKwh: 150_000, propertyType: "office" },
            metering: "selfConsumptionSurplus",
            pv: { minKwp: 0, maxKwp: 100, stepKwp: 10 },
            storage: { maxKwh: 200, stepKwh: 50 },
            costs: { pvPerKwp: 2_600, pvFixed: 5_000, storagePerKwh: 1_400, storageFixed: 15_000 },
          });
          for (;;) {
            const j = (await call("GET", `/v1/jobs/${job!.id}`))!;
            if (j.status === "done" || j.status === "failed") {
              if (j.status === "failed") failed++;
              break;
            }
            await new Promise((r) => setTimeout(r, 100));
          }
          runs.push(performance.now() - t0);
        }),
      );
    }
    outcomes.push(timed("sizing: 55 sizes, two runs at once", runs, failed, 10_000));

    // 5. proposal PDFs (NFR-01: 10 s), three asked at once while the renderer makes two at a time
    if (withPdf) {
      const pdfPaths: string[] = [];
      for (let k = 0; k < 3; k++) {
        const p = await call("POST", `/v1/projects/${projects[k]!.id}/proposals`, { designId: designIds[k] });
        pdfPaths.push(`/v1/proposals/${p!.id as string}/versions/${(p!.current as { id: string }).id}/pdf`);
      }
      const pdfTimes: number[] = [];
      let pdfErrors = 0;
      for (let round = 0; round < (quick ? 1 : 4); round++) {
        await Promise.all(
          pdfPaths.map(async (path) => {
            const t0 = performance.now();
            const r = await fetch(`${base}${path}`, { headers });
            const bytes = (await r.arrayBuffer()).byteLength;
            if (
              !r.ok ||
              !(r.headers.get("content-type") ?? "").includes("application/pdf") ||
              bytes < 1_000
            ) {
              pdfErrors++;
            }
            pdfTimes.push(performance.now() - t0);
          }),
        );
      }
      outcomes.push(timed("proposal PDF: three asked at once", pdfTimes, pdfErrors, 10_000));
    }
  } finally {
    await close();
    await database.close();
    await admin.close();
    if (!seedOnly) await server.execRaw(`drop database ${name} with (force)`);
    await server.close();
  }
  if (seedOnly) return;

  const fmt = (x: number) => (Number.isFinite(x) ? String(Math.round(x)) : "—");
  console.log("\nscenario | requests | errors | p50 ms | p90 ms | high ms | budget ms | result");
  for (const o of outcomes) {
    console.log(
      `${o.scenario} | ${o.requests} | ${o.errors} | ${fmt(o.p50)} | ${fmt(o.p90)} | ${fmt(o.high)} (${o.highLabel}) | ${o.budgetMs} | ${o.pass ? "pass" : "FAIL"}`,
    );
  }
  if (outFile) writeFileSync(outFile, `${JSON.stringify({ quick, outcomes }, null, 2)}\n`);
  if (outcomes.some((o) => !o.pass)) process.exit(1);
}

async function bench(
  scenario: string,
  base: string,
  headers: Record<string, string>,
  o: {
    connections: number;
    duration: number;
    budgetMs: number;
    requests: { method: "GET" | "POST"; path: string; body?: string }[];
  },
): Promise<Outcome> {
  const r = await autocannon({
    url: base,
    connections: o.connections,
    duration: o.duration,
    headers,
    requests: o.requests,
  });
  const errors = r.errors + r.timeouts + r.non2xx;
  return {
    scenario,
    requests: r.requests.total,
    errors,
    p50: r.latency.p50,
    p90: r.latency.p90,
    high: r.latency.p97_5,
    highLabel: "p97.5",
    budgetMs: o.budgetMs,
    throughputPerSec: r.requests.average,
    pass: errors === 0 && r.latency.p97_5 <= o.budgetMs,
  };
}

function timed(scenario: string, times: number[], errors: number, budgetMs: number): Outcome {
  const p95 = percentile(times, 95);
  return {
    scenario,
    requests: times.length,
    errors,
    p50: percentile(times, 50),
    p90: percentile(times, 90),
    high: p95,
    highLabel: "p95",
    budgetMs,
    throughputPerSec: null,
    pass: errors === 0 && p95 <= budgetMs,
  };
}

/** A fictional business design: a typical profile, 60 kWp and 100 kWh. */
function design() {
  return {
    name: "עומס",
    load: { kind: "annual", annualKwh: 120_000, propertyType: "office" },
    system: { kwp: 60, batteryKwh: 100 },
    metering: "selfConsumptionSurplus",
    capexExVat: { pv: 150_000, storage: 180_000, other: 0 },
  };
}

/** A fictional IEC export: `years` of quarter-hour readings for one consumption meter. */
function meterCsv(years: number): string {
  const rows = ['קוד ומספר מונה,סוג מונה,תאריך,מועד תחילת הפעימה,צריכה/ייצור בקוט"ש,הזרמה בקוט"ש'];
  const start = Date.UTC(2024, 0, 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  for (let d = 0; d < 365 * years; d++) {
    const day = new Date(start + d * 86_400_000);
    const date = `${pad(day.getUTCDate())}/${pad(day.getUTCMonth() + 1)}/${day.getUTCFullYear()}`;
    for (let q = 0; q < 96; q++) {
      const h = Math.floor(q / 4);
      const v = h >= 8 && h < 18 ? 2.5 + (q % 3) * 0.1 : 0.8;
      rows.push(`503-0000001,צריכה,${date},${pad(h)}:${pad((q % 4) * 15)},${v.toFixed(3)},0`);
    }
  }
  return rows.join("\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
