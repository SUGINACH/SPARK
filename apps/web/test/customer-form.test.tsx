import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CustomerForm } from "../src/pages/customer-form";
import { renderWithApp } from "./render";

afterEach(cleanup);

function setup() {
  const onSubmit = vi.fn(async () => undefined);
  renderWithApp(<CustomerForm submitLabel="יצירה" onSubmit={onSubmit} onCancel={() => undefined} />);
  return { onSubmit, user: userEvent.setup() };
}

describe("customer form", () => {
  it("requires a name and does not submit without one", async () => {
    const { onSubmit, user } = setup();
    await user.click(screen.getByRole("button", { name: "יצירה" }));
    expect(screen.getByText("שדה חובה")).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("explains an invalid e-mail address in Hebrew", async () => {
    const { onSubmit, user } = setup();
    await user.type(screen.getByLabelText("שם", { exact: true }), "לקוח בדוי");
    await user.type(screen.getByLabelText(/דוא"ל/), "not-an-address");
    await user.click(screen.getByRole("button", { name: "יצירה" }));
    expect(screen.getByText('כתובת דוא"ל לא תקינה.')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("sets the VAT default from the customer type", async () => {
    const { user } = setup();
    const vat = screen.getByLabelText('הלקוח מקזז מע"מ') as HTMLInputElement;
    expect(vat.checked).toBe(true);
    await user.selectOptions(screen.getByLabelText("סוג לקוח"), "individual");
    expect(vat.checked).toBe(false);
    await user.selectOptions(screen.getByLabelText("סוג לקוח"), "business");
    expect(vat.checked).toBe(true);
  });

  it("submits empty optional fields as null", async () => {
    const { onSubmit, user } = setup();
    await user.type(screen.getByLabelText("שם", { exact: true }), "מוסד בדוי");
    await user.selectOptions(screen.getByLabelText("סוג לקוח"), "nonProfit");
    await user.click(screen.getByRole("button", { name: "יצירה" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "nonProfit",
        name: "מוסד בדוי",
        vatReclaim: false,
        phone: null,
        email: null,
        notes: null,
      }),
    );
  });
});
