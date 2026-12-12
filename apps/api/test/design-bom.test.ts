import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, customer, type Client, type TestEnv } from "./helpers";
import { b64, PNG_8x8 } from "./support/images";

let env: TestEnv;
let owner: Client;
let sales: Client;
let projectId: string;
const ids: Record<string, string> = {};
let listId: string;

const items = {
  panel: {
    category: "panel",
    manufacturer: "יצרן בדוי",
    model: "P-450",
    specs: {
      powerW: 450,
      lengthMm: 1722,
      widthMm: 1134,
      spacingM2: 0.6,
      degradationAnnual: 0.004,
      warrantyYears: 25,
    },
  },
  inverter: {
    category: "inverter",
    manufacturer: "יצרן בדוי",
    model: "H-30",
    specs: { type: "hybrid", acKw: 30, mpptCount: 3, maxDcAcRatio: 1.5, phases: 3, batteryGroups: ["HV-A"] },
  },
  battery: {
    category: "battery",
    manufacturer: "יצרן בדוי",
    model: "B-15",
    specs: { nominalKwh: 15.4, depthOfDischarge: 0.95, roundTripEfficiency: 0.9, cRate: 0.5 },
    rules: { maxParallel: 8, maxPerInverter: 4, compatGroup: "HV-A" },
  },
  installation: {
    category: "installation",
    manufacturer: "החברה",
    model: 'התקנה לקוו"ט',
    unit: "kwp",
    specs: {},
  },
  unpriced: { category: "addon", manufacturer: "החברה", model: "ללא מחיר", specs: {} },
};
const prices: Record<string, { saleIls: number; costIls?: number }> = {
  panel: { saleIls: 420, costIls: 300 },
  inverter: { saleIls: 30_000, costIls: 22_000 },
  battery: { saleIls: 18_000, costIls: 13_000 },
  installation: { saleIls: 600 },
};

const design = (bom: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
  name: "חלופה מכתב כמויות",
  load: { kind: "annual", annualKwh: 60_000, propertyType: "office" },
  system: { kwp: 1 },
  metering: "selfConsumptionSurplus",
  connectionRequestDate: "2026-06-01",
  firstYear: 2027,
  bom,
  ...over,
});

const fullBom = () => ({
  lines: [
    { kind: "item", itemId: ids.panel, quantity: 60, discountPct: 0.05 },
    { kind: "item", itemId: ids.inverter, quantity: 1 },
    { kind: "item", itemId: ids.battery, quantity: 2 },
    { kind: "item", itemId: ids.installation },
    {
      kind: "custom",
      description: "מנוף",
      capexGroup: "other",
      quantity: 1,
      unitPriceIls: 2_500,
      unitCostIls: 1_800,
    },
  ],
  discountPct: 0.03,
});

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
  sales = await env.as("sales-a", env.tenantA);
  for (const [k, body] of Object.entries(items)) {
    ids[k] = (await owner("POST", "/v1/catalog/items", body)).json().id;
  }
  listId = (await owner("POST", "/v1/catalog/price-lists", { name: "2026", validFrom: "2026-01-01" })).json()
    .id;
  for (const [k, p] of Object.entries(prices)) {
    expect((await owner("PUT", `/v1/catalog/price-lists/${listId}/prices/${ids[k]}`, p)).statusCode).toBe(
      200,
    );
  }
  const c = (
    await owner("POST", "/v1/customers", { ...customer("עסק בדוי"), kind: "business", vatReclaim: true })
  ).json();
  const site = (
    await owner("POST", `/v1/customers/${c.id}/sites`, {
      name: "גג",
      locality: "חיפה",
      roofAreaM2: 100,
      tariffPlan: { kind: "tou", voltage: "LV" },
    })
  ).json();
  projectId = (
    await owner("POST", "/v1/projects", { customerId: c.id, siteId: site.id, title: "פרויקט בדוי" })
  ).json().id;
});
afterAll(async () => env.close());

