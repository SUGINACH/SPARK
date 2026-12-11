import type { FileDto } from "@spark/api-client";
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductionSource } from "../src/pages/production-source";
import { renderWithApp, signedIn, stubApi } from "./render";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const file = (name: string, id: string): FileDto => ({
  id,
  projectId: "00000000-0000-4000-8000-0000000000a1",
  name,
  contentType: "text/plain",
  sizeBytes: 1_600_000,
  origin: "staff",
  fromDataForm: false,
  createdAt: "2026-12-11T00:00:00.000Z",
});

function Harness({ files }: { files: FileDto[] }) {
  const [v, setV] = useState("");
  return <ProductionSource files={files} value={v} onChange={setV} companyYield={1600} />;
}

describe("production source (E-09)", () => {
  beforeEach(signedIn);

  it("offers the project's EPW files, and says what the chosen one gives on the site", async () => {
    const calls = stubApi(() => ({
      body: {
        place: "Jerusalem, ISR, PVGIS",
        lat: 31.78,
        lon: 35.22,
        ghiKwhPerM2: 2100,
        kwhPerKwp: 1712,
        tiltDeg: 20,
        azimuthDeg: 180,
        orientation: "default",
        companyYield: 1600,
      },
    }));
    const epw = "00000000-0000-4000-8000-0000000000f1";
    renderWithApp(
      <Harness
        files={[file("bill.pdf", "00000000-0000-4000-8000-0000000000f0"), file("jerusalem.epw", epw)]}
      />,
    );
    const select = screen.getByLabelText("חישוב הייצור") as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent?.replace(/[\u2066-\u2069]/g, ""))).toEqual([
      'לפי תפוקת החברה (1,600 קוט"ש לקוו"ט בשנה)',
      "קובץ מזג אוויר: jerusalem.epw",
    ]);
    await userEvent.setup().selectOptions(select, epw);
    const line = await screen.findByText(/קוט"ש לקוו"ט בשנה, בשיפוע/);
    expect(line.textContent?.replace(/[\u2066-\u2069]/g, "")).toContain('כ-1,712 קוט"ש לקוו"ט בשנה');
    expect(screen.getByText(/ברירת המחדל של החברה/)).toBeTruthy();
    expect(calls[0]!.url).toBe(`/api/v1/files/${epw}/weather`);
  });

  it("explains how to add a weather file when the project has none", () => {
    renderWithApp(<Harness files={[]} />);
    expect(screen.getByText(/קובץ EPW של שנה טיפוסית/)).toBeTruthy();
  });
});
