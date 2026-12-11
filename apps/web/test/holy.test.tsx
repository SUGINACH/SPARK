import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HolyBackupPage } from "../src/pages/holy";
import { renderRoutes, signedIn, stubApi } from "./render";

beforeEach(signedIn);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const PROFILE = "11111111-1111-4111-8111-111111111111";
const PROJECT = "22222222-2222-4222-8222-222222222222";

const requirement = (chainLength: number, basis: "measured" | "scaled", energyKwh: number) => {
  const usable = (energyKwh / 0.94) * 1.1;
  return {
    chainLength,
    basis,
    energyKwh,
    usableRequiredKwh: usable,
    nominalRequiredKwh: usable / 0.95,
    generatorCostIls: null,
    futureOccurrences: chainLength === 1 ? 480 : 20,
    nextOccurrences: ["2027-01-02"],
  };
};

const backup = {
  profile: { id: PROFILE, name: "מונה ראשי", projectId: PROJECT, from: "2025-10-01", to: "2026-09-30" },
  settings: {
    entryOffsetMinutes: -20,
    exitOffsetMinutes: 40,
    margin: 0.1,
    depthOfDischarge: 0.95,
    dischargeEfficiency: 0.94,
  },
  location: { lat: 32.0853, lon: 34.7818, assumption: { code: "LOCATION_DEFAULT" } },
  windows: [
    {
      start: "2026-09-11T16:00:00.000Z",
      end: "2026-09-13T17:10:00.000Z",
      hours: 49.2,
      chainLength: 2,
      label: "ראש השנה, שבת",
      firstDay: "2026-09-12",
      energyKwh: 310,
    },
    {
      start: "2026-09-20T15:40:00.000Z",
      end: "2026-09-21T16:40:00.000Z",
      hours: 25,
      chainLength: 1,
      label: "יום כיפור",
      firstDay: "2026-09-21",
      energyKwh: 120,
    },
  ],
  requirements: [
    requirement(1, "measured", 120),
    requirement(2, "measured", 310),
    requirement(3, "scaled", 470),
  ],
  warnings: [],
};

function renderPage() {
  return renderRoutes(
    [
      { path: "/holy/:profileId", element: <HolyBackupPage /> },
      { path: "/projects/:id", element: <p>project page</p> },
    ],
    `/holy/${PROFILE}`,
  );
}

describe("Shabbat and holiday backup page", () => {
  it("shows the requirement for each chain length and the windows behind it", async () => {
    const calls = stubApi(() => ({ body: backup }));
    renderPage();
    await screen.findByRole("heading", { name: "גיבוי לשבת וחג", level: 1 });
    expect(calls[0]?.url).toBe(`/api/v1/load-profiles/${PROFILE}/holy-backup`);

    // the window definition comes from the company setting, with the halachic disclaimer
    expect(screen.getByText(/20 דקות לפני השקיעה/)).toBeTruthy();
    expect(screen.getByText(/40 דקות אחרי השקיעה ביום האחרון/)).toBeTruthy();
    expect(screen.getByText(/הגורם ההלכתי של הלקוח/)).toBeTruthy();

    const table = screen.getByRole("region", { name: "טבלה: קיבולת נדרשת לפי אורך הרצף" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(4);
    expect(within(rows[1]!).getByRole("rowheader").textContent).toBe("יום אחד");
    expect(within(rows[3]!).getByText("מוערך")).toBeTruthy();
    // the headline is the largest nominal requirement: three days, scaled from the worst hourly rate
    const nominal3 = ((470 / 0.94) * 1.1) / 0.95;
    expect(screen.getByText("קיבולת נומינלית: שלושה ימים ברצף")).toBeTruthy();
    expect(screen.getAllByText(new RegExp(Math.round(nominal3).toString())).length).toBeGreaterThan(0);

    const windows = screen.getByRole("region", { name: "טבלה: החלונות בקובץ" });
    expect(within(windows).getByText("ראש השנה, שבת")).toBeTruthy();
    expect(within(windows).getByText("יום כיפור")).toBeTruthy();
    expect(screen.getByRole("img", { name: "צריכה בכל חלון" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "חזרה לפרויקט" }).getAttribute("href")).toBe(
      `/projects/${PROJECT}?tab=data`,
    );
  });

  it("says why nothing is computed when the file has no full window", async () => {
    stubApi(() => ({ body: { ...backup, windows: [], requirements: [] } }));
    renderPage();
    await screen.findByText("אין בקובץ שבת או חג מלאים, ולכן אי אפשר לחשב את הגיבוי.");
    expect(screen.queryByRole("region", { name: "טבלה: קיבולת נדרשת לפי אורך הרצף" })).toBeNull();
  });
});
