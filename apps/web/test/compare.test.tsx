import type { DesignDetail, DesignSensitivity } from "@spark/api-client";
import { DEFAULT_COMPANY_SETTINGS } from "@spark/domain";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assumptionDifferences, bestIndex, ComparePage } from "../src/pages/compare";
import { SensitivitySection } from "../src/pages/sensitivity";
import { renderRoutes, renderWithApp, signedIn, stubApi } from "./render";

beforeEach(signedIn);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const PROJECT = "22222222-2222-4222-8222-222222222222";

function design(id: string, name: string, over: Partial<DesignDetail["summary"]> = {}): DesignDetail {
  const rows = Array.from({ length: 25 }, (_, i) => ({
    opYear: i + 1,
    year: 2027 + i,
    cumulativeEquity: -400_000 + 60_000 * (i + 1),
  }));
  return {
    id,
    projectId: PROJECT,
    name,
    engineVersion: "0.1.0",
    regulationVersion: "2026.1",
    createdAt: "2026-12-10T08:00:00.000Z",
    summary: {
      kwp: 100,
      batteryKwh: 0,
      metering: "selfConsumptionSurplus",
      annualPvKwh: 160_000,
      selfConsumptionShare: 0.7,
      year1BenefitIls: 70_000,
      investmentIls: 400_000,
      npvIls: 450_000,
      irr: 0.14,
      paybackYears: 6.7,
      lcoeIlsPerKwh: 0.21,
      totalProfitIls: 1_100_000,
      horizonYears: 25,
      discountRate: 0.035,
      estimate: true,
      ...over,
    },
    input: {
      name,
      load: { kind: "annual", annualKwh: 150_000, propertyType: "yeshiva_dormitory" },
      system: { kwp: 100, batteryKwh: 0 },
      metering: "selfConsumptionSurplus",
      capexExVat: { pv: 260_000, storage: 0, other: 0 },
      holyBackup: false,
    },
    projectTitle: "פרויקט בדוי",
    customerName: "ישיבה בדויה",
    customerKind: "nonProfit",
    vatReclaim: false,
    result: {
      year1: { project: {}, baseline: {} },
      finance: { capex0: 400_000, loanAmount: 0, vatFactor: 1.18, rows },
      fitAgorotByYear: [],
      premiumAgorotByYear: [],
      provenance: [],
      warnings: [],
      assumptions: [],
      baseYear: 2026,
      firstYear: 2027,
      location: { lat: 31.77, lon: 35.21 },
      settings: DEFAULT_COMPANY_SETTINGS,
    },
  } as unknown as DesignDetail;
}

describe("design comparison", () => {
  it("ranks only metrics with a better direction, and only when values differ", () => {
    expect(bestIndex([1, 3, 2], "higher")).toBe(1);
    expect(bestIndex([6.5, null, 5.2], "lower")).toBe(2);
    expect(bestIndex([5, 5], "higher")).toBeNull();
    expect(bestIndex([5, null], "higher")).toBeNull();
  });

  it("names the assumptions that differ between designs", () => {
    const a = design("a", "א");
    const b = design("b", "ב");
    expect(assumptionDifferences([a, b])).toEqual([]);
    const c = design("c", "ג");
    c.result.settings = {
      ...DEFAULT_COMPANY_SETTINGS,
      finance: { ...DEFAULT_COMPANY_SETTINGS.finance, discountRate: 0.06 },
      holy: { ...DEFAULT_COMPANY_SETTINGS.holy, backupMargin: 0.2 },
    };
    c.regulationVersion = "2027.1";
    // the backup margin does not shape a design, so it is not a difference
    expect(assumptionDifferences([a, c])).toEqual(["compare.diff.finance", "compare.diff.regulation"]);
  });

  it("shows the designs side by side with the best value marked and the cumulative cash flow", async () => {
    const one = design("11111111-1111-4111-8111-111111111111", "חלופה 1");
    const two = design("33333333-3333-4333-8333-333333333333", "חלופה 2", {
      batteryKwh: 200,
      npvIls: 520_000,
      paybackYears: 7.4,
      estimate: false,
    });
    stubApi((c) => ({ body: c.url.endsWith(one.id) ? one : two }));
    renderRoutes(
      [{ path: "/projects/:id/compare", element: <ComparePage /> }],
      `/projects/${PROJECT}/compare?ids=${one.id},${two.id}`,
    );
    await screen.findByRole("heading", { name: "השוואת חלופות", level: 1 });
    const table = screen.getByRole("region", { name: "טבלה: השוואת המדדים" });
    const npvRow = within(table).getByRole("row", { name: /ערך נוכחי נקי/ });
    const cells = within(npvRow).getAllByRole("cell");
    expect(within(cells[1]!).getByText("הטוב ביותר")).toBeTruthy();
    expect(within(cells[0]!).queryByText("הטוב ביותר")).toBeNull();
    const payback = within(table).getByRole("row", { name: /החזר השקעה/ });
    expect(within(within(payback).getAllByRole("cell")[0]!).getByText("הטוב ביותר")).toBeTruthy();
    expect(screen.getByRole("img", { name: "תזרים מצטבר" })).toBeTruthy();
    expect(screen.queryByText(/החלופות חושבו בהנחות שונות/)).toBeNull();
  });

  it("asks for two designs when the link holds fewer", async () => {
    stubApi(() => ({ body: design("a", "א") }));
    renderRoutes(
      [{ path: "/projects/:id/compare", element: <ComparePage /> }],
      `/projects/${PROJECT}/compare?ids=a`,
    );
    await screen.findByText("בחרו 2 או 3 חלופות בדף הפרויקט.");
  });
});

