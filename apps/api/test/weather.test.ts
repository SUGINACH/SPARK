import { solarPosition } from "@spark/engine";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;
let projectId: string;
let otherProjectId: string;
let siteId: string;
let customerId: string;

/** A synthetic typical year for Jerusalem, in EPW form (clear-sky-like, for tests only). */
function epw(): string {
  const lat = 31.78;
  const lon = 35.22;
  const head = [
    `LOCATION,Synthetic Jerusalem,,ISR,Test,000000,${lat},${lon},2,750`,
    "DESIGN CONDITIONS,0",
    "TYPICAL/EXTREME PERIODS,0",
    "GROUND TEMPERATURES,0",
    "HOLIDAYS/DAYLIGHT SAVINGS,No,0,0,0",
    "COMMENTS 1,synthetic",
    "COMMENTS 2,synthetic",
    "DATA PERIODS,1,1,Data,Sunday, 1/ 1,12/31",
  ];
  const rows: string[] = [];
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  for (let m = 0; m < 12; m++)
    for (let d = 1; d <= days[m]!; d++)
      for (let h = 0; h < 24; h++) {
        const z = solarPosition(Date.UTC(2023, m, d, h) - 2 * 3_600_000 + 1_800_000, lat, lon).zenith;
        const cz = Math.cos((z * Math.PI) / 180);
        const dni = cz > 0 ? 850 * cz ** 0.3 : 0;
        const dhi = cz > 0 ? 90 * cz : 0;
        const f: (string | number)[] = [2023, m + 1, d, h + 1, 60, "?9", 22, 10, 50, 92000, 0, 0, 300];
        f.push(Math.round(dni * Math.max(0, cz) + dhi), Math.round(dni), Math.round(dhi));
        while (f.length < 35) f.push(0);
        rows.push(f.join(","));
      }
  return [...head, ...rows].join("\n");
}

const design = (over: Record<string, unknown> = {}) => ({
  name: "לפי שנה טיפוסית",
  load: { kind: "annual", annualKwh: 30_000, propertyType: "office" },
  system: { kwp: 20 },
  metering: "selfConsumptionSurplus",
  capexExVat: { pv: 60_000 },
  connectionRequestDate: "2026-06-01",
  firstYear: 2027,
  ...over,
});

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
  customerId = (await owner("POST", "/v1/customers", customer("משרד בדוי"))).json().id;
  siteId = (
    await owner("POST", `/v1/customers/${customerId}/sites`, { name: "גג", locality: "ירושלים" })
  ).json().id;
  projectId = (await owner("POST", "/v1/projects", { customerId, siteId, title: "גג משרד" })).json().id;
  otherProjectId = (await owner("POST", "/v1/projects", { customerId, title: "אחר" })).json().id;
});
afterAll(async () => env.close());

describe("production from a typical year (E-09)", () => {
  let fileId: string;

  it("takes an EPW file, and says what it gives on the site", async () => {
    const up = await owner("POST", `/v1/projects/${projectId}/files`, {
      name: "jerusalem.epw",
      base64: Buffer.from(epw()).toString("base64"),
    });
    expect(up.statusCode).toBe(201);
    expect(up.json().contentType).toBe("text/plain");
    fileId = up.json().id;
    const w = (await owner("GET", `/v1/files/${fileId}/weather`)).json();
    expect(w).toMatchObject({
      place: "Synthetic Jerusalem, ISR, Test",
      orientation: "default",
      tiltDeg: 20,
      azimuthDeg: 180,
    });
    expect(w.kwhPerKwp).toBeGreaterThan(1000);
    expect(w.kwhPerKwp).toBeLessThan(w.ghiKwhPerM2);
  });

  it("evaluates a design from the file, with the site's orientation when it has one", async () => {
    const a = await owner("POST", `/v1/projects/${projectId}/designs`, design({ weatherFileId: fileId }));
    expect(a.statusCode).toBe(201);
    const codes = (id: string) =>
      owner("GET", `/v1/designs/${id}`).then((r) =>
        r.json().result.assumptions.map((x: { code: string }) => x.code),
      );
    expect(await codes(a.json().id)).toEqual(expect.arrayContaining(["PV_TMY", "PV_ORIENTATION_DEFAULT"]));

    await owner("PATCH", `/v1/sites/${siteId}`, {
      name: "גג",
      locality: "ירושלים",
      pvTiltDeg: 30,
      pvAzimuthDeg: 200,
    });
    const b = await owner("POST", `/v1/projects/${projectId}/designs`, design({ weatherFileId: fileId }));
    expect(await codes(b.json().id)).toContain("PV_ORIENTATION_SITE");
    // a steeper, south-west tilt changes the production
    expect(b.json().summary.annualPvKwh).not.toBeCloseTo(a.json().summary.annualPvKwh, 0);

    // the file stays while designs use it; another project's design cannot use it
    expect((await owner("DELETE", `/v1/files/${fileId}`)).json().error.code).toBe("FILE_IN_USE");
    const other = await owner(
      "POST",
      `/v1/projects/${otherProjectId}/designs`,
      design({ weatherFileId: fileId }),
    );
    expect(other.json().error.code).toBe("INVALID_WEATHER_FILE");
  });

  it("refuses a weather file that is not EPW", async () => {
    const bad = await owner("POST", `/v1/projects/${projectId}/files`, {
      name: "weather.epw",
      base64: Buffer.from("not a weather file").toString("base64"),
    });
    expect(bad.statusCode).toBe(415);
  });
});
