import type { CatalogPage as Page, ImageDto } from "@spark/api-client";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pictureName } from "../src/pages/catalog-images";
import { CatalogPage } from "../src/pages/catalog";
import { renderWithApp, signedIn, stubApi, type Call } from "./render";

/** The picture library (CAT-06) and a catalog item's picture. */
beforeEach(signedIn);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const PICTURE: ImageDto = {
  id: "00000000-0000-4000-8000-0000000000f1",
  name: "פאנל בדוי, חזית",
  contentType: "image/png",
  sizeBytes: 48_000,
  hasThumbnail: true,
  createdAt: "2026-12-01T00:00:00.000Z",
};
const ITEM = "00000000-0000-4000-8000-0000000000e1";
const page = (imageId: string | null): Page => ({
  priceList: null,
  costVisible: true,
  items: [
    {
      id: ITEM,
      category: "panel",
      manufacturer: "יצרן בדוי",
      model: "P-450",
      sku: null,
      unit: "unit",
      capexGroup: "pv",
      specs: { powerW: 450, lengthMm: 1722, widthMm: 1134 },
      rules: {},
      active: true,
      footprintM2: 1.95,
      imageId,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      price: null,
    },
  ],
});

function stub(
  opts: {
    imageId?: string | null;
    answer?: (c: Call) => { status?: number; body: unknown } | undefined;
  } = {},
) {
  return stubApi((c) => {
    const o = opts.answer?.(c);
    if (o) return o;
    if (c.url === "/api/v1/me")
      return {
        body: {
          userId: "u",
          tenantId: "t",
          roles: ["engineer"],
          permissions: ["catalog:read", "catalog:write", "catalog:cost"],
        },
      };
    if (c.url === "/api/v1/catalog/price-lists") return { body: { items: [] } };
    if (c.url === "/api/v1/images" && c.method === "GET") return { body: { items: [PICTURE] } };
    if (c.url === "/api/v1/images" && c.method === "POST") {
      const body = c.body as { name: string };
      return {
        status: 201,
        body: { ...PICTURE, id: "00000000-0000-4000-8000-0000000000f2", name: body.name },
      };
    }
    if (c.url.startsWith("/api/v1/images/") && c.url.endsWith("/thumbnail")) return { body: "png" };
    if (c.url === "/api/v1/catalog/items" && c.method === "POST")
      return { status: 201, body: { ...page(null).items[0], id: "new" } };
    return { body: page(opts.imageId ?? null) };
  });
}

// the first bytes of a PNG: the browser sends a picture that already fits as it is
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);

describe("the picture library", () => {
  it("names a picture after its file", () => {
    expect(pictureName("פאנל בדוי.JPG")).toBe("פאנל בדוי");
    expect(pictureName("גג.מערבי.png")).toBe("גג.מערבי");
    expect(pictureName(".png")).toBe(".png");
  });

  it("shows the pictures with their previews and adds one as it is", async () => {
    const calls = stub();
    renderWithApp(<CatalogPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "ספריית התמונות" }));
    const dialog = screen.getByRole("dialog", { name: "ספריית התמונות" });
    const grid = await within(dialog).findByRole("list", { name: "ספריית התמונות" });
    expect(within(grid).getByText("פאנל בדוי, חזית")).toBeTruthy();
    expect(within(grid).getByText("47 KB")).toBeTruthy();
    await waitFor(() =>
      expect(calls.some((c) => c.url === `/api/v1/images/${PICTURE.id}/thumbnail`)).toBe(true),
    );

    await user.upload(
      within(dialog).getByLabelText("העלאת תמונה"),
      new File([PNG], "התקנה בדויה.png", { type: "image/png" }),
    );
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual({ name: "התקנה בדויה", base64: btoa(String.fromCharCode(...PNG)) });
    expect(await screen.findByText("התמונה התקנה בדויה נוספה לספרייה.")).toBeTruthy();
  });

  it("does not send a picture this browser cannot read", async () => {
    const calls = stub();
    renderWithApp(<CatalogPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "ספריית התמונות" }));
    const dialog = screen.getByRole("dialog", { name: "ספריית התמונות" });
    await user.upload(
      within(dialog).getByLabelText("העלאת תמונה"),
      new File([new Uint8Array(16)], "IMG_0001.heic", { type: "image/heic" }),
    );
    expect(await within(dialog).findByText(/הדפדפן לא הצליח לקרוא את התמונה/)).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("asks before deleting, and names the templates that keep a picture", async () => {
    const calls = stub({
      answer: (c) =>
        c.method === "DELETE"
          ? {
              status: 409,
              body: {
                error: {
                  code: "IMAGE_IN_USE",
                  message: "in use",
                  details: { templates: ["תבנית בדויה"] },
                },
              },
            }
          : undefined,
    });
    renderWithApp(<CatalogPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "ספריית התמונות" }));
    const dialog = screen.getByRole("dialog", { name: "ספריית התמונות" });
    await user.click(await within(dialog).findByRole("button", { name: "מחיקה: פאנל בדוי, חזית" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    const confirm = within(dialog).getByRole("group", { name: "מחיקה: פאנל בדוי, חזית" });
    expect(within(confirm).getByText(/יישארו בלי תמונה/)).toBeTruthy();
    await user.click(within(confirm).getByRole("button", { name: "מחיקה" }));
    expect(await within(dialog).findByText(/תבנית הצעה מציגה את התמונה/)).toBeTruthy();
    expect(within(dialog).getByText("התבניות שמציגות אותה: תבנית בדויה")).toBeTruthy();
  });
});

describe("a catalog item's picture", () => {
  it("shows it in the list", async () => {
    const calls = stub({ imageId: PICTURE.id });
    renderWithApp(<CatalogPage />);
    const table = await screen.findByRole("region", { name: "טבלה: קטלוג ומחירון" });
    await waitFor(() => expect(table.querySelector("img.image-thumb")).not.toBeNull());
    expect(calls.some((c) => c.url === `/api/v1/images/${PICTURE.id}/thumbnail`)).toBe(true);
  });

  it("is chosen from the library and sent with the item", async () => {
    const calls = stub();
    renderWithApp(<CatalogPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "פריט חדש" }));
    const dialog = screen.getByRole("dialog", { name: "פריט חדש" });
    await user.type(within(dialog).getByLabelText("יצרן"), "יצרן בדוי");
    await user.type(within(dialog).getByLabelText("דגם"), "P-450");
    await user.type(within(dialog).getByLabelText(/הספק/), "450");
    await user.type(within(dialog).getByLabelText(/אורך/), "1722");
    await user.type(within(dialog).getByLabelText(/רוחב/), "1134");
    const picture = within(dialog).getByRole("group", { name: "תמונת הפריט" });
    expect(within(picture).getByText("לפריט אין תמונה.")).toBeTruthy();
    await user.click(within(picture).getByRole("button", { name: "בחירת תמונה" }));
    await user.click(await within(picture).findByRole("button", { name: "בחירת התמונה פאנל בדוי, חזית" }));
    expect(within(picture).getByText("פאנל בדוי, חזית")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "שמירה" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({ imageId: PICTURE.id });
  });
});
