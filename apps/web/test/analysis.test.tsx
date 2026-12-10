import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnalysisPage } from "../src/pages/analysis";
import { renderWithApp, signedIn, stubApi, type Call } from "./render";

beforeEach(signedIn);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const summary = { count: 20, median: 410, trimmedMean: 405, topMean: 520, bottomMean: 300 };
const result = {
  metadata: { customerName: "לקוח בדוי" },
  quality: {
    resolutionMinutes: 15,
    readingsUsed: 192,
    meters: [{ code: "01-1", role: "consumption", readings: 192 }],
    coverage: { ratio: 1, expectedHours: 48 },
    warnings: [{ code: "DUPLICATE_READINGS", message: "duplicates", severity: "warning" }],
  },
  load: { startHour: Date.UTC(2025, 11, 31, 22) / 3_600_000, values: Array.from({ length: 48 }, () => 1) },
  aggregates: {
    totalKwh: 30_500,
    totalCostIls: 14_250,
    byMonth: [
      { month: "2025-12", kwh: 10_000, peakKwh: 3_000, offPeakKwh: 7_000 },
      { month: "2026-01", kwh: 10_500, peakKwh: 3_500, offPeakKwh: 7_000 },
      { month: "2026-02", kwh: 10_000, peakKwh: 3_000, offPeakKwh: 7_000 },
    ],
    hourOfDayAverage: Array.from({ length: 24 }, () => 0.5),
  },
  peakDays: [{ season: "winter", consumption: summary, cost: summary }],
  exceptions: [
    { date: "2026-01-05", kind: "statistical", kwh: 990, direction: "high", reason: "z=4.1" },
    { date: "2026-03-03", kind: "calendar", kwh: 120, reason: "פורים" },
    { date: "2026-04-02", kind: "calendar", kwh: 80, reason: "פסח" },
  ],
  yearOverYear: null,
};

async function upload(user: ReturnType<typeof userEvent.setup>) {
  const file = new File(['קוד ומספר מונה,סוג מונה,תאריך,שעת התחלה,צריכה (קוט"ש),הזרמה\n'], "meter.csv", {
    type: "text/csv",
  });
  await user.upload(screen.getByLabelText("בחירת קובץ"), file);
}

describe("consumption analysis page", () => {
  it("sends the file to the API and shows the results", async () => {
    const calls = stubApi(() => ({ body: result }));
    renderWithApp(<AnalysisPage />);
    const user = userEvent.setup();
    await upload(user);
    await screen.findByRole("heading", { name: "איכות הנתונים" });
    expect(calls[0]?.url).toBe("/api/v1/analysis/meter-file");
    expect(calls[0]?.method).toBe("POST");
    expect((calls[0]?.body as { csv: string }).csv).toContain("קוד ומספר מונה");
    // warnings are shown in Hebrew, not as the engine's English message
    expect(screen.queryByText("duplicates")).toBeNull();
    // the year appears under the first month and under January
    const chart = screen.getByRole("img", { name: "צריכה לפי חודש" });
    const texts = Array.from(chart.querySelectorAll("text")).map((t) => t.textContent);
    expect(texts.filter((t) => t === "2025" || t === "2026")).toEqual(["2025", "2026"]);
  });

  it("lists unusual days first and folds holidays away", async () => {
    stubApi(() => ({ body: result }));
    renderWithApp(<AnalysisPage />);
    await upload(userEvent.setup());
    const section = (await screen.findByRole("heading", { name: "ימים חריגים" })).closest("section")!;
    expect(within(section).getByText("צריכה גבוהה מיום חול רגיל")).toBeTruthy();
    const folded = section.querySelector("details")!;
    expect(folded.open).toBe(false);
    // numbers inside messages are wrapped in directional isolates (FSI…PDI) so they never reorder the sentence
    expect(folded.querySelector("summary")!.textContent!.replace(/[\u2066-\u2069]/g, "")).toBe(
      "חגים וימים מיוחדים בלוח (2)",
    );
    expect(within(folded).getByText("פורים")).toBeTruthy();
  });

  it("asks how to read ambiguous numbers and resends with the choice", async () => {
    let first = true;
    const calls = stubApi((c: Call) => {
      if (first) {
        first = false;
        return {
          status: 422,
          body: {
            error: { code: "AMBIGUOUS_NUMBER_FORMAT", message: "Ambiguous.", details: { sample: "1,250" } },
          },
        };
      }
      return { body: { ...result, received: c.body } };
    });
    renderWithApp(<AnalysisPage />);
    const user = userEvent.setup();
    await upload(user);
    await user.click(await screen.findByRole("button", { name: "הפסיק הוא נקודה עשרונית (1,250 = 1.25)" }));
    await screen.findByRole("heading", { name: "איכות הנתונים" });
    await waitFor(() => expect(calls).toHaveLength(2));
    expect((calls[1]?.body as { decimalFormat?: string }).decimalFormat).toBe("comma");
  });

  it("exports the file on screen to Excel with the same answers, without saving it", async () => {
    const calls = stubApi((c) =>
      c.url.endsWith("/v1/analysis/meter-file") ? { body: result } : { body: {} },
    );
    // jsdom has no object URLs; the download link is what matters
    Object.defineProperty(URL, "createObjectURL", { value: () => "blob:mock", configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: () => undefined, configurable: true });
    const clicked: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.download);
    });
    renderWithApp(<AnalysisPage />);
    const user = userEvent.setup();
    await user.upload(screen.getByLabelText("בחירת קובץ"), new File(["תאריך,שעה\n"], "מונה החנות.csv"));
    await screen.findByRole("heading", { name: "איכות הנתונים" });
    await user.click(screen.getByRole("button", { name: "ייצוא ל-Excel" }));
    await waitFor(() => expect(clicked).toEqual(["מונה החנות.xlsx"]));
    const exported = calls.find((c) => c.url.endsWith("/export.xlsx"))!;
    expect(exported.method).toBe("POST");
    expect(exported.body).toEqual({ csv: "תאריך,שעה\n", name: "מונה החנות" });
    click.mockRestore();
    Reflect.deleteProperty(URL, "createObjectURL");
    Reflect.deleteProperty(URL, "revokeObjectURL");
  });

  it("sends an Excel workbook as it is, for the server to read", async () => {
    const calls = stubApi(() => ({ body: result }));
    renderWithApp(<AnalysisPage />);
    const user = userEvent.setup();
    // a workbook is a zip archive: it starts with "PK"
    const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0xd7, 0x05]);
    await user.upload(screen.getByLabelText("בחירת קובץ"), new File([bytes], "מונה.xlsx"));
    await screen.findByRole("heading", { name: "איכות הנתונים" });
    const body = calls[0]?.body as { csv?: string; xlsx?: string };
    expect(body.csv).toBeUndefined();
    expect(Array.from(atob(body.xlsx!), (c) => c.charCodeAt(0))).toEqual(Array.from(bytes));
  });

  it("asks for an old .xls workbook to be saved as .xlsx, without sending it", async () => {
    const calls = stubApi(() => ({ body: result }));
    renderWithApp(<AnalysisPage />);
    // the file dialog offers .csv and .xlsx; a person can still pick any file
    const user = userEvent.setup({ applyAccept: false });
    const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    await user.upload(screen.getByLabelText("בחירת קובץ"), new File([ole], "ישן.xls"));
    expect(await screen.findByText(/בפורמט הישן \(xls\)/)).toBeTruthy();
    expect(calls).toHaveLength(0);
  });
});
