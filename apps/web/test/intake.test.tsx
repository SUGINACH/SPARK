import type { IntakeForm, IntakeLinkDto } from "@spark/api-client";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IntakePage } from "../src/pages/intake";
import { IntakeLinks } from "../src/pages/project-files";
import { renderRoutes, renderWithApp, signedIn, stubApi } from "./render";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const TOKEN = "T".repeat(43);
const PROJECT = "00000000-0000-4000-8000-0000000000a1";

const form = (over: Partial<IntakeForm> = {}): IntakeForm => ({
  status: "open",
  reference: "AB12CD34",
  company: { name: "סולאר בדוי", accent: null },
  customerName: "ישיבה בדויה",
  projectTitle: "גג",
  expiresAt: "2027-01-10T00:00:00.000Z",
  submittedAt: null,
  draft: {},
  files: [],
  maxFiles: 20,
  ...over,
});

const page = () => renderRoutes([{ path: "/d/:token", element: <IntakePage /> }], `/d/${TOKEN}`);

describe("the customer's data form", () => {
  it("sends the bills with the customer's consent, and shows a receipt", async () => {
    const calls = stubApi((c) =>
      c.method === "POST"
        ? { body: { status: "submitted", reference: "AB12CD34", submittedAt: "2026-12-11T10:00:00.000Z" } }
        : { body: form() },
    );
    page();
    const user = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "נתוני צריכת חשמל לסולאר בדוי" })).toBeTruthy();
    expect((screen.getByLabelText("שם") as HTMLInputElement).value).toBe("ישיבה בדויה");
    await user.type(screen.getByLabelText(/טלפון/), "050-0000000");
    await user.selectOptions(screen.getByLabelText("מסלול התעריף"), "tou");
    await user.selectOptions(screen.getByLabelText("סוג הנכס"), "yeshiva_dormitory");
    await user.type(screen.getAllByLabelText(/^קוט"ש /)[0]!, "1200");

    await user.click(screen.getByRole("button", { name: "שליחה" }));
    expect(screen.getByText("כדי לשלוח, יש לאשר את הסכמת הפרטיות.")).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);

    await user.click(screen.getByLabelText(/אני מסכים\/ה/));
    await user.click(screen.getByRole("button", { name: "שליחה" }));
    expect(await screen.findByRole("heading", { name: "הנתונים נשלחו" })).toBeTruthy();
    expect(screen.getByText(/AB12CD34/)).toBeTruthy();
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe(`/api/v1/intake/${TOKEN}/submit`);
    expect(post.body).toMatchObject({
      consent: true,
      contact: { name: "ישיבה בדויה", phone: "050-0000000" },
      propertyType: "yeshiva_dormitory",
      tariff: "tou",
      meter: "unknown",
      bills: [{ months: [1], kwh: 1200 }],
      devices: [],
    });
  });

  it("keeps a draft to come back to, and tells when the link has expired or is not valid", async () => {
    const calls = stubApi((c) => (c.method === "PUT" ? { body: { saved: true } } : { body: form() }));
    page();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/משהו שחשוב שנדע/), "פנימייה");
    await user.click(screen.getByRole("button", { name: "שמירה והמשך אחר כך" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({ draft: { notes: "פנימייה" } });
    cleanup();

    stubApi(() => ({ body: form({ status: "expired" }) }));
    page();
    expect(await screen.findByText("תוקף הקישור פג. אפשר לבקש קישור חדש מסולאר בדוי.")).toBeTruthy();
    cleanup();

    stubApi(() => ({ status: 404, body: { error: { code: "LINK_NOT_FOUND", message: "x" } } }));
    page();
    expect(await screen.findByText(/הקישור לא תקף/)).toBeTruthy();
  });
});

describe("data-form links on the project", () => {
  beforeEach(signedIn);

  it("makes a link to copy, and shows what a customer sent", async () => {
    const sent: IntakeLinkDto = {
      id: "00000000-0000-4000-8000-0000000000f1",
      status: "submitted",
      reference: "00000000",
      createdAt: "2026-12-01T00:00:00.000Z",
      expiresAt: "2026-12-31T00:00:00.000Z",
      submittedAt: "2026-12-05T00:00:00.000Z",
      submission: { contact: { name: "גבאי בדוי" }, tariff: "tou", meter: "smart", notes: "בין הזמנים" },
      files: 2,
    };
    const calls = stubApi((c) =>
      c.url.endsWith("/v1/email/status")
        ? { body: { enabled: false } }
        : c.method === "POST"
          ? {
              status: 201,
              body: {
                ...sent,
                status: "open",
                submission: null,
                token: TOKEN,
                path: `/d/${TOKEN}`,
                emailed: false,
              },
            }
          : { body: { items: [sent] } },
    );
    renderWithApp(<IntakeLinks projectId={PROJECT} canEdit />);
    const user = userEvent.setup();
    await user.click(await screen.findByText("מה הלקוח שלח"));
    expect(screen.getByText("גבאי בדוי")).toBeTruthy();
    expect(screen.getByText('תעו"ז (לפי שעות)')).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "יצירת קישור לטופס" }));
    expect(await screen.findByText(`${window.location.origin}/d/${TOKEN}`)).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")).toMatchObject({
      url: `/api/v1/projects/${PROJECT}/intake-links`,
      body: {},
    });
    const share = screen.getByRole("link", { name: "שליחה בוואטסאפ" });
    expect(within(share.parentElement!).getByRole("button", { name: "העתקה" })).toBeTruthy();
  });
});
