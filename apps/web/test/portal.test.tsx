import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PortalPage } from "../src/pages/portal";
import { renderRoutes, stubApi, type Call } from "./render";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const TOKEN = "a".repeat(43);
const proposal = (over: Record<string, unknown> = {}) => ({
  companyName: "חברה בדויה",
  number: "2026-0001",
  version: 2,
  status: "viewed",
  validUntil: "2027-01-09",
  expired: false,
  html: "<!doctype html><html><body><p>מסמך ההצעה</p></body></html>",
  documentSha256: "ab".repeat(32),
  signed: null,
  signatureOtp: "off",
  otpTo: null,
  ...over,
});

function open() {
  return renderRoutes([{ path: "/p/:token", element: <PortalPage /> }], `/p/${TOKEN}`);
}

describe("customer portal", () => {
  it("shows the proposal and signs it with the name and consent", async () => {
    let signed = false;
    const calls = stubApi((c: Call) => {
      if (c.method === "POST") {
        signed = true;
        return {
          body: { status: "signed", signedAt: "2026-12-11T08:00:00Z", documentSha256: "ab".repeat(32) },
        };
      }
      return {
        body: signed
          ? proposal({ status: "signed", signed: { name: "חותם בדוי", at: "2026-12-11T08:00:00Z" } })
          : proposal(),
      };
    });
    open();
    expect(await screen.findByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.getByTitle("תצוגה של הצעת המחיר")).toBeTruthy();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "חתימה על ההצעה" }));
    expect(screen.getAllByText("שדה חובה")).toHaveLength(2);
    await user.type(screen.getByLabelText("שם מלא"), "חותם בדוי");
    await user.click(screen.getByLabelText("קראתי את ההצעה ואני מאשר/ת אותה"));
    await user.click(screen.getByRole("button", { name: "חתימה על ההצעה" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe(`/api/v1/portal/${TOKEN}/sign`);
    expect(post.body).toEqual({ name: "חותם בדוי", consent: true });
    expect(await screen.findByText(/נחתמה על ידי חותם בדוי/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "חתימה על ההצעה" })).toBeNull();
  });

  it("asks for the code sent by email when the company requires one (Q-08)", async () => {
    const calls = stubApi((c: Call) => {
      if (c.url.endsWith("/otp"))
        return { body: { sentTo: "s***@example.test", expiresAt: "2026-12-11T08:10:00Z" } };
      if (c.url.endsWith("/sign")) {
        return {
          body: { status: "signed", signedAt: "2026-12-11T08:00:00Z", documentSha256: "ab".repeat(32) },
        };
      }
      return { body: proposal({ signatureOtp: "email", otpTo: "s***@example.test" }) };
    });
    open();
    const user = userEvent.setup();
    expect(await screen.findByText(/נשלח קוד בן 6 ספרות לכתובת/)).toBeTruthy();
    await user.type(screen.getByLabelText("שם מלא"), "חותם בדוי");
    await user.click(screen.getByLabelText("קראתי את ההצעה ואני מאשר/ת אותה"));
    await user.click(screen.getByRole("button", { name: "חתימה על ההצעה" }));
    expect(screen.getByText("יש להקליד את הקוד בן 6 הספרות.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "שליחת קוד" }));
    expect(await screen.findByText(/הקוד נשלח אל/)).toBeTruthy();
    await user.type(screen.getByLabelText('הקוד מהדוא"ל'), "12a3456");
    await user.click(screen.getByRole("button", { name: "חתימה על ההצעה" }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith("/sign"))).toBe(true));
    expect(calls.find((c) => c.url.endsWith("/sign"))!.body).toEqual({
      name: "חותם בדוי",
      consent: true,
      otp: "123456",
    });
  });

  it("explains an invalid link in plain words", async () => {
    stubApi(() => ({
      status: 404,
      body: { error: { code: "LINK_NOT_FOUND", message: "This link is not valid." } },
    }));
    open();
    expect(await screen.findByText(/הקישור אינו בתוקף/)).toBeTruthy();
  });

  it("does not offer signing after the proposal expired", async () => {
    stubApi(() => ({ body: proposal({ expired: true }) }));
    open();
    expect(await screen.findByText(/תוקף ההצעה פג/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "חתימה על ההצעה" })).toBeNull();
  });
});
