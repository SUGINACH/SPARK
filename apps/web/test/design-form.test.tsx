import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DesignForm } from "../src/pages/design-form";
import { renderWithApp } from "./render";

afterEach(cleanup);

function setup() {
  const onSubmit = vi.fn(async () => undefined);
  renderWithApp(<DesignForm defaultName="חלופה 1" onSubmit={onSubmit} onCancel={() => undefined} />);
  return { onSubmit, user: userEvent.setup() };
}

describe("design form", () => {
  it("asks for the consumption, the property type and the cost before evaluating", async () => {
    const { onSubmit, user } = setup();
    await user.click(screen.getByRole("button", { name: "חישוב ושמירה" }));
    expect(screen.getAllByText("שדה חובה").length).toBeGreaterThanOrEqual(3);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows storage fields only with a battery, and sends shares as fractions", async () => {
    const { onSubmit, user } = setup();
    expect(screen.queryByLabelText(/עלות האגירה/)).toBeNull();
    await user.type(screen.getByLabelText(/צריכה שנתית/), "150,000");
    await user.selectOptions(screen.getByLabelText("סוג הנכס"), "yeshiva_dormitory");
    await user.type(screen.getByLabelText(/הספק פאנלים/), "100");
    await user.clear(screen.getByLabelText(/קיבולת אגירה/));
    await user.type(screen.getByLabelText(/קיבולת אגירה/), "200");
    await user.type(screen.getByLabelText(/עלות המערכת הסולארית/), "260000");
    await user.type(screen.getByLabelText(/עלות האגירה/), "300000");
    await user.click(screen.getByLabelText("שמירת הסוללה טעונה לשבת וחג"));
    await user.click(screen.getByLabelText("מימון בהלוואה"));
    await user.type(screen.getByLabelText(/חלק ממומן/), "70");
    await user.type(screen.getByLabelText(/ריבית שנתית/), "5.5");
    await user.type(screen.getByLabelText(/שנות הלוואה/), "10");
    await user.click(screen.getByRole("button", { name: "חישוב ושמירה" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "חלופה 1",
        load: { kind: "annual", annualKwh: 150_000, propertyType: "yeshiva_dormitory" },
        system: { kwp: 100, batteryKwh: 200 },
        holyBackup: true,
        capexExVat: { pv: 260_000, storage: 300_000, other: 0 },
        loan: { fraction: 0.7, rate: 0.055, years: 10 },
      }),
    );
  });

  it("sends no storage cost or Shabbat reserve once the battery is removed from a copied design", async () => {
    const onSubmit = vi.fn(async () => undefined);
    renderWithApp(
      <DesignForm
        defaultName="חלופה 1 (2)"
        initial={{
          name: "חלופה 1",
          load: { kind: "annual", annualKwh: 150_000, propertyType: "yeshiva_dormitory" },
          system: { kwp: 100, batteryKwh: 200 },
          metering: "selfConsumptionSurplus",
          holyBackup: true,
          urbanPremium: false,
          capexExVat: { pv: 260_000, storage: 300_000, other: 0 },
          loan: null,
        }}
        onSubmit={onSubmit}
        onCancel={() => undefined}
      />,
    );
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText(/קיבולת אגירה/));
    await user.type(screen.getByLabelText(/קיבולת אגירה/), "0");
    expect(screen.queryByLabelText(/עלות האגירה/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "חישוב ושמירה" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        system: { kwp: 100, batteryKwh: 0 },
        holyBackup: false,
        capexExVat: { pv: 260_000, storage: 0, other: 0 },
      }),
    );
  });
});
