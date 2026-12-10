import type { LoadProfileDto } from "@spark/api-client";
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DesignForm } from "../src/pages/design-form";
import { renderWithApp } from "./render";

afterEach(cleanup);

const profile: LoadProfileDto = {
  id: "11111111-1111-4111-8111-111111111111",
  projectId: "22222222-2222-4222-8222-222222222222",
  name: "מונה ראשי",
  from: "2025-10-01",
  to: "2026-09-30",
  totalKwh: 57_580,
  coverage: 1,
  quality: { resolutionMinutes: 15, meters: [], warnings: [] },
  createdAt: "2026-12-10T00:00:00Z",
};

describe("design form with a saved meter file", () => {
  it("uses the meter file by default and asks for the property type only to fill gaps", async () => {
    const onSubmit = vi.fn(async () => undefined);
    renderWithApp(
      <DesignForm
        defaultName="חלופה 1"
        profiles={[profile]}
        onSubmit={onSubmit}
        onCancel={() => undefined}
      />,
    );
    const user = userEvent.setup();
    expect((screen.getByLabelText("מקור הצריכה") as HTMLSelectElement).value).toBe(profile.id);
    expect(screen.queryByLabelText(/צריכה שנתית/)).toBeNull();
    await user.selectOptions(screen.getByLabelText("סוג הנכס (להשלמת שעות חסרות)"), "office");
    await user.type(screen.getByLabelText(/הספק פאנלים/), "50");
    await user.type(screen.getByLabelText(/עלות המערכת הסולארית/), "130000");
    await user.click(screen.getByRole("button", { name: "חישוב ושמירה" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ load: { kind: "meter", profileId: profile.id, propertyType: "office" } }),
    );
  });

  it("switches back to an annual estimate", async () => {
    renderWithApp(
      <DesignForm defaultName="חלופה 1" profiles={[profile]} onSubmit={vi.fn()} onCancel={() => undefined} />,
    );
    await userEvent.setup().selectOptions(screen.getByLabelText("מקור הצריכה"), "annual");
    expect(screen.getByLabelText(/צריכה שנתית/)).toBeTruthy();
    expect(screen.getByLabelText("סוג הנכס")).toBeTruthy();
  });
});
