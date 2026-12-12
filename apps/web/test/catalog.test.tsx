import type { CatalogPage as Page } from "@spark/api-client";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CatalogPage } from "../src/pages/catalog";
import { renderWithApp, signedIn, stubApi } from "./render";

beforeEach(signedIn);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const list = {
  id: "00000000-0000-4000-8000-0000000000d1",
  name: "מחירון 2026",
  validFrom: "2026-01-01",
  currency: "ILS",
  current: true,
  items: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
};

const page = (costVisible: boolean): Page => ({
  priceList: list,
  costVisible,
  items: [
    {
      id: "00000000-0000-4000-8000-0000000000e1",
      category: "panel",
      manufacturer: "יצרן בדוי",
      model: "P-450",
      sku: "PNL-450",
      unit: "unit",
      capexGroup: "pv",
      specs: { powerW: 450, lengthMm: 1722, widthMm: 1134, spacingM2: 0.6 },
      rules: {},
      active: true,
      footprintM2: 2.2527,
      imageId: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      price: costVisible
        ? { saleIls: 520, costIls: 380, marginShare: 140 / 520, supplier: "ספק" }
        : { saleIls: 520 },
    },
  ],
});

const me = (roles: string[], permissions: string[]) => ({
  userId: "u",
  tenantId: "t",
  roles,
  permissions,
});

function stubCatalog(opts: { write: boolean; cost: boolean }) {
  return stubApi((c) => {
    if (c.url === "/api/v1/me")
      return {
        body: me(opts.write ? ["engineer"] : ["sales"], [
          "catalog:read",
          ...(opts.write ? ["catalog:write", "catalog:cost"] : []),
        ]),
      };
    if (c.url === "/api/v1/catalog/price-lists") return { body: { items: [list] } };
    if (c.method === "POST" && c.url === "/api/v1/catalog/items")
      return { status: 201, body: { ...page(true).items[0], id: "new" } };
    return { body: page(opts.cost) };
  });
}

describe("catalog page", () => {
  it("lists items with sale price, cost and margin for those who may see them", async () => {
    stubCatalog({ write: true, cost: true });
    renderWithApp(<CatalogPage />);
    const table = await screen.findByRole("region", { name: "טבלה: קטלוג ומחירון" });
    const row = within(table).getAllByRole("row")[1]!;
    expect(within(row).getByRole("rowheader").textContent).toContain("יצרן בדוי P-450");
    expect(row.textContent).toContain("450");
    expect(row.textContent).toMatch(/2\.25/);
    expect(row.textContent).toMatch(/26\.9%/);
    expect(within(row).getByRole("button", { name: "עריכה: יצרן בדוי P-450" })).toBeTruthy();
    expect(screen.getByLabelText("מחירון")).toBeTruthy();
  });

  it("shows sales people the sale price only, and no editing", async () => {
    stubCatalog({ write: false, cost: false });
    renderWithApp(<CatalogPage />);
    const table = await screen.findByRole("region", { name: "טבלה: קטלוג ומחירון" });
    expect(within(table).queryByText("מרווח")).toBeNull();
    expect(within(table).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("button", { name: "פריט חדש" })).toBeNull();
    expect(screen.getByText("העלות והמרווח מוצגים רק לבעלים, למנהלים ולמהנדסים.")).toBeTruthy();
  });

  it("adds a battery with its specs as shares and its combination rules", async () => {
    const calls = stubCatalog({ write: true, cost: true });
    renderWithApp(<CatalogPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "פריט חדש" }));
    const dialog = screen.getByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText("קטגוריה"), "battery");
    await user.type(within(dialog).getByLabelText("יצרן"), "יצרן בדוי");
    await user.type(within(dialog).getByLabelText("דגם"), "B-15");
    await user.type(within(dialog).getByLabelText(/קיבולת נומינלית/), "15.4");
    await user.type(within(dialog).getByLabelText(/עומק פריקה/), "95");
    await user.type(within(dialog).getByLabelText("C-rate"), "0,5");
    await user.type(within(dialog).getByLabelText(/קבוצת התאמה/), "HV-A");
    await user.type(within(dialog).getByLabelText(/מקסימום יחידות לממיר/), "4");
    await user.click(within(dialog).getByLabelText("BMS כלול"));
    await user.click(within(dialog).getByRole("button", { name: "שמירה" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toMatchObject({
      category: "battery",
      manufacturer: "יצרן בדוי",
      model: "B-15",
      capexGroup: null,
      specs: { nominalKwh: 15.4, depthOfDischarge: 0.95, cRate: 0.5 },
      rules: { compatGroup: "HV-A", maxPerInverter: 4, bmsIncluded: true },
    });
  });

  it("refuses a panel without its power before sending anything", async () => {
    const calls = stubCatalog({ write: true, cost: true });
    renderWithApp(<CatalogPage />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "פריט חדש" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("יצרן"), "יצרן");
    await user.type(within(dialog).getByLabelText("דגם"), "P");
    await user.click(within(dialog).getByRole("button", { name: "שמירה" }));
    await within(dialog).findByText("יש שדות שצריך לתקן.");
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });
});
