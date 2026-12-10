import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, type Client, type TestEnv } from "./helpers";

let env: TestEnv;
let owner: Client;
let listId: string;
let panelId: string;

const panel = {
  category: "panel",
  manufacturer: "יצרן בדוי",
  model: "P-450",
  sku: "PNL-450",
  specs: { powerW: 450, lengthMm: 1722, widthMm: 1134, spacingM2: 0.4, efficiency: 0.215 },
};

/** The workbook the export gives, as base64. */
async function exported(c: Client, query = "") {
  const r = await c("GET", `/v1/catalog/export.xlsx${query}`);
  expect(r.statusCode).toBe(200);
  return new Uint8Array(r.rawPayload);
}
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

/** Replaces one sheet's XML in a workbook (the export writes inline strings). */
function withSheet(bytes: Uint8Array, n: number, edit: (xml: string) => string): Uint8Array {
  const files = unzipSync(bytes);
  const path = `xl/worksheets/sheet${n}.xml`;
  files[path] = strToU8(edit(strFromU8(files[path]!)));
  return zipSync(files);
}
const cellText = (ref: string, v: string) => `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
const cellNum = (ref: string, v: number) => `<c r="${ref}"><v>${v}</v></c>`;

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
  panelId = (await owner("POST", "/v1/catalog/items", panel)).json().id;
  listId = (await owner("POST", "/v1/catalog/price-lists", { name: "2026", validFrom: "2026-01-01" })).json()
    .id;
  await owner("PUT", `/v1/catalog/price-lists/${listId}/prices/${panelId}`, {
    saleIls: 420,
    costIls: 300,
    supplier: "ספק בדוי",
  });
});
afterAll(async () => env.close());

describe("catalog import (CAT-07)", () => {
  it("reads its own export back unchanged", async () => {
    const r = await owner("POST", "/v1/catalog/import", {
      file: b64(await exported(owner)),
      priceListId: listId,
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({
      applied: false,
      created: 0,
      updated: 0,
      unchanged: 1,
      prices: 0,
      issues: [],
    });
    expect(r.json().sheets[0]).toEqual({ name: "פאנלים", category: "panel", rows: 1 });
  });

  it("checks first, then adds and changes items and prices in one go", async () => {
    // the panel sheet: header on row 4; change the panel's price and add a second panel
    const file = withSheet(await exported(owner), 1, (xml) => {
      // the header row: label → column letter
      const C = new Map(
        [...xml.matchAll(/<c r="([A-Z]+)\d+" t="inlineStr"[^>]*><is><t[^>]*>([^<]*)<\/t><\/is><\/c>/g)].map(
          (m) => [m[2]!, m[1]!],
        ),
      );
      const at = (label: string) => C.get(label)!;
      const sale = at("מחיר מכירה (₪, לפני מע&quot;מ)");
      const added =
        `<row r="7">${cellText(`${at("יצרן")}7`, "יצרן בדוי")}${cellText(`${at("דגם")}7`, "P-500")}` +
        `${cellNum(`${at("הספק (וואט)")}7`, 500)}${cellNum(`${at("אורך (מ&quot;מ)")}7`, 1900)}` +
        `${cellNum(`${at("רוחב (מ&quot;מ)")}7`, 1134)}` +
        // typed as a percent without the format: 22 means 22%
        `${cellNum(`${at("יעילות (%)")}7`, 22)}${cellNum(`${sale}7`, 480)}</row>`;
      const changed = xml.replace(new RegExp(`(<c r="${sale}\\d+"[^>]*>)<v>420</v>`), "$1<v>430</v>");
      expect(changed).not.toBe(xml);
      return changed.replace("</sheetData>", `${added}</sheetData>`);
    });
    const check = (
      await owner("POST", "/v1/catalog/import", { file: b64(file), priceListId: listId })
    ).json();
    expect(check).toMatchObject({
      applied: false,
      created: 1,
      updated: 0,
      unchanged: 1,
      prices: 2,
      issues: [],
    });
    expect(check.lines.map((l: { action: string; name: string }) => `${l.action} ${l.name}`)).toEqual([
      "unchanged יצרן בדוי P-450",
      "create יצרן בדוי P-500",
    ]);
    // nothing written yet
    expect((await owner("GET", "/v1/catalog/items")).json().items).toHaveLength(1);

    const done = (
      await owner("POST", "/v1/catalog/import", { file: b64(file), priceListId: listId, apply: true })
    ).json();
    expect(done).toMatchObject({ applied: true, created: 1, prices: 2 });
    const items = (await owner("GET", `/v1/catalog/items?priceListId=${listId}`)).json().items;
    const p500 = items.find((i: { model: string }) => i.model === "P-500");
    expect(p500.specs).toMatchObject({ powerW: 500, efficiency: 0.22, spacingM2: 0 });
    expect(p500.price).toMatchObject({ saleIls: 480, costIls: null });
    const p450 = items.find((i: { model: string }) => i.model === "P-450");
    // the sale price changed; the cost and supplier stayed
    expect(p450.price).toMatchObject({ saleIls: 430, costIls: 300, supplier: "ספק בדוי" });
    expect(p450.specs.spacingM2).toBe(0.4);
    const log = (await owner("GET", "/v1/audit?entity=catalog")).json();
    expect(log.items[0]).toMatchObject({
      action: "import",
      changes: { created: { to: 1 }, prices: { to: 2 } },
    });
  });

  it("points at the cells it cannot read, and writes nothing while there are any", async () => {
    const file = withSheet(await exported(owner), 1, (xml) =>
      xml.replace(
        "</sheetData>",
        `<row r="9">${cellText("A9", "יצרן בדוי")}${cellText("B9", "P-600")}${cellText("H9", "גדול")}</row>` +
          `<row r="10">${cellText("A10", "יצרן בדוי")}</row></sheetData>`,
      ),
    );
    const check = (await owner("POST", "/v1/catalog/import", { file: b64(file) })).json();
    const issues = check.issues.map(
      (i: { row: number; column: string; code: string }) => `${i.row} ${i.column} ${i.code}`,
    );
    // column H is the length: text there is not a number, and the power is missing
    expect(issues).toContain('9 אורך (מ"מ) INVALID');
    expect(issues).toContain("9 הספק (וואט) REQUIRED");
    expect(issues).toContain("10 דגם REQUIRED");
    const refused = await owner("POST", "/v1/catalog/import", { file: b64(file), apply: true });
    expect(refused.statusCode).toBe(422);
    expect(refused.json().error.code).toBe("IMPORT_HAS_ISSUES");
  });

  it("keeps costs from those who may not see them, and is closed to them anyway", async () => {
    const sales = await env.as("sales-a", env.tenantA);
    expect((await sales("POST", "/v1/catalog/import", { file: b64(await exported(owner)) })).statusCode).toBe(
      403,
    );
    const engineer = await env.as("engineer-a", env.tenantA);
    const r = await engineer("POST", "/v1/catalog/import", {
      file: b64(await exported(owner)),
      priceListId: listId,
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().unchanged).toBe(2);
  });

  it("refuses what is not a workbook, and a price list of another company", async () => {
    const bad = await owner("POST", "/v1/catalog/import", {
      file: Buffer.from("a,b\n1,2").toString("base64"),
    });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.code).toBe("NOT_A_WORKBOOK");
    const other = await env.as("owner-b", env.tenantB);
    const theirs = (
      await other("POST", "/v1/catalog/price-lists", { name: "B", validFrom: "2026-01-01" })
    ).json().id;
    const r = await owner("POST", "/v1/catalog/import", {
      file: b64(await exported(owner)),
      priceListId: theirs,
    });
    expect(r.json().error.code).toBe("PRICE_LIST_NOT_FOUND");
  });
});
