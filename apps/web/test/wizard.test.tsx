import type { JobDto, WizardDto } from "@spark/api-client";
import { SizingWizardAnswers, type SizingResult } from "@spark/domain";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WizardPage } from "../src/pages/wizard";
import { renderRoutes, signedIn, stubApi, type Call } from "./render";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const PROJECT = "00000000-0000-4000-8000-0000000000a1";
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
  inverterKva: kwp / 1.3,
});

const result: SizingResult = {
  objective: "npvAtHurdle",
  hurdleRate: 0.035,
  best: candidate(17, 0, 60_000),
  alternatives: [candidate(15, 10, 58_000), candidate(17, 10, 57_000), candidate(12, 0, 50_000)],
  rows: [
    {
      kwp: 17,
      storageKwh: 0,
      capexExVat: 49_200,
      feasible: true,
      reason: null,
      npvIls: 60_000,
      irr: 0.14,
      paybackYears: 6.2,
      totalProfitIls: 120_000,
    },
  ],
  pvCandidates: [17],
  storageCandidates: [0],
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
    load: { kind: "annual", annualKwh: 100_000, propertyType: "office" },
    metering: "selfConsumptionSurplus",
    pv: { minKwp: 0, maxKwp: 18, stepKwp: 2 },
    costs: { pvPerKwp: 2_600 },
  },
  result,
  error: null,
  createdAt: "2026-12-10T10:00:00.000Z",
  startedAt: "2026-12-10T10:00:00.100Z",
  finishedAt: "2026-12-10T10:00:02.000Z",
  ...over,
});

const emptyAnswers = SizingWizardAnswers.parse({ v: 1 });
const completeAnswers = SizingWizardAnswers.parse({
  v: 1,
  state: "none",
  goals: ["bill", "sale"],
  propertyType: "business",
  consumption: { kind: "annual", annualKwh: 100_000 },
  timing: "day",
  site: { areaM2: 100 },
  connection: { kind: "3x40" },
  budget: { maxIls: 100_000, includesVat: true, loan: null },
  vat: "yes",
  costSource: "manual",
  costs: { pvPerKwp: 2_600, storagePerKwh: 1_400 },
});

const wizardDto = (over: Partial<WizardDto> = {}): WizardDto => ({
  answers: completeAnswers,
  assumptions: [{ code: "METERING", params: { model: "selfConsumptionSurplus" } }],
  confidence: "medium",
  flags: [],
  limits: { roofKwp: 18, connectionKva: 27.7, budgetExVat: 100_000, storageMaxKwh: 100 },
  ready: true,
  missing: null,
  catalog: {
    available: false,
    panelId: null,
    batteryId: null,
    priceListId: null,
    panelName: null,
    batteryName: null,
    priceListName: null,
  },
  vatRate: 0.18,
  vatReclaim: true,
  lastJobId: null,
  profiles: [],
  ...over,
});

function api(dto: WizardDto, opts: { put?: number; job?: () => JobDto } = {}): Call[] {
  return stubApi((c) => {
    if (c.url === `/api/v1/projects/${PROJECT}/sizing-wizard` && c.method === "GET") {
      return { body: dto };
    }
    if (c.url === `/api/v1/projects/${PROJECT}/sizing-wizard` && c.method === "PUT") {
      return { status: opts.put ?? 200, body: { ...dto, answers: c.body } };
    }
    if (c.url === `/api/v1/projects/${PROJECT}/sizing-wizard/run`) {
      return { status: 202, body: job({ status: "queued", progress: 0, result: null }) };
    }
    if (c.url === `/api/v1/jobs/${JOB}`) return { body: (opts.job ?? (() => job({})))() };
    return { status: 404, body: { error: { code: "NOT_FOUND", message: c.url } } };
  });
}

