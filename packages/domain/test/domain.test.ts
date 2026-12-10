import { describe, expect, it } from "vitest";
import { CustomerInput, hasPermission, ProjectStage, STAGE_TRANSITIONS } from "../src/index";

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
