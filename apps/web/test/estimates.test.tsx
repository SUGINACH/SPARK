import type { LoadEstimateDto, LoadSources } from "@spark/api-client";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EstimateEditor } from "../src/pages/estimates";
import { SourcesPage } from "../src/pages/sources";
import { renderRoutes, signedIn, stubApi } from "./render";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const PROJECT = "00000000-0000-4000-8000-0000000000a1";

const saved = (over: Partial<LoadEstimateDto> = {}): LoadEstimateDto => ({
  id: "00000000-0000-4000-8000-0000000000e1",
  projectId: PROJECT,
  name: "סקר",
  kind: "inventory",
  origin: "staff",
  data: {
    kind: "inventory",
    diversity: 1,
    devices: [
      {
        name: "מזגן",
        category: "hvac",
        watts: 1500,
        quantity: 2,
        dutyFactor: 1,
        schedule: { days: [0, 1, 2, 3, 4], fromHour: 8, toHour: 17, offOnHolyDays: true },
      },
    ],
  },
  createdAt: "2026-12-11T08:00:00.000Z",
  updatedAt: "2026-12-11T08:00:00.000Z",
  ...over,
});

function editor(kind: "inventory" | "bills", initial?: LoadEstimateDto) {
  return renderRoutes([
    {
      path: "/",
      element: <EstimateEditor projectId={PROJECT} kind={kind} {...(initial ? { initial } : {})} />,
    },
    { path: "/projects/:id", element: <p>פרויקט</p> },
  ]);
}

