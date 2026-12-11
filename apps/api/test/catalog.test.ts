import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
});
afterAll(async () => env.close());

const panel = {
  category: "panel",
  manufacturer: "יצרן בדוי",
  model: "P-450",
  sku: "PNL-450",
  specs: {
    powerW: 450,
    lengthMm: 1722,
    widthMm: 1134,
    efficiency: 0.225,
    spacingM2: 0.6,
    degradationAnnual: 0.004,
    warrantyYears: 25,
  },
};
const inverter = {
  category: "inverter",
  manufacturer: "יצרן בדוי",
  model: "H-30",
  specs: {
    type: "hybrid",
    acKw: 30,
    dcMinV: 200,
    dcMaxV: 1000,
    mpptCount: 3,
    maxDcAcRatio: 1.5,
    phases: 3,
    batteryGroups: ["HV-A"],
  },
};
const battery = {
  category: "battery",
  manufacturer: "יצרן בדוי",
  model: "B-15",
  specs: {
    nominalKwh: 15.4,
    depthOfDischarge: 0.95,
    roundTripEfficiency: 0.9,
    cRate: 0.5,
    warrantyYears: 10,
    degradationAnnual: 0.02,
  },
  rules: { maxParallel: 8, maxPerInverter: 4, bmsIncluded: true, compatGroup: "HV-A" },
};

