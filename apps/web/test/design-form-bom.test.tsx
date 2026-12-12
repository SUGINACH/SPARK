import type { CatalogItemDto } from "@spark/api-client";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DesignForm, type DesignCatalog } from "../src/pages/design-form";
import { renderWithApp } from "./render";

afterEach(cleanup);

const LIST = "00000000-0000-4000-8000-0000000000d1";
const item = (n: number, over: Partial<CatalogItemDto>): CatalogItemDto => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  category: "addon",
  manufacturer: "יצרן בדוי",
  model: `M${n}`,
  sku: null,
  unit: "unit",
  capexGroup: "other",
  specs: {},
  rules: {},
  active: true,
  imageId: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  price: { saleIls: 100 },
  ...over,
});
const PANEL = item(1, {
  category: "panel",
  capexGroup: "pv",
  model: "P-450",
  specs: { powerW: 450, lengthMm: 1722, widthMm: 1134, spacingM2: 0.6 },
  price: { saleIls: 420, costIls: 300 },
});
const INVERTER = item(2, {
  category: "inverter",
  capexGroup: "pv",
  model: "H-30",
  specs: { type: "grid", acKw: 30, mpptCount: 3, phases: 3, maxDcAcRatio: 1.2 },
  price: { saleIls: 30_000, costIls: 22_000 },
});
const INSTALL = item(3, {
  category: "installation",
  capexGroup: "pv",
  model: "התקנה",
  unit: "kwp",
  price: { saleIls: 600 },
});