describe("consumption estimates", () => {
  beforeEach(signedIn);

  it("builds an inventory line by line and sends the power in watts", async () => {
    const calls = stubApi(() => ({ status: 201, body: saved() }));
    const { router } = editor("inventory");
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "שמירה" }));
    expect(screen.getByText(/חסר שם, הספק, כמות/)).toBeTruthy();
    expect(calls).toHaveLength(0);

    await user.type(screen.getByLabelText("מכשיר"), "מזגן");
    await user.selectOptions(screen.getByLabelText("קטגוריה"), "hvac");
    await user.type(screen.getByLabelText("הספק ליחידה"), "1.5");
    await user.selectOptions(screen.getByLabelText("יחידה"), "kw");
    await user.clear(screen.getByLabelText("כמות"));
    await user.type(screen.getByLabelText("כמות"), "2");
    expect(screen.getByText(/הערכה גסה: כ-/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "שמירה" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/projects/${PROJECT}`));
    expect(calls[0]).toMatchObject({
      method: "POST",
      url: `/api/v1/projects/${PROJECT}/load-estimates`,
      body: {
        name: "מלאי צרכנים",
        data: {
          kind: "inventory",
          diversity: 1,
          devices: [
            {
              name: "מזגן",
              category: "hvac",
              watts: 1500,
              quantity: 2,
              dutyFactor: 1,
              schedule: { days: [0, 1, 2, 3, 4], fromHour: 8, toHour: 17, offOnHolyDays: true },
            },
          ],
        },
      },
    });
  });

  it("runs a device in Hebrew-date ranges, such as a winter term (POR-03)", async () => {
    // numbers in labels are isolated for right-to-left text
    const range = (n: number, what: string) =>
      new RegExp(`^טווח [\\u2066-\\u2069]?${n}[\\u2066-\\u2069]?: ${what}$`);
    const calls = stubApi(() => ({ status: 201, body: saved() }));
    editor("inventory");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("מכשיר"), "תנור במטבח");
    await user.type(screen.getByLabelText("הספק ליחידה"), "6");
    await user.selectOptions(screen.getByLabelText("יחידה"), "kw");
    await user.selectOptions(screen.getByLabelText("מתי בשנה"), "hebrew");
    // the first range starts on 1 Cheshvan and ends on 1 Nisan; a second one covers Elul
    expect((screen.getByLabelText(range(1, "מחודש")) as HTMLSelectElement).value).toBe("8");
    await user.click(screen.getByRole("button", { name: "הוספת טווח" }));
    await user.selectOptions(screen.getByLabelText(range(2, "מחודש")), "6");
    await user.selectOptions(screen.getByLabelText(range(2, "עד חודש")), "7");
    await user.selectOptions(screen.getByLabelText(range(2, "עד יום")), "10");
    await user.click(screen.getByRole("button", { name: "שמירה" }));
    await waitFor(() => expect(calls).toHaveLength(1));
    const device = (calls[0]!.body as { data: { devices: { schedule: unknown }[] } }).data.devices[0]!;
    expect(device.schedule).toMatchObject({
      hebrewRanges: [
        { from: { month: 8, day: 1 }, to: { month: 1, day: 1 } },
        { from: { month: 6, day: 1 }, to: { month: 7, day: 10 } },
      ],
    });
    expect(device.schedule).not.toHaveProperty("months");
  });

  it("takes bimonthly bills, and sends only the periods that were typed", async () => {
    const calls = stubApi(() => ({ status: 201, body: saved({ kind: "bills" }) }));
    editor("bills");
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("סוג הנכס"), "office");
    await user.selectOptions(screen.getByLabelText("מחזור החשבון"), "bimonthly");
    const fields = screen.getAllByLabelText(/^קוט"ש /);
    expect(fields).toHaveLength(6);
    await user.type(fields[0]!, "1400");
    await user.type(fields[3]!, "2100");
    expect(screen.getByText(/סך החשבונות:/).textContent).toContain("3,500");
    await user.click(screen.getByRole("button", { name: "שמירה" }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.body).toMatchObject({
      data: {
        kind: "bills",
        propertyType: "office",
        periods: [
          { months: [1, 2], kwh: 1400 },
          { months: [7, 8], kwh: 2100 },
        ],
      },
    });
  });

  it("offers a copy when a design already uses the estimate", async () => {
    const calls = stubApi((c) =>
      c.method === "PUT"
        ? { status: 409, body: { error: { code: "ESTIMATE_IN_USE", message: "in use" } } }
        : { status: 201, body: saved({ id: "00000000-0000-4000-8000-0000000000e2" }) },
    );
    const { router } = editor("inventory", saved());
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "שמירה" }));
    const alert = await screen.findByText(/חלופה קיימת מחושבת לפי ההערכה הזו/);
    await user.click(
      within(alert.closest("[role]") ?? document.body).getByRole("button", { name: "שמירה כעותק חדש" }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe(`/projects/${PROJECT}`));
    expect(calls.map((c) => c.method)).toEqual(["PUT", "POST"]);
  });

  it("compares the sources and marks the primary and the ones that disagree", async () => {
    const months = Array.from({ length: 12 }, () => 1000);
    const day = Array.from({ length: 24 }, () => 1);
    const body: LoadSources = {
      baseYear: 2026,
      threshold: 0.15,
      primaryId: "m1",
      warnings: [],
      sources: [
        {
          id: "m1",
          type: "meter",
          name: "מונה ראשי",
          origin: null,
          annualKwh: 12_000,
          period: { from: "2025-10-01", to: "2026-09-30" },
          coverage: 1,
          monthlyKwh: months,
          weekdayHourly: day,
          saturdayHourly: day,
          ratioToPrimary: 1,
          disagrees: false,
        },
        {
          id: "e1",
          type: "inventory",
          name: "סקר",
          origin: "staff",
          annualKwh: 6_000,
          period: null,
          coverage: 1,
          monthlyKwh: months.map((v) => v / 2),
          weekdayHourly: day,
          saturdayHourly: day,
          ratioToPrimary: 0.5,
          disagrees: true,
        },
      ],
    };
    stubApi(() => ({ body }));
    renderRoutes(
      [{ path: "/projects/:id/sources", element: <SourcesPage /> }],
      `/projects/${PROJECT}/sources`,
    );
    const table = await screen.findByRole("region", { name: "טבלה: המקורות" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(within(rows[0]!).getByText("ראשי")).toBeTruthy();
    expect(within(rows[1]!).getByText("סותר")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "צריכה לפי חודש" })).toBeTruthy();
  });
});
