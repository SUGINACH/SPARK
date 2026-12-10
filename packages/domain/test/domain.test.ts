import { describe, expect, it } from "vitest";
import {
  CompanySettings,
  CustomerInput,
  DEFAULT_COMPANY_SETTINGS,
  DesignInput,
  hasPermission,
  ProjectStage,
  STAGE_TRANSITIONS,
} from "../src/index";

describe("domain rules", () => {
  it("grants permissions by role", () => {
    expect(hasPermission(["viewer"], "customers:read")).toBe(true);
    expect(hasPermission(["viewer"], "customers:write")).toBe(false);
    expect(hasPermission(["sales", "viewer"], "customers:write")).toBe(true);
    expect(hasPermission(["engineer"], "audit:read")).toBe(false);
  });

  it("validates customers", () => {
    expect(CustomerInput.safeParse({ kind: "business", name: "חברה בדויה", vatReclaim: true }).success).toBe(
      true,
    );
    expect(CustomerInput.safeParse({ kind: "business", name: "", vatReclaim: true }).success).toBe(false);
    expect(CustomerInput.safeParse({ kind: "x", name: "a", vatReclaim: true }).success).toBe(false);
    expect(
      CustomerInput.safeParse({ kind: "individual", name: "a", vatReclaim: false, phone: "050-1234567" })
        .success,
    ).toBe(true);
    expect(
      CustomerInput.safeParse({ kind: "individual", name: "a", vatReclaim: false, phone: "abc" }).success,
    ).toBe(false);
  });

  it("defines a transition list for every stage, pointing to known stages", () => {
    for (const stage of ProjectStage.options) {
      for (const next of STAGE_TRANSITIONS[stage]) expect(ProjectStage.options).toContain(next);
    }
    expect(STAGE_TRANSITIONS.operation).toEqual([]);
  });
});

describe("company settings", () => {
  it("fills every default from an empty object", () => {
    expect(DEFAULT_COMPANY_SETTINGS.production.yieldKwhPerKwp).toBe(1600);
    expect(DEFAULT_COMPANY_SETTINGS.battery.depthOfDischarge).toBe(0.95);
    expect(DEFAULT_COMPANY_SETTINGS.finance.horizonYears).toBe(25);
    expect(DEFAULT_COMPANY_SETTINGS.proposals.discountApprovalThreshold).toBe(0);
  });

  it("keeps given values and fills the rest of a partial section", () => {
    const s = CompanySettings.parse({ finance: { discountRate: 0.06 } });
    expect(s.finance.discountRate).toBe(0.06);
    expect(s.finance.horizonYears).toBe(25);
  });
});

describe("design input", () => {
  it("defaults the battery to none and the loan to none", () => {
    const d = DesignInput.parse({
      name: "חלופה א",
      load: { kind: "annual", annualKwh: 150_000, propertyType: "yeshiva_dormitory" },
      system: { kwp: 100 },
      metering: "selfConsumptionSurplus",
      capexExVat: { pv: 260_000 },
    });
    expect(d.system.batteryKwh).toBe(0);
    expect(d.loan).toBeNull();
    expect(d.fitTrack).toBe("staircase");
  });

  it("rejects an unknown property type", () => {
    const r = DesignInput.safeParse({
      name: "x",
      load: { kind: "annual", annualKwh: 1, propertyType: "castle" },
      system: { kwp: 1 },
      metering: "fullSale",
      capexExVat: { pv: 1 },
    });
    expect(r.success).toBe(false);
  });
});