describe("sensitivity section", () => {
  const metrics = (npvIls: number) => ({ npvIls, irr: 0.12, paybackYears: 7 });
  const result: DesignSensitivity = {
    designId: "d1",
    base: metrics(450_000),
    current: true,
    saved: metrics(450_000),
    horizonYears: 25,
    rows: [
      {
        variable: "discountRate",
        kind: "absolute",
        step: 0.01,
        base: 0.035,
        low: 0.025,
        high: 0.045,
        atLow: metrics(500_000),
        atHigh: metrics(405_000),
      },
      {
        variable: "capex",
        kind: "relative",
        step: 0.1,
        base: 1,
        low: 0.9,
        high: 1.1,
        atLow: metrics(497_000),
        atHigh: metrics(403_000),
      },
      {
        variable: "yield",
        kind: "relative",
        step: 0.1,
        base: 1,
        low: 0.9,
        high: 1.1,
        atLow: metrics(330_000),
        atHigh: metrics(570_000),
      },
      {
        variable: "retailEscalation",
        kind: "absolute",
        step: 0.01,
        base: 0,
        low: -0.01,
        high: 0.01,
        atLow: metrics(440_000),
        atHigh: metrics(460_000),
      },
    ],
  };

  it("computes on request and lists the assumptions by how much they move the value", async () => {
    const calls = stubApi(() => ({ body: result }));
    renderWithApp(<SensitivitySection designId="d1" />);
    expect(calls).toHaveLength(0);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "חישוב רגישות" }));
    await screen.findByRole("img", { name: "רגישות הערך הנוכחי הנקי" });
    expect(calls[0]?.url).toBe("/api/v1/designs/d1/sensitivity");
    const table = screen.getByRole("region", { name: "רגישות הערך הנוכחי הנקי" });
    const rows = within(table).getAllByRole("row").slice(1);
    // the widest swing first: yield (240K), then the discount rate (95K), then cost (94K)
    expect(rows.map((r) => within(r).getAllByRole("cell")[0]!.textContent)).toEqual([
      'ייצור לקוו"ט',
      "שיעור ההיוון",
      "עלות ההשקעה",
      "שינוי שנתי במחירי החשמל",
    ]);
    // a falling price is written with the same minus sign as a −10% change
    expect(within(rows[3]!).getAllByRole("cell")[1]!.textContent).toBe("⁨−1%⁩");
    expect(within(rows[2]!).getAllByRole("cell")[1]!.textContent).toBe("⁨−10%⁩");
    expect(within(rows[1]!).getAllByRole("cell")[3]!.textContent).toBe("⁨4.5%⁩");
    expect(screen.queryByRole("button", { name: "חישוב רגישות" })).toBeNull();
  });

  it("says when the base was evaluated again with newer values", async () => {
    stubApi(() => ({ body: { ...result, current: false, saved: metrics(440_000) } }));
    renderWithApp(<SensitivitySection designId="d1" />);
    await userEvent.setup().click(screen.getByRole("button", { name: "חישוב רגישות" }));
    await screen.findByText(/הבסיס חושב מחדש/);
  });
});