describe("catalog", () => {
  const ids: Record<string, string> = {};
  let list2026: string;

  it("adds items whose specs fit their category, and refuses the rest", async () => {
    for (const [k, body] of Object.entries({ panel, inverter, battery })) {
      const r = await owner("POST", "/v1/catalog/items", body);
      expect(r.statusCode, k).toBe(201);
      ids[k] = r.json().id;
    }
    const p = (await owner("GET", "/v1/catalog/items?category=panel")).json().items[0];
    expect(p.capexGroup).toBe("pv");
    // roof area per panel: its own area plus half the spacing it needs (CAT-04)
    expect(p.footprintM2).toBeCloseTo((1722 * 1134) / 1e6 + 0.3, 9);
    const b = (await owner("GET", "/v1/catalog/items?category=battery")).json().items[0];
    expect(b).toMatchObject({ capexGroup: "storage", rules: { compatGroup: "HV-A", maxPerInverter: 4 } });

    const service = await owner("POST", "/v1/catalog/items", {
      category: "service",
      manufacturer: "החברה",
      model: "תכנון והגשה",
      unit: "lumpSum",
      specs: { description: "תכנון, הגשה לחברת החשמל וליווי" },
    });
    expect(service.statusCode).toBe(201);
    expect(service.json().capexGroup).toBe("other");

    const noPower = await owner("POST", "/v1/catalog/items", {
      ...panel,
      model: "P-x",
      sku: null,
      specs: { lengthMm: 1, widthMm: 1 },
    });
    expect(noPower.statusCode).toBe(400);
    const badRange = await owner("POST", "/v1/catalog/items", {
      ...inverter,
      model: "H-x",
      specs: { ...inverter.specs, dcMinV: 900, dcMaxV: 300 },
    });
    expect(badRange.statusCode).toBe(400);
    expect((await owner("POST", "/v1/catalog/items", { ...panel, category: "spaceship" })).statusCode).toBe(
      400,
    );
    // the same manufacturer and model (whatever the case), or the same SKU, is the same item
    const dup = await owner("POST", "/v1/catalog/items", { ...panel, sku: null, model: "p-450" });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe("DUPLICATE_ITEM");
    expect((await owner("POST", "/v1/catalog/items", { ...panel, model: "P-455" })).json().error.code).toBe(
      "DUPLICATE_ITEM",
    );
  });

  it("keeps prices in dated versions, and shows cost only to those who may see it", async () => {
    const empty = (await owner("GET", "/v1/catalog/items")).json();
    expect(empty.priceList).toBeNull();
    const created = await owner("POST", "/v1/catalog/price-lists", {
      name: "מחירון 2026",
      validFrom: "2026-01-01",
    });
    expect(created.statusCode).toBe(201);
    list2026 = created.json().id;
    expect(created.json()).toMatchObject({ current: true, items: 0 });
    for (const [k, sale, cost] of [
      ["panel", 520, 380.123],
      ["inverter", 21_000, 16_500],
      ["battery", 18_000, 14_200],
    ] as const) {
      const r = await owner("PUT", `/v1/catalog/price-lists/${list2026}/prices/${ids[k]}`, {
        saleIls: sale,
        costIls: cost,
        supplier: "ספק בדוי",
      });
      expect(r.statusCode, k).toBe(200);
    }
    const items = (await owner("GET", "/v1/catalog/items")).json();
    expect(items.priceList).toMatchObject({ name: "מחירון 2026", current: true });
    const p = items.items.find((i: { id: string }) => i.id === ids.panel);
    // shekels to the agora, margin as a share of the sale price
    expect(p.price).toMatchObject({ saleIls: 520, costIls: 380.12, supplier: "ספק בדוי" });
    expect(p.price.marginShare).toBeCloseTo((520 - 380.12) / 520, 9);

    const sales = await env.as("sales-a", env.tenantA);
    const seen = (await sales("GET", "/v1/catalog/items")).json();
    expect(seen.costVisible).toBe(false);
    const sp = seen.items.find((i: { id: string }) => i.id === ids.panel).price;
    expect(sp).toEqual({ saleIls: 520 });
    const engineer = await env.as("engineer-a", env.tenantA);
    expect((await engineer("GET", "/v1/catalog/items")).json().costVisible).toBe(true);
    const viewer = await env.as("viewer-a", env.tenantA);
    expect((await viewer("GET", "/v1/catalog/items")).statusCode).toBe(200);
  });

  it("starts a new version from the prices in force, without touching the old one", async () => {
    const next = await owner("POST", "/v1/catalog/price-lists", {
      name: "מחירון עתידי",
      validFrom: "2099-01-01",
    });
    expect(next.json()).toMatchObject({ current: false, items: 3 });
    const id = next.json().id;
    await owner("PUT", `/v1/catalog/price-lists/${id}/prices/${ids.panel}`, { saleIls: 495, costIls: 360 });
    const future = (await owner("GET", `/v1/catalog/items?priceListId=${id}`)).json();
    expect(future.items.find((i: { id: string }) => i.id === ids.panel).price.saleIls).toBe(495);
    const now = (await owner("GET", "/v1/catalog/items")).json();
    expect(now.items.find((i: { id: string }) => i.id === ids.panel).price.saleIls).toBe(520);
    const lists = (await owner("GET", "/v1/catalog/price-lists")).json().items;
    expect(lists.map((l: { name: string; current: boolean }) => [l.name, l.current])).toEqual([
      ["מחירון עתידי", false],
      ["מחירון 2026", true],
    ]);
    const sameDay = await owner("POST", "/v1/catalog/price-lists", { name: "כפול", validFrom: "2099-01-01" });
    expect(sameDay.statusCode).toBe(409);
    expect(sameDay.json().error.code).toBe("DUPLICATE_PRICE_LIST_DATE");

    expect((await owner("DELETE", `/v1/catalog/price-lists/${id}/prices/${ids.battery}`)).statusCode).toBe(
      204,
    );
    expect((await owner("DELETE", `/v1/catalog/price-lists/${id}/prices/${ids.battery}`)).statusCode).toBe(
      404,
    );
    const log = (await owner("GET", `/v1/audit?entity=price`)).json();
    expect(log.items.length).toBeGreaterThanOrEqual(4);
  });

  it("copies an item with its prices, edits it within its category, and hides it when out of use", async () => {
    const copy = await owner("POST", `/v1/catalog/items/${ids.battery}/duplicate`);
    expect(copy.statusCode).toBe(201);
    expect(copy.json()).toMatchObject({ model: "B-15 (עותק)", sku: null, price: { saleIls: 18_000 } });
    const again = (await owner("POST", `/v1/catalog/items/${ids.battery}/duplicate`)).json();
    expect(again.model).toBe("B-15 (עותק 2)");
    const priced = (await owner("GET", "/v1/catalog/items?category=battery")).json().items;
    expect(priced.find((i: { id: string }) => i.id === copy.json().id).price.saleIls).toBe(18_000);

    const moved = await owner("PUT", `/v1/catalog/items/${copy.json().id}`, { ...panel, model: "x" });
    expect(moved.statusCode).toBe(400);
    expect(moved.json().error.code).toBe("CATEGORY_FIXED");
    const off = await owner("PUT", `/v1/catalog/items/${copy.json().id}`, {
      ...battery,
      model: "B-15 ישן",
      active: false,
    });
    expect(off.statusCode).toBe(200);
    // the answer carries the item's price today, as the list does
    expect(off.json().price).toMatchObject({ saleIls: 18_000 });
    const active = (await owner("GET", "/v1/catalog/items?category=battery")).json().items;
    expect(active.map((i: { id: string }) => i.id)).not.toContain(copy.json().id);
    const all = (await owner("GET", "/v1/catalog/items?category=battery&active=all")).json().items;
    expect(all.map((i: { id: string }) => i.id)).toContain(copy.json().id);
    expect(
      (await owner("GET", "/v1/catalog/items?q=pnl-4")).json().items.map((i: { model: string }) => i.model),
    ).toEqual(["P-450"]);
  });

  it("exports the catalog to Excel, with cost only for those who may see it", async () => {
    const r = await owner("GET", "/v1/catalog/export.xlsx");
    expect(r.statusCode).toBe(200);
    const files = unzipSync(new Uint8Array(r.rawPayload));
    const names = [...strFromU8(files["xl/workbook.xml"]!).matchAll(/<sheet name="([^"]+)"/g)].map(
      (m) => m[1],
    );
    // every category, those without items too: the workbook is also the import template
    expect(names.slice(0, 3)).toEqual(["פאנלים", "ממירים", "סוללות"]);
    expect(names).toHaveLength(9);
    expect(names.at(-1)).toBe("מחירונים");
    const panels = strFromU8(files["xl/worksheets/sheet1.xml"]!);
    expect(panels).toContain("P-450");
    expect(panels).toContain(">עלות (₪, לפני מע&quot;מ)<");
    expect(panels).toContain("<v>380.12</v>");
    const sales = await env.as("sales-a", env.tenantA);
    const s = await sales("GET", "/v1/catalog/export.xlsx");
    const sp = strFromU8(unzipSync(new Uint8Array(s.rawPayload))["xl/worksheets/sheet1.xml"]!);
    expect(sp).toContain("<v>520</v>");
    // neither the cost column nor any cost value reaches someone who may not see it
    expect(sp).not.toContain("עלות (₪");
    expect(sp).not.toContain("380.12");
    expect(sp).not.toContain("ספק בדוי");
  });

  it("lets owners, admins and engineers edit the catalog, and keeps companies apart", async () => {
    const sales = await env.as("sales-a", env.tenantA);
    expect((await sales("POST", "/v1/catalog/items", { ...panel, model: "S-1", sku: null })).statusCode).toBe(
      403,
    );
    expect(
      (await sales("PUT", `/v1/catalog/price-lists/${list2026}/prices/${ids.panel}`, { saleIls: 1 }))
        .statusCode,
    ).toBe(403);
    const engineer = await env.as("engineer-a", env.tenantA);
    expect(
      (await engineer("POST", "/v1/catalog/items", { ...panel, model: "E-1", sku: null })).statusCode,
    ).toBe(201);

    const b = await env.as("owner-b", env.tenantB);
    expect((await b("GET", "/v1/catalog/items")).json().items).toEqual([]);
    expect((await b("GET", "/v1/catalog/price-lists")).json().items).toEqual([]);
    expect(
      (await b("PUT", `/v1/catalog/price-lists/${list2026}/prices/${ids.panel}`, { saleIls: 1 })).statusCode,
    ).toBe(404);
    expect((await b("POST", `/v1/catalog/items/${ids.panel}/duplicate`)).statusCode).toBe(404);
    expect((await b("GET", `/v1/catalog/items?priceListId=${list2026}`)).statusCode).toBe(404);
  });
});
