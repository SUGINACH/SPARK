import type { JobDto } from "@spark/api-client";
import { DEFAULT_COMPANY_SETTINGS, type SizingResult } from "@spark/domain";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SizingPage } from "../src/pages/sizing";
import { renderRoutes, signedIn, stubApi, type Call } from "./render";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const PROJECT = "00000000-0000-4000-8000-0000000000a1";
const CUSTOMER = "00000000-0000-4000-8000-0000000000c1";
const SITE = "00000000-0000-4000-8000-0000000000e1";
const JOB = "00000000-0000-4000-8000-0000000000f1";

const candidate = (kwp: number, storageKwh: number, npvIls: number) => ({
  kwp,
  storageKwh,
  capexExVat: {
    pv: 5_000 + 2_600 * kwp,
    storage: storageKwh > 0 ? 15_000 + 1_400 * storageKwh : 0,
    other: 0,
  },
  investmentIls: 5_000 + 2_600 * kwp + (storageKwh > 0 ? 15_000 + 1_400 * storageKwh : 0),
  npvIls,
  irr: 0.14,
  paybackYears: 6.2,
  totalProfitIls: npvIls * 2,
  annualPvKwh: kwp * 1600,
  selfConsumptionShare: 0.8,
  billSavingsIls: 12_000,
  year1IncomeIls: 1_500,
  batteryKw: storageKwh > 0 ? storageKwh * 0.5 : 0,
  inverterKva: kwp > 0 ? kwp / 1.3 : 0,
});
const result: SizingResult = {
  objective: "npvAtHurdle",
  hurdleRate: 0.035,
  best: candidate(60, 0, 180_000),
  alternatives: [candidate(55, 0, 175_000), candidate(60, 20, 170_000), candidate(50, 0, 165_000)],
  rows: [0, 20, 40, 60].flatMap((kwp) =>
    [0, 20].map((kwh) => ({
      kwp,
      storageKwh: kwh,
      capexExVat: 0,
      feasible: kwp + kwh > 0,
      reason: kwp + kwh > 0 ? null : ("EMPTY" as const),
      npvIls: kwp + kwh > 0 ? kwp * 3_000 - kwh * 500 - 1_000 : null,
      irr: null,
      paybackYears: null,
      totalProfitIls: null,
    })),
  ),
  pvCandidates: [0, 20, 40, 60],
  storageCandidates: [0, 20],
  rationale: { code: "PV_ONLY_BEST", pvOnlyKwp: null },
  assumptions: [{ code: "PROFILE_TYPICAL", params: { propertyType: "office" } }],
  warnings: [],
  estimate: true,
  engineVersion: "test",
  regulationVersion: "test",
};
const job = (over: Partial<JobDto>): JobDto => ({
  id: JOB,
  kind: "sizing",
  projectId: PROJECT,
  status: "done",
  progress: 1,
  input: {
    load: { kind: "annual", annualKwh: 120_000, propertyType: "office" },
    metering: "selfConsumptionSurplus",
    pv: { minKwp: 0, maxKwp: 60, stepKwp: 5 },
    costs: { pvPerKwp: 2_600 },
  },
  result,
  error: null,
  createdAt: "2026-12-10T10:00:00.000Z",
  startedAt: "2026-12-10T10:00:00.100Z",
  finishedAt: "2026-12-10T10:00:02.000Z",
  ...over,
});

function api(jobState: () => JobDto): Call[] {
  return stubApi((c) => {
    if (c.url === `/api/v1/projects/${PROJECT}`) {
      return { body: { id: PROJECT, customerId: CUSTOMER, siteId: SITE, title: "פרויקט בדוי" } };
    }
    if (c.url === `/api/v1/customers/${CUSTOMER}`) {
      return { body: { id: CUSTOMER, sites: [{ id: SITE, name: "גג", roofAreaM2: 330 }] } };
    }
    if (c.url === "/api/v1/settings/company") return { body: DEFAULT_COMPANY_SETTINGS };
    if (c.url.endsWith("/load-profiles")) return { body: { items: [] } };
    if (c.url === `/api/v1/projects/${PROJECT}/sizing` && c.method === "GET") return { body: { items: [] } };
    if (c.url === `/api/v1/projects/${PROJECT}/sizing`) {
      return { status: 202, body: job({ status: "queued", progress: 0, result: null }) };
    }
    if (c.url === `/api/v1/jobs/${JOB}`) return { body: jobState() };
    return { status: 404, body: { error: { code: "NOT_FOUND", message: c.url } } };
  });
}

