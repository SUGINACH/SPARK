import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, type Client, type TestEnv } from "./helpers";
import { b64, PNG_8x8 } from "./support/images";

/** The company's picture library (CAT-06). */
let env: TestEnv;
let owner: Client;
let sales: Client;
let other: Client;

beforeAll(async () => {
  env = await createTestEnv();
  owner = await env.as("owner-a", env.tenantA);
  sales = await env.as("sales-a", env.tenantA);
  other = await env.as("owner-b", env.tenantB);
});
afterAll(async () => env.close());

const panel = {
  category: "panel",
  manufacturer: "יצרן בדוי",
  model: "IMG-450",
  specs: {
    powerW: 450,
    lengthMm: 1900,
    widthMm: 1130,
    efficiency: 0.21,
    degradationPerYear: 0.004,
    warrantyYears: 25,
  },
};

describe("the picture library", () => {
  let imageId: string;

  it("keeps a picture with its preview, and serves both to the company only", async () => {
    const up = await owner("POST", "/v1/images", {
      name: "פאנל בדוי.png",
      base64: b64(PNG_8x8),
      thumbnail: b64(PNG_8x8),
    });
    expect(up.statusCode).toBe(201);
    expect(up.json()).toMatchObject({ name: "פאנל בדוי.png", contentType: "image/png", hasThumbnail: true });
    imageId = up.json().id;

    // everyone in the company sees the library; only those who edit the catalog add to it
    expect((await sales("GET", "/v1/images")).json().items.map((i: { id: string }) => i.id)).toEqual([
      imageId,
    ]);
    const content = await sales("GET", `/v1/images/${imageId}/content`);
    expect(content.statusCode).toBe(200);
    expect(content.headers["content-type"]).toBe("image/png");
    expect(content.headers["x-content-type-options"]).toBe("nosniff");
    expect(content.headers["content-security-policy"]).toContain("sandbox");
    expect(Buffer.from(content.rawPayload).equals(PNG_8x8)).toBe(true);
    expect((await sales("GET", `/v1/images/${imageId}/thumbnail`)).statusCode).toBe(200);
    expect((await sales("POST", "/v1/images", { name: "x.png", base64: b64(PNG_8x8) })).statusCode).toBe(403);

    expect((await other("GET", "/v1/images")).json().items).toEqual([]);
    expect((await other("GET", `/v1/images/${imageId}/content`)).statusCode).toBe(404);
  });

  it("takes only what a PDF can show, up to 1 MB", async () => {
    const pdf = await owner("POST", "/v1/images", { name: "a.pdf", base64: b64(Buffer.from("%PDF-1.7\n")) });
    expect(pdf.statusCode).toBe(415);
    expect(pdf.json().error.code).toBe("UNSUPPORTED_IMAGE_TYPE");
    const heic = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic"), Buffer.alloc(16)]);
    expect((await owner("POST", "/v1/images", { name: "a.heic", base64: b64(heic) })).statusCode).toBe(415);
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(1024 * 1024)]);
    const tooBig = await owner("POST", "/v1/images", { name: "big.jpg", base64: b64(big) });
    expect(tooBig.statusCode).toBe(413);
    expect(tooBig.json().error.code).toBe("IMAGE_TOO_LARGE");
  });

  it("gives a catalog item a picture, and only one of the company's", async () => {
    const item = await owner("POST", "/v1/catalog/items", { ...panel, imageId });
    expect(item.statusCode).toBe(201);
    expect(item.json().imageId).toBe(imageId);
    const foreign = (await other("POST", "/v1/images", { name: "b.png", base64: b64(PNG_8x8) })).json().id;
    const wrong = await owner("POST", "/v1/catalog/items", { ...panel, model: "IMG-2", imageId: foreign });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error).toMatchObject({ code: "IMAGE_NOT_FOUND", details: { missing: [foreign] } });
    // a copy keeps the picture; an update without the field leaves it (an Excel import knows no pictures)
    const copy = (await owner("POST", `/v1/catalog/items/${item.json().id}/duplicate`)).json();
    expect(copy.imageId).toBe(imageId);
    const kept = await owner("PUT", `/v1/catalog/items/${item.json().id}`, { ...panel, active: false });
    expect(kept.json().imageId).toBe(imageId);
    const cleared = await owner("PUT", `/v1/catalog/items/${item.json().id}`, { ...panel, imageId: null });
    expect(cleared.json().imageId).toBeNull();
  });

  it("renames and deletes; the items lose the picture, and the log says so", async () => {
    const renamed = await owner("PATCH", `/v1/images/${imageId}`, { name: "פאנל בדוי, חזית" });
    expect(renamed.json().name).toBe("פאנל בדוי, חזית");
    const gone = await owner("DELETE", `/v1/images/${imageId}`);
    expect(gone.statusCode).toBe(204);
    const items = (await owner("GET", "/v1/catalog/items?q=IMG")).json().items as {
      imageId: string | null;
    }[];
    expect(items.every((i) => i.imageId === null)).toBe(true);
    const log = (await owner("GET", `/v1/audit?entity=image&entityId=${imageId}`)).json().items;
    expect(log.map((e: { action: string }) => e.action)).toEqual(["delete", "update", "create"]);
    expect(log[0].changes).toMatchObject({ itemsWithout: { to: 1 } });
  });
});
