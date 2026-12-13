import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  nextQuestion,
  normalizeWizard,
  sizingCandidates,
  SizingWizardAnswers,
  wizardQuestions,
  WIZARD_WIDE_PV_MAX_KWP,
  type WizardProject,
  type WizardRegulation,
} from "../src/index";

const project: WizardProject = {
  customer: { kind: "business", vatReclaim: true },
  site: { roofAreaM2: null, existingKwp: 0, connectionAmps: null, connectionPhases: null },
  settings: { m2PerKwp: 5.5, battery: { depthOfDischarge: 0.95, cRate: 0.5 } },
  profiles: [],
  catalog: { available: false, panelId: null, batteryId: null, priceListId: null },
};

const regulation: WizardRegulation = {
  vatRate: 0.18,
  billTariff: {
    agorotPerKwh: 53.83,
    source: "EA-TARIFF-BOOK-2026-07",
    confidence: "medium",
  },
};

const base = {
  state: "none" as const,
  goals: ["bill", "sale"] as const,
  propertyType: "business" as const,
  consumption: { kind: "annual" as const, annualKwh: 100_000 },
  site: { areaM2: 100 },
  connection: { kind: "3x25" as const },
  budget: { maxIls: 100_000, includesVat: true, loan: null },
  vat: "yes" as const,
  costSource: "manual" as const,
  costs: {
    pvPerKwp: 2_600,
    storagePerKwh: 1_400,
    pvFixed: 0,
    storageFixed: 0,
    otherFixed: 0,
  },
};

const answers = (over: Record<string, unknown> = {}) => SizingWizardAnswers.parse({ v: 1, ...base, ...over });

describe("sizing wizard: next question", () => {
  it("starts with the state, and asks about the existing system only when there is one", () => {
    expect(nextQuestion(SizingWizardAnswers.parse({ v: 1 }))).toBe("state");
    const pv = SizingWizardAnswers.parse({ v: 1, state: "pv", skipped: ["existingPv"] });
    expect(wizardQuestions(pv).slice(0, 2)).toEqual(["state", "existingPv"]);
    expect(nextQuestion(pv)).toBe("goals");
    const both = SizingWizardAnswers.parse({ v: 1, state: "both" });
    expect(wizardQuestions(both).slice(0, 3)).toEqual(["state", "existingPv", "existingStorage"]);
  });

  it("asks for the property size only when the consumption is unknown or skipped", () => {
    const unknown = SizingWizardAnswers.parse({ v: 1, consumption: { kind: "unknown" } });
    expect(wizardQuestions(unknown)).toContain("size");
    const skipped = SizingWizardAnswers.parse({ v: 1, skipped: ["consumption"] });
    expect(wizardQuestions(skipped)).toContain("size");
    const annual = SizingWizardAnswers.parse({ v: 1, consumption: { kind: "annual", annualKwh: 1 } });
    expect(wizardQuestions(annual)).not.toContain("size");
  });

  it("asks for backup only for the backup and Shabbat goals, and for costs only without a catalog", () => {
    const plain = SizingWizardAnswers.parse({ v: 1 });
    expect(wizardQuestions(plain)).not.toContain("backup");
    expect(wizardQuestions(plain)).not.toContain("costs");
    const backup = SizingWizardAnswers.parse({ v: 1, goals: ["bill", "backup"] });
    expect(wizardQuestions(backup)).toContain("backup");
    const manual = SizingWizardAnswers.parse({ v: 1, costSource: "manual" });
    expect(wizardQuestions(manual)).toContain("costs");
    const catalog = SizingWizardAnswers.parse({ v: 1, costSource: "catalog" });
    expect(wizardQuestions(catalog)).not.toContain("costs");
  });

  it("is complete only when every applicable question is answered or skipped", () => {
    const all = SizingWizardAnswers.parse({ v: 1, ...base, skipped: ["size", "timing"] });
    expect(nextQuestion(all)).toBeNull();
    const missing = SizingWizardAnswers.parse({ v: 1, ...base });
    expect(nextQuestion(missing)).toBe("timing");
  });
});

