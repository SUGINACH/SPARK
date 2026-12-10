import { CompanySettings } from "@spark/domain";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompanySettingsSection } from "../src/pages/company-settings";
import { renderWithApp, signedIn, stubApi } from "./render";

beforeEach(signedIn);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const stored = CompanySettings.parse({
  profile: { legalName: "חברה לדוגמה בע״מ", phone: "03-5555555" },
  branding: { accent: "#1f4e79", logoDataUrl: "data:image/png;base64,iVBORw0KGgo=" },
});

describe("company assumptions", () => {
  it("saves a changed assumption and keeps the company details and branding", async () => {
    const calls = stubApi((c) => ({ body: c.method === "PUT" ? c.body : stored }));
    renderWithApp(<CompanySettingsSection canEdit />);
    const user = userEvent.setup();
    const margin = await screen.findByLabelText("מרווח ביטחון לגיבוי (%)");
    expect((margin as HTMLInputElement).value).toBe("10");
    const rate = screen.getByLabelText("שיעור היוון (%)");
    await user.clear(rate);
    await user.type(rate, "4");
    await user.clear(margin);
    await user.type(margin, "15");
    await user.click(screen.getByRole("button", { name: "שמירה" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const body = calls.find((c) => c.method === "PUT")!.body as CompanySettings;
    expect(body.finance.discountRate).toBeCloseTo(0.04, 10);
    expect(body.holy.backupMargin).toBeCloseTo(0.15, 10);
    expect(body.profile).toEqual(stored.profile);
    expect(body.branding).toEqual(stored.branding);
  });
});