describe("sizing page", () => {
  it("sizes the PV range from the roof, starts the run and shows the best size", async () => {
    signedIn();
    const calls = api(() => job({}));
    const { router } = renderRoutes(
      [{ path: "/projects/:id/sizing", element: <SizingPage /> }],
      `/projects/${PROJECT}/sizing`,
    );
    const user = userEvent.setup();
    // 330 m² at 5.5 m² per kWp
    const max = (await screen.findByLabelText(/הספק סולארי מרבי/)) as HTMLInputElement;
    expect(max.value).toBe("60");
    expect((screen.getByLabelText(/צעד הספק/) as HTMLInputElement).value).toBe("5");
    expect(screen.getByText(/13\D*שילובים לבדיקה/)).toBeTruthy();
    await user.type(screen.getByLabelText(/צריכה שנתית/), "120000");
    await user.selectOptions(screen.getByLabelText("סוג הנכס"), "office");
    await user.click(screen.getByRole("button", { name: "חישוב" }));
    // the cost per kWp has no default: prices are the company's
    expect(screen.getByText("יש שדות שצריך לתקן.")).toBeTruthy();
    await user.type(screen.getByLabelText(/מערכת סולארית, לקוו"ט/), "2600");
    await user.click(screen.getByRole("button", { name: "חישוב" }));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toMatchObject({
      pv: { minKwp: 0, maxKwp: 60, stepKwp: 5 },
      storage: { maxKwh: 0 },
      costs: { pvPerKwp: 2_600, storagePerKwh: 0 },
      objective: "npvAtHurdle",
    });
    expect(router.state.location.search).toBe(`?job=${JOB}`);
    await screen.findByRole("heading", { name: "הגודל המיטבי" });
    expect(screen.getByText(/בגודל המיטבי אין אגירה/)).toBeTruthy();
    const alternatives = screen.getByRole("region", { name: "טבלה: הגודל המיטבי וחלופות קרובות" });
    const links = within(alternatives).getAllByRole("link", { name: /תכנון מהגודל/ });
    expect(links).toHaveLength(4);
    expect(links[2]!.getAttribute("href")).toBe(`/projects/${PROJECT}/designs/new?sizing=${JOB}&pick=2`);
    // the scan: the best cell is named, the empty system says why it is out
    const scan = screen.getByRole("region", { name: "טבלה: כל השילובים שנבדקו" });
    expect(within(scan).getByText("המיטבי")).toBeTruthy();
    expect(within(scan).getByText("ריק")).toBeTruthy();
  });

  it("follows a running job, and offers to run a failed one again", async () => {
    signedIn();
    let state = job({ status: "running", progress: 0.4, result: null });
    api(() => state);
    renderRoutes(
      [{ path: "/projects/:id/sizing", element: <SizingPage /> }],
      `/projects/${PROJECT}/sizing?job=${JOB}`,
    );
    const progress = (await screen.findByLabelText("התקדמות החישוב")) as HTMLProgressElement;
    expect(progress.value).toBeCloseTo(0.4, 6);
    expect(screen.getByText(/החישוב רץ ברקע/)).toBeTruthy();
    state = job({ status: "failed", result: null, error: { code: "NO_FEASIBLE", message: "x" } });
    await screen.findByText(/אף שילוב לא עמד במגבלות/, {}, { timeout: 3000 });
    expect(screen.getByRole("button", { name: "שינוי והרצה מחדש" })).toBeTruthy();
  });
});