describe("sizing wizard page", () => {
  it("starts with the state, and every skip is saved and moves to the next question", async () => {
    signedIn();
    const calls = api(wizardDto({ answers: emptyAnswers, assumptions: [], confidence: "low" }));
    renderRoutes([{ path: "/projects/:id/wizard", element: <WizardPage /> }], `/projects/${PROJECT}/wizard`);
    const user = userEvent.setup();
    const heading = await screen.findByRole("heading", { name: "מה מצב הנכס כיום?" });
    // the question heading receives focus on every step
    await waitFor(() => expect(document.activeElement).toBe(heading));
    await user.click(screen.getByRole("button", { name: "לא יודע / דלג" }));
    expect(await screen.findByRole("heading", { name: "מה המטרות?" })).toBeTruthy();
    const statePut = calls.find((c) => c.method === "PUT");
    expect(statePut!.body).toMatchObject({ skipped: ["state"] });
    await user.click(screen.getByRole("button", { name: "לא יודע / דלג" }));
    expect(await screen.findByRole("heading", { name: "סוג הנכס" })).toBeTruthy();
    const goalsPut = calls.filter((c) => c.method === "PUT").at(-1)!;
    expect(goalsPut.body).toMatchObject({ skipped: ["state", "goals"] });
    // the skip action is visible on every question
    expect(screen.getByRole("button", { name: "לא יודע / דלג" })).toBeTruthy();
  });

  it("shows a saved result with its options, assumptions and estimate label", async () => {
    signedIn();
    api(
      wizardDto({
        answers: SizingWizardAnswers.parse({ ...completeAnswers, timing: undefined, skipped: ["timing"] }),
        assumptions: [{ code: "TIMING_SKIPPED" }, { code: "COSTS_MANUAL", params: { pvPerKwp: 2_600 } }],
        confidence: "low",
        lastJobId: JOB,
      }),
    );
    renderRoutes([{ path: "/projects/:id/wizard", element: <WizardPage /> }], `/projects/${PROJECT}/wizard`);
    expect(await screen.findByRole("heading", { name: "הגדלים שמומלצים" })).toBeTruthy();
    expect(screen.getByText("מאוזן")).toBeTruthy();
    // the skipped answer and the assumption appear
    expect(screen.getByText(/זמן הצריכה דולג/)).toBeTruthy();
    expect(screen.getByText(/עלויות שהוזנו ידנית/)).toBeTruthy();
    expect(screen.getAllByText("הערכה").length).toBeGreaterThan(0);
    const save = screen.getAllByRole("link", { name: /שמירה כתכנון/ });
    expect(save.length).toBeGreaterThan(0);
    expect(save[0]!.getAttribute("href")).toContain(`estimate=1`);
  });

  it("runs from the summary and shows the result when the job is done", async () => {
    signedIn();
    const calls = api(wizardDto({ answers: completeAnswers }));
    renderRoutes([{ path: "/projects/:id/wizard", element: <WizardPage /> }], `/projects/${PROJECT}/wizard`);
    const user = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "סיכום התשובות" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "חשב את הגודל" }));
    expect(calls.some((c) => c.url.endsWith("/sizing-wizard/run") && c.method === "POST")).toBe(true);
    expect(await screen.findByRole("heading", { name: "הגדלים שמומלצים" })).toBeTruthy();
    const options = screen.getByText("מאוזן");
    expect(options).toBeTruthy();
    const section = screen.getByRole("region", { name: "הנחות ותשובות שדולגו" });
    expect(within(section).getByText(/מודל התחשבנות/)).toBeTruthy();
  });

  it("announces a save failure and stays on the question", async () => {
    signedIn();
    api(wizardDto({ answers: emptyAnswers, assumptions: [], confidence: "low" }), { put: 500 });
    renderRoutes([{ path: "/projects/:id/wizard", element: <WizardPage /> }], `/projects/${PROJECT}/wizard`);
    const user = userEvent.setup();
    await screen.findByRole("heading", { name: "מה מצב הנכס כיום?" });
    await user.click(screen.getByRole("radio", { name: "ללא מערכת סולארית וללא אגירה" }));
    await user.click(screen.getByRole("button", { name: "המשך" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "מה מצב הנכס כיום?" })).toBeTruthy();
  });
});
