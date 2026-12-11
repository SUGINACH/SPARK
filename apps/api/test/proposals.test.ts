import { sql } from "drizzle-orm";
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromiumPdf } from "../src/modules/proposals/pdf";
import { sha256 } from "../src/modules/proposals/service";
import { todayInIsrael } from "../src/util/today";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const POPPLER = (() => {
  try {
    execFileSync("pdftoppm", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

const CHROME =
  process.env.PLAYWRIGHT_CHROME_PATH ??
  (existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined) ??
  // the browser `playwright install chromium` put in its cache (CI)
  (() => {
    try {
      const path = chromium.executablePath();
      return existsSync(path) ? path : undefined;
    } catch {
      return undefined;
    }
  })();

let env: TestEnv;
let owner: Client;
let sales: Client;
let projectId: string;
let designId: string;

/** A client with no credentials at all: the customer opening a link. */
const visitor = (method: "GET" | "POST", url: string, payload?: unknown) =>
  env.app.inject({
    method,
    url,
    ...(payload !== undefined ? { payload: payload as object } : {}),
    headers: { "user-agent": "test-browser" },
  });

beforeAll(async () => {
  env = await createTestEnv({ pdf: CHROME ? chromiumPdf({ executablePath: CHROME }) : null });
  owner = await env.as("owner-a", env.tenantA);
  sales = await env.as("sales-a", env.tenantA);
  const c = (
    await owner("POST", "/v1/customers", { ...customer("מוסד <בדוי>"), kind: "nonProfit", vatReclaim: false })
  ).json();
  const site = (
    await owner("POST", `/v1/customers/${c.id}/sites`, { name: "בניין", locality: "ירושלים" })
  ).json();
  projectId = (
    await owner("POST", "/v1/projects", { customerId: c.id, siteId: site.id, title: "פרויקט בדוי" })
  ).json().id;
  for (const stage of ["analysis", "design", "proposal"])
    await owner("POST", `/v1/projects/${projectId}/stage`, { stage });
  designId = (
    await owner("POST", `/v1/projects/${projectId}/designs`, {
      name: "חלופה א",
      load: { kind: "annual", annualKwh: 150_000, propertyType: "yeshiva_dormitory" },
      system: { kwp: 100, batteryKwh: 200 },
      metering: "selfConsumptionSurplus",
      capexExVat: { pv: 260_000, storage: 300_000 },
    })
  ).json().id;
});
afterAll(async () => env.close());

describe("proposals", () => {
  let proposalId: string;
  let token: string;

  it("creates a numbered draft whose prices are the design's investment", async () => {
    const r = await sales("POST", `/v1/projects/${projectId}/proposals`, { designId });
    expect(r.statusCode).toBe(201);
    const p = r.json();
    proposalId = p.id;
    expect(p.number).toBe(`${todayInIsrael().slice(0, 4)}-0001`);
    expect(p.current).toMatchObject({ version: 1, status: "draft" });
    expect(p.current.pricing.lines.map((l: { amountExVat: number }) => l.amountExVat)).toEqual([
      260_000, 300_000,
    ]);
    expect(p.current.pricing.netExVat).toBe(560_000);
    expect(p.current.pricing.totalInclVat).toBeCloseTo(560_000 * 1.18, 2);

    const [row] = await env.admin.queryRaw<{ html: string; html_sha256: string }>(
      "select html, html_sha256 from proposal_versions where id = $1",
      [p.current.id],
    );
    expect(sha256(row!.html)).toBe(row!.html_sha256);
    expect(row!.html).toContain("מוסד &lt;בדוי&gt;");

    const doc = (await sales("GET", `/v1/proposals/${p.id}/versions/${p.current.id}/document`)).json();
    expect(doc.sha256).toBe(row!.html_sha256);
    expect(doc.html).toContain("@font-face");
  });

  it("cannot be shared before it is submitted, and a discount needs approval", async () => {
    expect((await sales("POST", `/v1/proposals/${proposalId}/links`)).statusCode).toBe(409);
    const v2 = await sales("POST", `/v1/proposals/${proposalId}/versions`, { designId, discountPct: 0.05 });
    expect(v2.statusCode).toBe(201);
    const p = v2.json();
    expect(p.current.version).toBe(2);
    // the economics follow the discounted price (VAT included: the customer does not reclaim it)
    expect(p.current.summary.investmentIls).toBeCloseTo(560_000 * 0.95 * 1.18, 0);
    const submitted = (await sales("POST", `/v1/proposals/${proposalId}/submit`)).json();
    expect(submitted.current.status).toBe("pendingApproval");
    expect((await sales("POST", `/v1/proposals/${proposalId}/approve`)).statusCode).toBe(403);
    const approved = (await owner("POST", `/v1/proposals/${proposalId}/approve`)).json();
    expect(approved.current.status).toBe("approved");
  });

  it("shares a link that a customer can open without signing in", async () => {
    const link = await sales("POST", `/v1/proposals/${proposalId}/links`);
    expect(link.statusCode).toBe(201);
    token = link.json().token;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [stored] = await env.admin.queryRaw<{ token_sha256: string }>(
      "select token_sha256 from proposal_links where id = $1",
      [link.json().id],
    );
    expect(stored!.token_sha256).toBe(sha256(token)); // only the hash is kept

    const view = await visitor("GET", `/v1/portal/${token}`);
    expect(view.statusCode).toBe(200);
    expect(view.json()).toMatchObject({
      number: expect.any(String),
      version: 2,
      status: "viewed",
      expired: false,
      signed: null,
    });
    expect(view.json().companyName).toBe("חברה א (בדויה)");
    expect((await visitor("GET", `/v1/portal/${"x".repeat(43)}`)).statusCode).toBe(404);

    // in the database, a session without a company sees a link only by presenting its token's hash
    const count = async (hash: string | null) =>
      env.database.db.transaction(async (tx) => {
        if (env.database.assumeRole) await tx.execute(sql`set local role app_user`);
        if (hash) await tx.execute(sql`select set_config('app.portal_token', ${hash}, true)`);
        const r = await tx.execute(sql`select count(*)::int as n from proposal_links`);
        return (r as unknown as { rows: { n: number }[] }).rows[0]!.n;
      });
    expect(await count(null)).toBe(0);
    expect(await count(sha256(token))).toBe(1);
    expect(await count(sha256("another token"))).toBe(0);
    expect((await visitor("GET", "/v1/portal/short")).statusCode).toBe(400);
  });

  it("records a signature with its evidence and wins the project", async () => {
    expect((await visitor("POST", `/v1/portal/${token}/sign`, { name: "חותם בדוי" })).statusCode).toBe(400); // no consent
    const png = "data:image/png;base64,iVBORw0KGgo=";
    const signed = await visitor("POST", `/v1/portal/${token}/sign`, {
      name: "חותם בדוי",
      consent: true,
      signaturePng: png,
    });
    expect(signed.statusCode).toBe(200);
    const detail = (await owner("GET", `/v1/proposals/${proposalId}`)).json();
    expect(detail.current.status).toBe("signed");
    const ev = detail.events.find((e: { kind: string }) => e.kind === "signed");
    expect(ev).toMatchObject({ userAgent: "test-browser", documentSha256: detail.current.htmlSha256 });
    expect(ev.ip).toBeTruthy();
    expect(ev.details).toMatchObject({ name: "חותם בדוי", consent: true, signatureSha256: sha256(png) });
    expect(ev.details.signaturePng).toBeUndefined();

    const project = (await owner("GET", `/v1/projects/${projectId}`)).json();
    expect(project.stage).toBe("won");

    const doc = (
      await owner("GET", `/v1/proposals/${proposalId}/versions/${detail.current.id}/document`)
    ).json();
    expect(doc.html).toContain("ההצעה אושרה ונחתמה על ידי חותם בדוי");
    expect((await visitor("GET", `/v1/portal/${token}`)).json().signed.name).toBe("חותם בדוי");

    expect(
      (await visitor("POST", `/v1/portal/${token}/sign`, { name: "שוב", consent: true })).statusCode,
    ).toBe(409);
    expect((await visitor("POST", `/v1/portal/${token}/decline`, {})).statusCode).toBe(409);
    expect((await sales("POST", `/v1/proposals/${proposalId}/versions`, { designId })).statusCode).toBe(409);
  });

  it("stops old links when a new version is made, and refuses expired proposals", async () => {
    const p = (
      await sales("POST", `/v1/projects/${projectId}/proposals`, { designId, templateId: "short" })
    ).json();
    expect(p.number).toMatch(/-0002$/);
    await sales("POST", `/v1/proposals/${p.id}/submit`);
    const old = (await sales("POST", `/v1/proposals/${p.id}/links`)).json().token;
    expect((await visitor("GET", `/v1/portal/${old}`)).statusCode).toBe(200);
    await sales("POST", `/v1/proposals/${p.id}/versions`, { designId, templateId: "short" });
    expect((await visitor("GET", `/v1/portal/${old}`)).statusCode).toBe(404);

    await sales("POST", `/v1/proposals/${p.id}/submit`);
    const fresh = (await sales("POST", `/v1/proposals/${p.id}/links`)).json().token;
    await env.admin.queryRaw(
      "update proposal_versions set valid_until = current_date - 1 where proposal_id = $1",
      [p.id],
    );
    expect((await visitor("GET", `/v1/portal/${fresh}`)).json().expired).toBe(true);
    expect(
      (await visitor("POST", `/v1/portal/${fresh}/sign`, { name: "מאוחר מדי", consent: true })).statusCode,
    ).toBe(410);
    const declined = await visitor("POST", `/v1/portal/${fresh}/decline`, { reason: "יקר מדי" });
    expect(declined.statusCode).toBe(200);
  });

  it("keeps proposals inside the company and enforces roles", async () => {
    const b = await env.as("owner-b", env.tenantB);
    expect((await b("GET", `/v1/proposals/${proposalId}`)).statusCode).toBe(404);
    expect((await b("POST", `/v1/projects/${projectId}/proposals`, { designId })).statusCode).toBe(404);
    const viewer = await env.as("viewer-a", env.tenantA);
    expect((await viewer("GET", `/v1/proposals/${proposalId}`)).statusCode).toBe(200);
    expect((await viewer("POST", `/v1/projects/${projectId}/proposals`, { designId })).statusCode).toBe(403);
    const engineer = await env.as("engineer-a", env.tenantA);
    expect((await engineer("POST", `/v1/projects/${projectId}/proposals`, { designId })).statusCode).toBe(
      403,
    );
    // a design used by a proposal cannot be deleted
    const del = await owner("DELETE", `/v1/designs/${designId}`);
    expect(del.statusCode).toBe(409);
    expect(del.json().error.code).toBe("DESIGN_IN_USE");
  });

  it("carries the company's details and brand, frozen in the version", async () => {
    const current = (await owner("GET", "/v1/settings/company")).json();
    const branded = {
      ...current,
      profile: {
        legalName: 'חברה א בע"מ',
        businessId: "510000001",
        phone: "03-1111111",
        email: "office@example.test",
      },
      branding: { accent: "#0b5394", logoDataUrl: "data:image/png;base64,iVBORw0KGgo=" },
    };
    expect((await owner("PUT", "/v1/settings/company", branded)).statusCode).toBe(200);
    expect(
      (await owner("PUT", "/v1/settings/company", { ...branded, branding: { accent: "#ffee00" } }))
        .statusCode,
    ).toBe(400);
    const p = (await sales("POST", `/v1/projects/${projectId}/proposals`, { designId })).json();
    const doc = (await sales("GET", `/v1/proposals/${p.id}/versions/${p.current.id}/document`)).json();
    expect(doc.html).toContain("--accent: #0b5394");
    expect(doc.html).toContain("data:image/png;base64,iVBORw0KGgo=");
    expect(doc.html).toContain("510000001");
    // a later change of the company's details does not change a version already made
    await owner("PUT", "/v1/settings/company", {
      ...branded,
      profile: { ...branded.profile, phone: "03-2222222" },
    });
    const again = (await sales("GET", `/v1/proposals/${p.id}/versions/${p.current.id}/document`)).json();
    expect(again.html).toContain("03-1111111");
    expect(again.sha256).toBe(doc.sha256);
  });

  it.skipIf(!CHROME)(
    "renders the document as an A4 PDF",
    async () => {
      const detail = (await owner("GET", `/v1/proposals/${proposalId}`)).json();
      const r = await owner("GET", `/v1/proposals/${proposalId}/versions/${detail.current.id}/pdf`);
      expect(r.statusCode).toBe(200);
      expect(r.headers["content-type"]).toContain("application/pdf");
      expect(r.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
      expect(r.rawPayload.length).toBeGreaterThan(20_000);
    },
    60_000,
  );

  it.skipIf(!CHROME || !POPPLER)(
    "looks like the reference page: A4, and the first page close to the stored picture (Q-05)",
    async () => {
      const detail = (await owner("GET", `/v1/proposals/${proposalId}`)).json();
      const r = await owner("GET", `/v1/proposals/${proposalId}/versions/${detail.current.id}/pdf`);
      const dir = mkdtempSync(join(tmpdir(), "spark-pdf-"));
      const file = join(dir, "proposal.pdf");
      writeFileSync(file, r.rawPayload);
      expect(execFileSync("pdfinfo", [file]).toString()).toMatch(/Page size:.*\(A4\)/);
      // the first page in grey at 20 dpi: layout, not pixels, so fonts and dates may differ slightly
      execFileSync("pdftoppm", [
        "-r",
        "20",
        "-gray",
        "-f",
        "1",
        "-l",
        "1",
        "-singlefile",
        file,
        join(dir, "page"),
      ]);
      const page = readPgm(readFileSync(join(dir, "page.pgm")));
      const reference = new URL("./fixtures/proposal-page1.pgm", import.meta.url);
      if (process.env.UPDATE_VISUAL === "1" || !existsSync(reference)) {
        writeFileSync(reference, readFileSync(join(dir, "page.pgm")));
        return;
      }
      const ref = readPgm(readFileSync(reference));
      expect([page.width, page.height]).toEqual([ref.width, ref.height]);
      // measured as ink (darkness) per block of 8×8 pixels (about 1 cm): an empty page, missing fonts or a
      // moved section changes it a lot; a new date, or text a pixel to the side, hardly does
      const B = 8;
      const cols = Math.ceil(ref.width / B);
      const ink = (img: typeof ref) => {
        const out = new Float64Array(cols * Math.ceil(ref.height / B));
        for (let y = 0; y < ref.height; y++)
          for (let x = 0; x < ref.width; x++)
            out[Math.floor(y / B) * cols + Math.floor(x / B)]! += 255 - img.pixels[y * ref.width + x]!;
        return out;
      };
      const a = ink(ref);
      const b = ink(page);
      let total = 0;
      let diff = 0;
      for (let i = 0; i < a.length; i++) {
        total += a[i]!;
        diff += Math.abs(a[i]! - b[i]!);
      }
      expect(diff / total).toBeLessThan(0.35);
    },
    60_000,
  );
});

/** A binary greyscale PGM (P5), as pdftoppm -gray writes it. */
function readPgm(buf: Buffer): { width: number; height: number; pixels: Uint8Array } {
  const header = buf.subarray(0, 64).toString("latin1");
  const m = /^P5\s+(\d+)\s+(\d+)\s+(\d+)\s/.exec(header);
  if (!m) throw new Error("not a PGM file");
  const width = Number(m[1]);
  const height = Number(m[2]);
  return { width, height, pixels: new Uint8Array(buf.subarray(m[0].length, m[0].length + width * height)) };
}

describe("PDF rendering (Q-05)", () => {
  it.skipIf(!CHROME)(
    "renders documents a few at a time, and every one of a burst still comes out",
    async () => {
      const renderer = chromiumPdf({ executablePath: CHROME!, concurrency: 1 });
      try {
        const docs = await Promise.all(
          [1, 2, 3].map((n) =>
            renderer.render(`<!doctype html><html dir="rtl"><body><p>מסמך ${n}</p></body></html>`),
          ),
        );
        expect(docs.map((d) => d.subarray(0, 5).toString())).toEqual(["%PDF-", "%PDF-", "%PDF-"]);
      } finally {
        await renderer.close();
      }
    },
  );
});
