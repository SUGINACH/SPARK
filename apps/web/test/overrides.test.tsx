import { DEFAULT_COMPANY_SETTINGS } from "@spark/domain";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RegulationOverrides } from "../src/pages/overrides";
import { renderWithApp, signedIn, stubApi } from "./render";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const pack = {
  vat: [
    { validFrom: "2025-01-01", validTo: null, value: { rate: 0.18 }, sources: ["X"], confidence: "high" },
  ],
};

describe("company regulation values", () => {
  beforeEach(signedIn);

  it("starts from the value in force, and saves the company's value with its reason", async () => {
    const calls = stubApi((c) =>
      c.method === "PUT"
        ? { body: { overrides: [], version: "1.0.0+t00000000" } }
        : { body: DEFAULT_COMPANY_SETTINGS },
    );
    renderWithApp(<RegulationOverrides pack={pack} />);
    const user = userEvent.setup();
    expect(await screen.findByText(/אין ערכים של החברה/)).toBeTruthy();
    await user.selectOptions(screen.getByLabelText("הוספת ערך של החברה"), "vat");
    const rate = screen.getByLabelText("שיעור או תעריף") as HTMLInputElement;
    expect(rate.value).toBe("0.18");
    await user.clear(rate);
    await user.type(rate, "0.19");
    await user.click(screen.getByRole("button", { name: "שמירת הערך" }));
    expect(screen.getByText(/למשל: עדכון תעריף/, { selector: "strong" })).toBeTruthy();
    await user.type(screen.getByLabelText("למה, ומה המקור"), "שינוי בחוק");
    await user.click(screen.getByRole("button", { name: "שמירת הערך" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({
      overrides: [
        {
          family: "vat",
          validFrom: new Date().toISOString().slice(0, 10),
          validTo: null,
          value: { rate: 0.19 },
          note: "שינוי בחוק",
        },
      ],
    });
  });
});
