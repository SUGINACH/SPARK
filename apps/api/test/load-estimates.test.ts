import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;
let customerId: string;
let projectId: string;
let otherProjectId: string;

const pad = (n: number) => String(n).padStart(2, "0");

/** A fictional office's meter file: hourly readings, 12 kW in working hours, 4 kW otherwise, 2 kW on Saturday. */
function meterCsv(fromIso: string, days: number): string {
  const rows = ['קוד ומספר מונה,סוג מונה,תאריך,שעת התחלה,צריכה (קוט"ש),הזרמה'];
  const start = new Date(`${fromIso}T12:00:00Z`);
  for (let d = 0; d < days; d++) {
    const date = new Date(start.getTime() + d * 86_400_000);
    const dow = date.getUTCDay();
    const label = `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`;
    for (let h = 0; h < 24; h++) {
      const kw = dow === 6 ? 2 : h >= 8 && h < 18 ? 12 : 4;
      rows.push(`01-1,צריכה,${label},${pad(h)}:00,${kw.toFixed(3)},`);
    }
  }
  return rows.join("\n");
}

/** A small office: 20 air conditioners and the lights, on working days only. */
const inventory = {
  name: "סקר מכשירים",
  data: {
    kind: "inventory",
    diversity: 0.8,
    devices: [
      {
        name: "מזגן",
        category: "hvac",
        watts: 1500,
        quantity: 20,
        dutyFactor: 0.6,
        schedule: { days: [0, 1, 2, 3, 4], fromHour: 8, toHour: 18, offOnHolyDays: true },
      },
      {
        name: "תאורה",
        category: "lighting",
        location: "קומה 1",
        watts: 40,
        quantity: 100,
        schedule: { days: [0, 1, 2, 3, 4], fromHour: 7, toHour: 19 },
      },
      {
        name: "שרתים",
        category: "office",
        horsepower: 1,
        quantity: 1,
        schedule: { days: [0, 1, 2, 3, 4, 5, 6], fromHour: 22, toHour: 22 },
      },
    ],
  },
};

const designWith = (estimateId: string) => ({
  name: "לפי הערכה",
  load: { kind: "estimate", estimateId },
  system: { kwp: 30 },
  metering: "selfConsumptionSurplus",
  capexExVat: { pv: 90_000 },
  connectionRequestDate: "2026-06-01",
  firstYear: 2027,
});

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
  customerId = (await owner("POST", "/v1/customers", customer("משרד בדוי"))).json().id;
  projectId = (await owner("POST", "/v1/projects", { customerId, title: "גג משרדים" })).json().id;
  otherProjectId = (await owner("POST", "/v1/projects", { customerId, title: "פרויקט אחר" })).json().id;
});
afterAll(async () => env.close());