describe("sizing wizard: normalize", () => {
  it("keeps the result inside the roof and the connection, with a wide storage search", () => {
    const plan = normalizeWizard(answers(), project, regulation);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    // 100 m² at 5.5 m²/kWp → 18 kWp; 3×25 A → 17.3 kVA; the tighter one wins
    expect(plan.input.pv.maxKwp).toBe(17);
    expect(plan.input.pv.stepKwp).toBe(2);
    expect(plan.limits.roofKwp).toBe(18);
    expect(plan.limits.connectionKva).toBeCloseTo(17.32, 1);
    expect(plan.input.storage.maxKwh).toBe(100);
    expect(plan.input.storage.stepKwh).toBe(5);
    // the budget is 100,000 ₪ including VAT, and the customer reclaims VAT, so the ex-VAT budget is the same
    expect(plan.input.budgetExVat).toBe(100_000);
    expect(plan.confidence).toBe("medium");
    expect(plan.assumptions.map((a) => a.code)).toEqual(
      expect.arrayContaining(["METERING", "COSTS_MANUAL", "BUDGET"]),
    );
    // the scan always includes its maximum
    expect(sizingCandidates(plan.input).pv.at(-1)).toBe(plan.input.pv.maxKwp);
  });

  it("never exceeds the roof or the connection, whatever the sizes", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 50, max: 1000 }),
        fc.integer({ min: 25, max: 100 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        (areaM2, amps, annualKwh) => {
          const a = answers({
            site: { areaM2 },
            connection: { kind: "other", amps },
            consumption: { kind: "annual", annualKwh },
            budget: undefined,
            vat: "no",
          });
          const plan = normalizeWizard(a, project, regulation);
          expect(plan.ok).toBe(true);
          if (!plan.ok) return;
          const roofCap = Math.floor(areaM2 / project.settings.m2PerKwp);
          const connectionCap = Math.floor((Math.sqrt(3) * 400 * amps) / 1000);
          expect(plan.input.pv.maxKwp).toBeLessThanOrEqual(roofCap);
          expect(plan.input.pv.maxKwp).toBeLessThanOrEqual(connectionCap);
          expect(sizingCandidates(plan.input).pv.at(-1)).toBe(plan.input.pv.maxKwp);
        },
      ),
      { numRuns: 40 },
    );
  });

  it("lists every skipped answer as an assumption and lowers the confidence", () => {
    const a = SizingWizardAnswers.parse({
      v: 1,
      ...base,
      skipped: ["site", "connection", "budget", "vat"],
      site: undefined,
      connection: undefined,
      budget: undefined,
      vat: undefined,
    });
    const plan = normalizeWizard(a, project, regulation);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const codes = plan.assumptions.map((x) => x.code);
    expect(codes).toEqual(
      expect.arrayContaining(["SITE_SKIPPED", "CONNECTION_SKIPPED", "BUDGET_SKIPPED", "VAT_SKIPPED"]),
    );
    expect(plan.confidence).toBe("low");
    expect(plan.input.pv.maxKwp).toBe(WIZARD_WIDE_PV_MAX_KWP);
    expect(plan.input.budgetExVat).toBeUndefined();
    expect(plan.flags).toEqual(expect.arrayContaining(["SURVEY_NEEDED", "CONNECTION_UNKNOWN"]));
  });

  it("is confident only with a meter file, a known area and a known connection", () => {
    const a = SizingWizardAnswers.parse({
      v: 1,
      ...base,
      consumption: { kind: "iec", profileId: "00000000-0000-4000-8000-000000000001" },
    });
    const plan = normalizeWizard(
      a,
      { ...project, profiles: [{ id: "00000000-0000-4000-8000-000000000001", name: "מונה בדוי" }] },
      regulation,
    );
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.confidence).toBe("high");
    expect(plan.input.load.kind).toBe("meter");
  });

  it("converts a monthly bill to annual kWh with the official flat tariff", () => {
    const a = SizingWizardAnswers.parse({
      v: 1,
      ...base,
      consumption: { kind: "bill", monthlyIls: 1_000, includesVat: true },
    });
    const plan = normalizeWizard(a, project, regulation);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    // 1,000 ₪ × 12 / 1.18 VAT / 0.5383 ₪ per kWh
    expect(plan.input.load.kind).toBe("annual");
    if (plan.input.load.kind === "annual") expect(plan.input.load.annualKwh).toBeCloseTo(18_892, 0);
    expect(plan.assumptions.map((x) => x.code)).toContain("BILL_TO_KWH");
    expect(plan.confidence).toBe("low");
  });

  it("estimates an unknown consumption from the property size, and says so", () => {
    const a = SizingWizardAnswers.parse({
      v: 1,
      ...base,
      propertyType: "residential",
      consumption: { kind: "unknown" },
      size: { residents: 4 },
    });
    const plan = normalizeWizard(a, project, regulation);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    if (plan.input.load.kind === "annual") expect(plan.input.load.annualKwh).toBe(6_400);
    expect(plan.assumptions.map((x) => x.code)).toContain("CONSUMPTION_ESTIMATED");
    expect(plan.confidence).toBe("low");
    // with the size skipped, a documented default for the property kind is used and labelled an estimate
    const skippedSize = normalizeWizard(
      SizingWizardAnswers.parse({
        v: 1,
        ...base,
        consumption: { kind: "unknown" },
        size: undefined,
        skipped: ["size"],
      }),
      project,
      regulation,
    );
    expect(skippedSize.ok).toBe(true);
    if (skippedSize.ok && skippedSize.input.load.kind === "annual") {
      expect(skippedSize.input.load.annualKwh).toBe(30_000);
    }
    expect(skippedSize.assumptions.map((x) => x.code)).toContain("CONSUMPTION_ESTIMATED");
    expect(skippedSize.assumptions.map((x) => x.code)).toContain("SIZE_SKIPPED");
  });

  it("turns the backup need into a storage floor", () => {
    const a = SizingWizardAnswers.parse({
      v: 1,
      ...base,
      goals: ["bill", "backup"],
      backup: { criticalKw: 2, hours: 4 },
    });
    const plan = normalizeWizard(a, project, regulation);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.input.minStorageKwh).toBe(9);
    expect(plan.input.storage.maxKwh).toBe(20);
    expect(plan.assumptions.map((x) => x.code)).toContain("BACKUP");
    const skipped = SizingWizardAnswers.parse({
      v: 1,
      ...base,
      goals: ["bill", "backup"],
      skipped: ["backup"],
      backup: undefined,
    });
    const p2 = normalizeWizard(skipped, project, regulation);
    expect(p2.ok).toBe(true);
    if (!p2.ok) return;
    expect(p2.input.minStorageKwh).toBeUndefined();
    expect(p2.flags).toContain("NO_BACKUP_SIZING");
    expect(p2.assumptions.map((x) => x.code)).toContain("BACKUP_SKIPPED");
  });

  it("uses the catalog's prices when it is available, and refuses without a cost otherwise", () => {
    const catalogProject: WizardProject = {
      ...project,
      catalog: {
        available: true,
        panelId: "panel-1",
        batteryId: "battery-1",
        priceListId: "list-1",
      },
    };
    const a = SizingWizardAnswers.parse({ v: 1, ...base, costSource: "catalog", costs: undefined });
    const plan = normalizeWizard(a, catalogProject, regulation);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.input.catalog).toMatchObject({ panelId: "panel-1", batteryId: "battery-1" });
    expect(plan.input.costs.pvPerKwp).toBe(0);
    expect(plan.assumptions.map((x) => x.code)).toContain("COSTS_CATALOG");
    const noCosts = normalizeWizard(
      SizingWizardAnswers.parse({ v: 1, ...base, costs: { pvPerKwp: 0 } }),
      project,
      regulation,
    );
    expect(noCosts).toMatchObject({ ok: false, code: "COSTS_REQUIRED" });
  });

  it("maps the five property kinds to the engine's profiles, and says when it uses a proxy", () => {
    const kinds = [
      ["residential", "private_home"],
      ["business", "office"],
      ["institution", "school"],
      ["agricultural", "industrial_day"],
      ["industrial", "industrial_day"],
    ] as const;
    for (const [kind, propertyType] of kinds) {
      const a = answers({ propertyType: kind, consumption: { kind: "annual", annualKwh: 50_000 } });
      const plan = normalizeWizard(a, project, regulation);
      expect(plan.ok).toBe(true);
      if (!plan.ok) continue;
      if (plan.input.load.kind === "annual") expect(plan.input.load.propertyType).toBe(propertyType);
      if (kind === "institution" || kind === "agricultural") {
        expect(plan.assumptions.map((x) => x.code)).toContain("PROPERTY_PROFILE_PROXY");
      }
    }
  });
});