function setup(costVisible = true) {
  const onSubmit = vi.fn(async () => undefined);
  const catalog: DesignCatalog = {
    items: [PANEL, INVERTER, INSTALL],
    costVisible,
    priceLists: [
      {
        id: LIST,
        name: "2026",
        validFrom: "2026-01-01",
        currency: "ILS",
        current: true,
        items: 3,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    priceListId: LIST,
    onPriceListChange: () => undefined,
  };
  renderWithApp(
    <DesignForm
      defaultName="חלופה 1"
      catalog={catalog}
      roofAreaM2={100}
      onSubmit={onSubmit}
      onCancel={() => undefined}
    />,
  );
  return { onSubmit, user: userEvent.setup() };
}

async function addItem(user: ReturnType<typeof userEvent.setup>, category: string, quantity?: string) {
  const add = screen.getByRole("group", { name: "הוספת פריט מהקטלוג" });
  await user.selectOptions(within(add).getByLabelText("קטגוריה"), category);
  if (quantity !== undefined) {
    const q = within(add).getByLabelText("כמות");
    await user.clear(q);
    await user.type(q, quantity);
  }
  await user.click(within(add).getByRole("button", { name: "הוספה" }));
}

describe("design form with a bill of quantities", () => {
  it("starts from the catalog, prices the lines live and takes the kWp from the panels", async () => {
    const { onSubmit, user } = setup();
    expect((screen.getByLabelText("כתב כמויות מהקטלוג") as HTMLInputElement).checked).toBe(true);
    await addItem(user, "panel", "60");
    await addItem(user, "inverter", "1");
    await addItem(user, "installation");
    // 60 × 450 W, and the installation follows it
    const kwp = screen.getByLabelText(/הספק פאנלים/) as HTMLInputElement;
    expect(kwp.value).toBe("27");
    expect(kwp.readOnly).toBe(true);
    expect(screen.getByText(/לפי הספק המערכת/)).toBeTruthy();
    await user.type(screen.getByLabelText(/הנחה באחוזים: .*P-450/), "5");
    await user.type(screen.getByLabelText("הנחה על הכול (%)"), "2");
    // 25,200 × 0.95 + 30,000 + 27 × 600 = 70,140 → 2% off on the whole
    const totals = screen.getByText('סה"כ לפני מע"מ').closest("div")!;
    expect(totals.textContent).toMatch(/68,737/);
    // the margin needs a cost on every line; the installation has none
    expect(screen.getByText(/שורות בלי עלות/)).toBeTruthy();
    // 60 panels need about 135 m², more than the roof's 100 m²
    expect(screen.getByText(/הפאנלים צריכים/)).toBeTruthy();

    await user.type(screen.getByLabelText(/צריכה שנתית/), "60000");
    await user.selectOptions(screen.getByLabelText("סוג הנכס"), "office");
    await user.click(screen.getByRole("button", { name: "חישוב ושמירה" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const sent = (onSubmit.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(sent).not.toHaveProperty("capexExVat");
    expect(sent).toMatchObject({
      system: { kwp: 27, batteryKwh: 0 },
      bom: {
        priceListId: LIST,
        discountPct: 0.02,
        lines: [
          { kind: "item", itemId: PANEL.id, quantity: 60, discountPct: 0.05 },
          { kind: "item", itemId: INVERTER.id, quantity: 1, discountPct: 0 },
          { kind: "item", itemId: INSTALL.id, discountPct: 0 },
        ],
      },
    });
  });

  it("adds a line written for the design, and removes lines", async () => {
    const { user } = setup(false);
    await user.click(screen.getByRole("button", { name: "שורה חופשית" }));
    const custom = screen.getByRole("group", { name: "שורה חופשית" });
    await user.type(within(custom).getByLabelText("תיאור"), "מנוף");
    await user.clear(within(custom).getByLabelText("כמות"));
    await user.type(within(custom).getByLabelText("כמות"), "2");
    await user.type(within(custom).getByLabelText(/מחיר ליחידה/), "1250");
    // no cost field without permission to see costs
    expect(within(custom).queryByLabelText(/עלות ליחידה/)).toBeNull();
    await user.click(within(custom).getByRole("button", { name: "הוספת השורה" }));
    const table = screen.getByRole("region", { name: "טבלה: כתב כמויות" });
    expect(within(table).getByText("מנוף")).toBeTruthy();
    expect(within(table).queryByText("עלות")).toBeNull();
    expect(screen.getByText('סה"כ לפני מע"מ').closest("div")!.textContent).toMatch(/2,500/);
    await user.click(within(table).getByRole("button", { name: /הסרה מכתב הכמויות: .*מנוף/ }));
    expect(screen.getByText(/כתב הכמויות ריק/)).toBeTruthy();
  });

  it("refuses to evaluate without lines or with a line it cannot price", async () => {
    const { onSubmit, user } = setup();
    await user.type(screen.getByLabelText(/צריכה שנתית/), "60000");
    await user.selectOptions(screen.getByLabelText("סוג הנכס"), "office");
    await user.click(screen.getByRole("button", { name: "חישוב ושמירה" }));
    expect(screen.getByText("יש להוסיף לפחות שורה אחת לכתב הכמויות.")).toBeTruthy();
    await addItem(user, "panel", "10");
    await user.clear(screen.getByLabelText(/כמות: .*P-450/));
    await user.click(screen.getByRole("button", { name: "חישוב ושמירה" }));
    expect(screen.getByText("חסרה כמות.")).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("suggests combinations from the catalog and puts the chosen one in the bill of quantities", async () => {
    const { user } = setup();
    await addItem(user, "installation");
    await user.click(screen.getByRole("button", { name: "הצעת שילובים" }));
    const panel = screen.getByRole("group", { name: "הצעת שילובים מהקטלוג" });
    // the site's roof is filled in; 100 m² hold 44 panels of 2.25 m²
    expect((within(panel).getByLabelText(/שטח גג/) as HTMLInputElement).value).toBe("100");
    await user.type(within(panel).getByLabelText(/הספק סולארי/), "18");
    await user.click(within(panel).getByRole("button", { name: "חיפוש שילובים" }));
    expect(within(panel).getByText(/נמצאו/)).toBeTruthy();
    // 18 kWp: 40 panels of 450 W; the 30 kW inverter allows 1.2, so one is enough
    const table = within(panel).getByRole("region", { name: "טבלה: הצעת שילובים מהקטלוג" });
    expect(within(table).getAllByText(/P-450/).length).toBeGreaterThan(0);
    await user.click(within(table).getByRole("button", { name: /^שימוש בשילוב \D*1\D*$/ }));
    const kwp = screen.getByLabelText(/הספק פאנלים/) as HTMLInputElement;
    expect(kwp.value).toBe("18");
    const bom = screen.getByRole("region", { name: "טבלה: כתב כמויות" });
    expect((within(bom).getByLabelText(/כמות: .*P-450/) as HTMLInputElement).value).toBe("40");
    expect((within(bom).getByLabelText(/כמות: .*H-30/) as HTMLInputElement).value).toBe("1");
    // the installation line stays, and now follows 18 kWp
    expect(within(bom).getByText(/לפי הספק המערכת/).textContent).toMatch(/18/);
    expect(screen.getByText(/השילוב נכנס לכתב הכמויות/)).toBeTruthy();
  });

  it("can switch to amounts typed by hand", async () => {
    const { onSubmit, user } = setup();
    await user.click(screen.getByLabelText("סכומים ידניים"));
    await user.type(screen.getByLabelText(/צריכה שנתית/), "60000");
    await user.selectOptions(screen.getByLabelText("סוג הנכס"), "office");
    await user.type(screen.getByLabelText(/הספק פאנלים/), "20");
    await user.type(screen.getByLabelText(/עלות המערכת הסולארית/), "60000");
    await user.click(screen.getByRole("button", { name: "חישוב ושמירה" }));
    const sent = (onSubmit.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(sent).toMatchObject({ system: { kwp: 20 }, capexExVat: { pv: 60_000 } });
    expect(sent).not.toHaveProperty("bom");
  });
});