describe("consumption estimates (DAT-05, DAT-06)", () => {
  let inventoryId: string;

  it("checks an inventory: the power in watts or horsepower, and hours that are not empty", async () => {
    // the server line runs 22 → 22: no hours
    const bad = await owner("POST", `/v1/projects/${projectId}/load-estimates`, inventory);
    expect(bad.statusCode).toBe(400);
    const both = structuredClone(inventory);
    both.data.devices[2]!.schedule.toHour = 6;
    (both.data.devices[0] as Record<string, unknown>).horsepower = 2;
    expect((await owner("POST", `/v1/projects/${projectId}/load-estimates`, both)).statusCode).toBe(400);
  });

  it("saves an inventory, and a design made from it is an estimate", async () => {
    const good = structuredClone(inventory);
    good.data.devices[2]!.schedule.toHour = 6; // overnight
    const r = await owner("POST", `/v1/projects/${projectId}/load-estimates`, good);
    expect(r.statusCode).toBe(201);
    inventoryId = r.json().id;
    expect(r.json()).toMatchObject({ kind: "inventory", origin: "staff", projectId });
    expect(r.json().data.devices[1]).toMatchObject({ dutyFactor: 1, category: "lighting" });

    const d = await owner("POST", `/v1/projects/${projectId}/designs`, designWith(inventoryId));
    expect(d.statusCode).toBe(201);
    expect(d.json().summary.estimate).toBe(true);
    const full = (await owner("GET", `/v1/designs/${d.json().id}`)).json();
    expect(full.result.assumptions.map((a: { code: string }) => a.code)).toContain("LOAD_INVENTORY");

    // the design keeps its estimate as it was: no change, no deletion
    const put = await owner("PUT", `/v1/load-estimates/${inventoryId}`, { ...good, name: "אחר" });
    expect(put.statusCode).toBe(409);
    expect(put.json().error.code).toBe("ESTIMATE_IN_USE");
    expect((await owner("DELETE", `/v1/load-estimates/${inventoryId}`)).statusCode).toBe(409);
    // and an estimate belongs to its own project
    const elsewhere = await owner("POST", `/v1/projects/${otherProjectId}/designs`, designWith(inventoryId));
    expect(elsewhere.statusCode).toBe(400);
    expect(elsewhere.json().error.code).toBe("INVALID_LOAD_ESTIMATE");
  });

  it("takes devices that run in Hebrew-date ranges (POR-03)", async () => {
    const r = await owner("POST", `/v1/projects/${otherProjectId}/load-estimates`, {
      name: "מטבח לפי זמנים",
      data: {
        kind: "inventory",
        devices: [
          {
            name: "מטבח",
            watts: 6000,
            quantity: 1,
            schedule: {
              days: [0, 1, 2, 3, 4],
              fromHour: 11,
              toHour: 14,
              hebrewRanges: [{ from: { month: 8, day: 1 }, to: { month: 1, day: 1 } }],
            },
          },
        ],
      },
    });
    expect(r.statusCode).toBe(201);
    const cmp = (await owner("GET", `/v1/projects/${otherProjectId}/load-sources`)).json();
    const months = cmp.sources[0].monthlyKwh as number[];
    // nothing in the summer months, something in the winter
    expect(months[6]).toBe(0);
    expect(months[0]).toBeGreaterThan(0);
    const bad = await owner("POST", `/v1/projects/${otherProjectId}/load-estimates`, {
      name: "x",
      data: {
        kind: "inventory",
        devices: [
          {
            name: "x",
            watts: 1,
            quantity: 1,
            schedule: {
              days: [0],
              fromHour: 1,
              toHour: 2,
              hebrewRanges: [{ from: { month: 14, day: 1 }, to: { month: 1, day: 1 } }],
            },
          },
        ],
      },
    });
    expect(bad.statusCode).toBe(400);
  });

  it("compares the meter, the inventory and the bills, and flags the ones that disagree (E-07)", async () => {
    const meter = await owner("POST", `/v1/projects/${projectId}/load-profiles`, {
      name: "מונה ראשי",
      csv: meterCsv("2025-10-01", 365),
    });
    expect(meter.statusCode).toBe(201);
    const meterKwh = meter.json().totalKwh as number;
    // bimonthly bills that add up to about the meter's year
    const periods = [
      [1, 2],
      [3, 4],
      [5, 6],
      [7, 8],
      [9, 10],
      [11, 12],
    ].map((months) => ({ months, kwh: Math.round(meterKwh / 6) }));
    const bills = await owner("POST", `/v1/projects/${projectId}/load-estimates`, {
      name: "חשבונות דו-חודשיים",
      data: { kind: "bills", propertyType: "office", periods },
    });
    expect(bills.statusCode).toBe(201);
    // the same month on two bills is refused
    const overlap = await owner("POST", `/v1/projects/${projectId}/load-estimates`, {
      name: "כפול",
      data: { kind: "bills", propertyType: "office", periods: [periods[0], { months: [2], kwh: 10 }] },
    });
    expect(overlap.statusCode).toBe(400);

    const cmp = (await owner("GET", `/v1/projects/${projectId}/load-sources`)).json();
    expect(cmp.primaryId).toBe(meter.json().id);
    const byType = Object.fromEntries(cmp.sources.map((s: { type: string }) => [s.type, s]));
    expect(byType.meter.ratioToPrimary).toBe(1);
    expect(byType.meter.annualKwh).toBeCloseTo(meterKwh, -2);
    expect(byType.bills.ratioToPrimary).toBeCloseTo(1, 1);
    expect(byType.bills.disagrees).toBe(false);
    expect(byType.bills.monthlyKwh).toHaveLength(12);
    expect(byType.meter.weekdayHourly[10]).toBeCloseTo(12, 0);
    expect(byType.meter.saturdayHourly[10]).toBeCloseTo(2, 0);
    // the inventory is far from the meter: flagged
    expect(byType.inventory.disagrees).toBe(true);
    expect(byType.inventory.monthlyKwh.every((v: number | null) => v !== null && v > 0)).toBe(true);
  });

  it("keeps estimates within the company, and erases them with the customer's data (H-04)", async () => {
    const other = await env.as("owner-b", env.tenantB);
    expect((await other("GET", `/v1/load-estimates/${inventoryId}`)).statusCode).toBe(404);
    expect((await other("GET", `/v1/projects/${projectId}/load-sources`)).statusCode).toBe(404);

    const personal = await owner("GET", `/v1/customers/${customerId}/personal-data`);
    expect(personal.statusCode).toBe(200);
    expect(JSON.parse(personal.body).consumptionEstimates.length).toBeGreaterThanOrEqual(2);

    const erased = await owner("POST", `/v1/customers/${customerId}/erase`, { confirm: true });
    expect(erased.statusCode).toBe(200);
    expect((await owner("GET", `/v1/load-estimates/${inventoryId}`)).statusCode).toBe(404);
  });
});