describe("designs with a bill of quantities", () => {
  let designId: string;

  it("prices the lines, takes the system from them and evaluates it with the catalog's data", async () => {
    const r = await owner("POST", `/v1/projects/${projectId}/designs`, design(fullBom()));
    expect(r.statusCode).toBe(201);
    designId = r.json().id;
    const d = (await owner("GET", `/v1/designs/${designId}`)).json();
    // 60 × 450 W and 2 × 15.4 kWh, whatever the form sent
    expect(d.input.system).toMatchObject({ kwp: 27, batteryKwh: 30.8 });
    const p = d.bom.priced;
    expect(p.lines.map((l: { listIls: number }) => l.listIls)).toEqual([
      25_200, 30_000, 36_000, 16_200, 2_500,
    ]);
    expect(p.linesNetIls).toBe(23_940 + 30_000 + 36_000 + 16_200 + 2_500);
    expect(p.byGroup).toEqual({
      pv: Math.round((23_940 + 30_000 + 16_200) * 0.97 * 100) / 100,
      storage: 36_000 * 0.97,
      other: 2_500 * 0.97,
    });
    expect(d.input.capexExVat).toEqual(p.byGroup);
    // the customer reclaims VAT, so the investment is the price before VAT
    expect(d.summary.investmentIls).toBeCloseTo(p.netIls, 2);
    expect(d.bom.priceList).toMatchObject({ id: listId, name: "2026", validFrom: "2026-01-01" });
    // the installation has no cost, so there is no margin
    expect(d.bom.costVisible).toBe(true);
    expect(p.costIls).toBe(18_000 + 22_000 + 26_000 + 1_800);
    expect(p.linesWithoutCost).toBe(1);
    expect(p.marginIls).toBeNull();
    // 60 panels need 60 × (1.722 × 1.134 + 0.3) m², more than the site's roof
    expect(d.bom.checks).toEqual([{ code: "ROOF_AREA", params: { needed: 135.2, available: 100 } }]);
    const codes = d.result.assumptions.map((a: { code: string }) => a.code);
    expect(codes).toEqual(
      expect.arrayContaining(["BATTERY_FROM_CATALOG", "BATTERY_POWER", "PANELS_FROM_CATALOG"]),
    );
    // the batteries charge at 0.5 C (15.4 kW), below the hybrid inverter's 30 kW
    expect(d.result.assumptions.find((a: { code: string }) => a.code === "BATTERY_POWER").params).toEqual({
      kw: 15.4,
    });
    const log = (await owner("GET", `/v1/audit?entity=design`)).json();
    expect(log.items[0].changes.bomNetIls).toEqual({ from: null, to: p.netIls });
  });

  it("shows cost and margin only to roles that may see them, and drops costs others type", async () => {
    const d = (await sales("GET", `/v1/designs/${designId}`)).json();
    expect(d.bom.costVisible).toBe(false);
    expect(d.bom.priced.costIls).toBeNull();
    expect(d.bom.priced.marginIls).toBeNull();
    expect(d.bom.priced.lines[0]).not.toHaveProperty("costIls");
    expect(d.bom.priced.lines[0]).not.toHaveProperty("unitCostIls");
    expect(d.input.bom.lines[4].unitCostIls).toBeNull();
    // no cost or margin anywhere in the answer
    const costs: [string, unknown][] = [];
    const walk = (x: unknown): void => {
      if (Array.isArray(x)) x.forEach(walk);
      else if (x && typeof x === "object") {
        for (const [k, v] of Object.entries(x)) {
          if (/^(unitCostIls|costIls|marginIls|marginShare)$/.test(k)) costs.push([k, v]);
          walk(v);
        }
      }
    };
    walk(d);
    expect(costs.filter(([, v]) => v !== null)).toEqual([]);

    const bySales = await sales("POST", `/v1/projects/${projectId}/designs`, design(fullBom()));
    expect(bySales.statusCode).toBe(201);
    const seen = (await owner("GET", `/v1/designs/${bySales.json().id}`)).json();
    expect(seen.input.bom.lines[4].unitCostIls).toBeNull();
    expect(seen.bom.priced.linesWithoutCost).toBe(2);
  });

  it("refuses lines it cannot price, and price lists it cannot find", async () => {
    const post = (bom: Record<string, unknown>) =>
      owner("POST", `/v1/projects/${projectId}/designs`, design(bom));
    const unpriced = await post({ lines: [{ kind: "item", itemId: ids.unpriced, quantity: 1 }] });
    expect(unpriced.statusCode).toBe(400);
    expect(unpriced.json().error).toMatchObject({
      code: "BOM_INVALID",
      details: { problems: [{ line: 0, code: "NO_PRICE" }] },
    });
    const other = await env.as("owner-b", env.tenantB);
    const foreign = (await other("POST", "/v1/catalog/items", { ...items.panel, model: "B-company" })).json()
      .id;
    const notMine = await post({ lines: [{ kind: "item", itemId: foreign, quantity: 1 }] });
    expect(notMine.json().error.details.problems).toEqual([{ line: 0, code: "ITEM_NOT_FOUND" }]);
    const noQuantity = await post({ lines: [{ kind: "item", itemId: ids.panel }] });
    expect(noQuantity.json().error.details.problems).toEqual([{ line: 0, code: "QUANTITY_REQUIRED" }]);
    const missingList = await post({
      priceListId: "00000000-0000-4000-8000-000000000000",
      lines: [{ kind: "item", itemId: ids.panel, quantity: 1 }],
    });
    expect(missingList.json().error.code).toBe("BOM_PRICE_LIST_NOT_FOUND");
    // a design needs the investment one way or the other
    const neither = await owner(
      "POST",
      `/v1/projects/${projectId}/designs`,
      design(null as never, { bom: undefined }),
    );
    expect(neither.statusCode).toBe(400);
  });

  it("lists the main components in the proposal, and counts the lines' discounts toward approval", async () => {
    const r = await sales("POST", `/v1/projects/${projectId}/proposals`, { designId });
    expect(r.statusCode).toBe(201);
    const p = r.json();
    // the panels' 5% and the 3% on the whole: no proposal discount, yet the price is below the list
    const priced = (await owner("GET", `/v1/designs/${designId}`)).json().bom.priced;
    expect(p.current.effectiveDiscountPct).toBeCloseTo(1 - priced.netIls / priced.listIls, 6);
    expect(p.current.pricing.netExVat).toBeCloseTo(priced.netIls, 2);
    const doc = (await sales("GET", `/v1/proposals/${p.id}/versions/${p.current.id}/document`)).json();
    expect(doc.html).toContain("רכיבים עיקריים");
    expect(doc.html).toContain("<bdi>יצרן בדוי P-450</bdi>");
    const submitted = (await sales("POST", `/v1/proposals/${p.id}/submit`)).json();
    expect(submitted.current.status).toBe("pendingApproval");

    const plain = (
      await owner(
        "POST",
        `/v1/projects/${projectId}/designs`,
        design({
          lines: [
            { kind: "item", itemId: ids.panel, quantity: 40 },
            { kind: "item", itemId: ids.inverter, quantity: 1 },
          ],
        }),
      )
    ).json();
    const q = (await sales("POST", `/v1/projects/${projectId}/proposals`, { designId: plain.id })).json();
    expect(q.current.effectiveDiscountPct).toBe(0);
    expect((await sales("POST", `/v1/proposals/${q.id}/submit`)).json().current.status).toBe("approved");
  });

  it("shows the library's and the components' pictures, copied into the version (PRO-05)", async () => {
    const image = (
      await owner("POST", "/v1/images", {
        name: "התקנה לדוגמה",
        base64: b64(PNG_8x8),
        thumbnail: b64(PNG_8x8),
      })
    ).json();
    const put = await owner("PUT", `/v1/catalog/items/${ids.panel}`, { ...items.panel, imageId: image.id });
    expect(put.statusCode).toBe(200);
    const base = (
      await owner("POST", "/v1/proposal-templates", { copyFrom: "standard", name: "עם תמונות" })
    ).json().template;
    const copy = { id: base.id as string };
    const sections = [
      ...base.sections,
      { kind: "image", source: "library", imageId: image.id, caption: "מערכת אצל {{customer.name}}" },
      { kind: "image", source: "equipment", size: "half" },
    ];
    const missing = await owner("PUT", `/v1/proposal-templates/${copy.id}`, {
      name: "עם תמונות",
      accent: base.accent,
      sections: [
        ...sections,
        { kind: "image", source: "library", imageId: "00000000-0000-4000-8000-000000000000" },
      ],
    });
    expect(missing.json().error.code).toBe("IMAGE_NOT_FOUND");
    const unnamed = await owner("PUT", `/v1/proposal-templates/${copy.id}`, {
      name: "עם תמונות",
      accent: base.accent,
      sections: [...sections, { kind: "image", source: "library" }],
    });
    expect(unnamed.json().error).toMatchObject({ code: "IMAGE_REQUIRED", details: { sections: [10] } });
    const saved = await owner("PUT", `/v1/proposal-templates/${copy.id}`, {
      name: "עם תמונות",
      accent: base.accent,
      sections,
    });
    expect(saved.statusCode).toBe(200);

    const p = (
      await sales("POST", `/v1/projects/${projectId}/proposals`, { designId, templateId: copy.id })
    ).json();
    const doc = (await sales("GET", `/v1/proposals/${p.id}/versions/${p.current.id}/document`)).json();
    const pictures = doc.html.match(/<img src="data:image\/png;base64,[^"]+" alt="[^"]*">/g) as string[];
    expect(pictures.map((m) => m.replace(/base64,[^"]+/, "base64,…"))).toEqual([
      '<img src="data:image/png;base64,…" alt="התקנה לדוגמה">',
      '<img src="data:image/png;base64,…" alt="יצרן בדוי P-450">',
    ]);
    expect(doc.html).toContain("מערכת אצל");

    // the template still shows it, so the picture stays; the version would keep it either way
    const del = await owner("DELETE", `/v1/images/${image.id}`);
    expect(del.statusCode).toBe(409);
    expect(del.json().error).toMatchObject({ code: "IMAGE_IN_USE", details: { templates: ["עם תמונות"] } });
  });

  it("exports the bill of quantities, with cost and margin only for those who may see them", async () => {
    const sheetOf = async (c: Client) => {
      const r = await c("GET", `/v1/designs/${designId}/export.xlsx`);
      expect(r.statusCode).toBe(200);
      const files = unzipSync(new Uint8Array(r.rawPayload));
      const names = [...strFromU8(files["xl/workbook.xml"]!).matchAll(/<sheet name="([^"]+)"/g)].map(
        (m) => m[1],
      );
      expect(names[1]).toBe("כתב כמויות");
      return strFromU8(files["xl/worksheets/sheet2.xml"]!);
    };
    const full = await sheetOf(owner);
    expect(full).toContain("יצרן בדוי P-450");
    expect(full).toContain("מנוף");
    expect(full).toContain(">עלות<");
    expect(full).toContain("הפאנלים צריכים 135.2 מ&quot;ר");
    const limited = await sheetOf(sales);
    expect(limited).not.toContain(">עלות<");
    expect(limited).not.toContain(">מרווח<");
  });
});
