import { z } from "zod";
import type { DesignLoad, PropertyType, SizingInputParsed } from "./index";
import { Id } from "./primitives";

/**
 * The sizing wizard (אשף מידוד): a question-and-answer front end to the sizing search. Every answer is
 * optional; a skipped question falls back to a documented default and is listed in the result's
 * assumptions. `nextQuestion` is pure, so the web app can walk one question at a time and the API can
 * refuse a run that is not complete.
 */

export const WizardState = z.enum(["none", "pv", "storage", "both"]);
export type WizardState = z.infer<typeof WizardState>;

export const WizardGoal = z.enum(["bill", "sale", "backup", "shabbat", "independence"]);
export type WizardGoal = z.infer<typeof WizardGoal>;

export const WizardPropertyKind = z.enum([
  "residential",
  "business",
  "institution",
  "agricultural",
  "industrial",
]);
export type WizardPropertyKind = z.infer<typeof WizardPropertyKind>;

export const WizardTiming = z.enum(["day", "eveningNight", "aroundTheClock", "shabbat"]);
export type WizardTiming = z.infer<typeof WizardTiming>;

export const WizardRoofType = z.enum(["flat", "pitched", "other"]);
export const WizardShading = z.enum(["none", "partial", "heavy"]);
export const WizardVat = z.enum(["yes", "no"]);
export const WizardCostSource = z.enum(["catalog", "manual"]);
export type WizardCostSource = z.infer<typeof WizardCostSource>;

export const WizardQuestionId = z.enum([
  "state",
  "existingPv",
  "existingStorage",
  "goals",
  "propertyType",
  "consumption",
  "size",
  "timing",
  "site",
  "connection",
  "backup",
  "budget",
  "vat",
  "costs",
]);
export type WizardQuestionId = z.infer<typeof WizardQuestionId>;

export const ExistingPv = z.object({
  kwp: z.number().positive().max(100_000).optional(),
  inverterKva: z.number().positive().max(100_000).optional(),
  year: z.number().int().min(1980).max(2200).optional(),
  arrangement: z.enum(["netMetering", "selfConsumptionSurplus", "fullSale"]).optional(),
  /** The helper: panels × watts, when the DC kWp is not known. */
  panelCount: z.number().int().positive().max(100_000).optional(),
  panelWatts: z.number().positive().max(100_000).optional(),
});

export const ExistingStorage = z.object({
  usableKwh: z.number().positive().max(1_000_000).optional(),
  powerKw: z.number().positive().max(100_000).optional(),
  year: z.number().int().min(1980).max(2200).optional(),
});

export const WizardConsumption = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("iec"), profileId: Id }),
  z.object({ kind: z.literal("annual"), annualKwh: z.number().positive().max(1_000_000_000) }),
  z.object({
    kind: z.literal("bill"),
    monthlyIls: z.number().positive().max(100_000_000),
    includesVat: z.boolean().default(true),
  }),
  z.object({ kind: z.literal("unknown") }),
]);
export type WizardConsumption = z.infer<typeof WizardConsumption>;

export const WizardSite = z.object({
  areaM2: z.number().positive().max(1_000_000).optional(),
  roofType: WizardRoofType.optional(),
  shading: WizardShading.optional(),
});

export const WizardConnection = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("3x25") }),
  z.object({ kind: z.literal("3x40") }),
  z.object({ kind: z.literal("3x63") }),
  z.object({ kind: z.literal("other"), amps: z.number().positive().max(10_000) }),
  z.object({ kind: z.literal("unknown") }),
]);
export type WizardConnection = z.infer<typeof WizardConnection>;

export const WizardBackup = z.object({
  criticalKw: z.number().positive().max(100_000),
  hours: z.number().positive().max(168),
});

export const WizardBudget = z.object({
  maxIls: z.number().positive().max(1_000_000_000),
  includesVat: z.boolean().default(true),
  loan: z
    .object({ rate: z.number().min(0).max(0.3), years: z.number().int().min(1).max(30) })
    .nullable()
    .default(null),
});

export const WizardCosts = z.object({
  /** Shekels before VAT. */
  pvPerKwp: z.number().min(0).max(1_000_000).default(0),
  storagePerKwh: z.number().min(0).max(1_000_000).default(0),
  pvFixed: z.number().min(0).max(100_000_000).default(0),
  storageFixed: z.number().min(0).max(100_000_000).default(0),
  otherFixed: z.number().min(0).max(100_000_000).default(0),
});

export const WizardSize = z.object({
  floorAreaM2: z.number().positive().max(1_000_000).optional(),
  residents: z.number().int().positive().max(10_000).optional(),
});

/** Everything the wizard knows. `v` makes a future change of the shape detectable. */
export const SizingWizardAnswers = z.object({
  v: z.literal(1),
  state: WizardState.optional(),
  existingPv: ExistingPv.optional(),
  existingStorage: ExistingStorage.optional(),
  goals: z.array(WizardGoal).min(1).optional(),
  propertyType: WizardPropertyKind.optional(),
  consumption: WizardConsumption.optional(),
  size: WizardSize.optional(),
  timing: WizardTiming.optional(),
  site: WizardSite.optional(),
  connection: WizardConnection.optional(),
  backup: WizardBackup.optional(),
  budget: WizardBudget.optional(),
  vat: WizardVat.optional(),
  costSource: WizardCostSource.optional(),
  costs: WizardCosts.optional(),
  skipped: z.array(WizardQuestionId).max(WizardQuestionId.options.length).default([]),
});
export type SizingWizardAnswers = z.infer<typeof SizingWizardAnswers>;
export type SizingWizardAnswersInput = z.input<typeof SizingWizardAnswers>;

/** The questions that apply to these answers, in the order the wizard asks them. */
export function wizardQuestions(a: SizingWizardAnswers): WizardQuestionId[] {
  const q: WizardQuestionId[] = ["state"];
  if (a.state === "pv" || a.state === "both") q.push("existingPv");
  if (a.state === "storage" || a.state === "both") q.push("existingStorage");
  q.push("goals", "propertyType", "consumption");
  if (a.consumption?.kind === "unknown" || a.consumption === undefined) q.push("size");
  if (a.consumption?.kind !== "iec") q.push("timing");
  q.push("site", "connection");
  if (a.goals?.includes("backup") || a.goals?.includes("shabbat")) q.push("backup");
  q.push("budget", "vat");
  if (a.costSource === "manual") q.push("costs");
  return q;
}

function answered(a: SizingWizardAnswers, id: WizardQuestionId): boolean {
  switch (id) {
    case "state":
      return a.state !== undefined;
    case "existingPv":
      return a.existingPv !== undefined;
    case "existingStorage":
      return a.existingStorage !== undefined;
    case "goals":
      return a.goals !== undefined;
    case "propertyType":
      return a.propertyType !== undefined;
    case "consumption":
      return a.consumption !== undefined;
    case "size":
      return a.size !== undefined;
    case "timing":
      return a.timing !== undefined;
    case "site":
      return a.site !== undefined;
    case "connection":
      return a.connection !== undefined;
    case "backup":
      return a.backup !== undefined;
    case "budget":
      return a.budget !== undefined;
    case "vat":
      return a.vat !== undefined;
    case "costs":
      return a.costs !== undefined;
  }
}

/** The first question that applies, was not answered and was not skipped; null when the wizard is complete. */
export function nextQuestion(a: SizingWizardAnswers): WizardQuestionId | null {
  return wizardQuestions(a).find((id) => !answered(a, id) && !a.skipped.includes(id)) ?? null;
}

export type WizardConfidence = "high" | "medium" | "low";

export type WizardFlag =
  | "SURVEY_NEEDED"
  | "CONNECTION_UNKNOWN"
  | "EXISTING_PV_CONFIRM"
  | "NO_BACKUP_SIZING"
  | "EXISTING_STORAGE_IGNORED"
  | "SHABBAT_NOTE"
  | "NO_ROOF_LIMIT"
  | "STATE_SKIPPED";

export type WizardAssumptionCode =
  | "STATE_SKIPPED"
  | "EXISTING_PV"
  | "EXISTING_PV_UNKNOWN"
  | "EXISTING_PV_SKIPPED"
  | "EXISTING_STORAGE_IGNORED"
  | "GOALS_SKIPPED"
  | "METERING"
  | "PROPERTY_TYPE_SKIPPED"
  | "PROPERTY_PROFILE_PROXY"
  | "CONSUMPTION_SKIPPED"
  | "CONSUMPTION_ESTIMATED"
  | "SIZE_SKIPPED"
  | "BILL_TO_KWH"
  | "TIMING_SKIPPED"
  | "TIMING_PROFILE"
  | "SITE_SKIPPED"
  | "ROOF_FROM_SITE"
  | "ROOF_TYPE"
  | "SHADING"
  | "CONNECTION_SKIPPED"
  | "CONNECTION_FROM_SITE"
  | "CONNECTION_OTHER_3_PHASES"
  | "BACKUP"
  | "BACKUP_SKIPPED"
  | "BUDGET"
  | "BUDGET_SKIPPED"
  | "LOAN_FULL"
  | "VAT_SKIPPED"
  | "COSTS_CATALOG"
  | "COSTS_MANUAL"
  | "INVERTER_DC_AC";

export interface WizardAssumption {
  code: WizardAssumptionCode;
  params?: Record<string, string | number>;
}

export type WizardErrorCode =
  | "COSTS_REQUIRED"
  | "CATALOG_REQUIRED"
  | "SIZE_REQUIRED"
  | "BILL_TARIFF_MISSING"
  | "PROFILE_REQUIRED"
  | "NO_PV_SPACE";

export interface WizardProject {
  customer: { kind: "individual" | "business" | "nonProfit"; vatReclaim: boolean };
  site: {
    roofAreaM2: number | null;
    existingKwp: number | null;
    connectionAmps: number | null;
    connectionPhases: number | null;
  } | null;
  settings: { m2PerKwp: number; battery: { depthOfDischarge: number; cRate: number } };
  /** The project's saved meter files, for the IEC-file answer. */
  profiles: { id: string; name: string }[];
  catalog: {
    available: boolean;
    panelId: string | null;
    batteryId: string | null;
    priceListId: string | null;
  };
}

export interface WizardRegulation {
  vatRate: number;
  /** The current flat residential tariff, for the "monthly bill in ₪" answer. */
  billTariff: { agorotPerKwh: number; source: string; confidence: string } | null;
}

export interface WizardLimits {
  /** The PV the roof allows, or null when no roof area is known. */
  roofKwp: number | null;
  /** The grid connection's capacity in kVA, or null when unknown. */
  connectionKva: number | null;
  budgetExVat: number | null;
  storageMaxKwh: number;
}

export interface WizardContext {
  site: { existingKwp: number; connectionAmps: number | null; connectionPhases: number | null };
  customer: { vatReclaim: boolean };
}

export type WizardPlan =
  | {
      ok: true;
      input: SizingInputParsed;
      context: WizardContext;
      assumptions: WizardAssumption[];
      confidence: WizardConfidence;
      flags: WizardFlag[];
      limits: WizardLimits;
      propertyKind: WizardPropertyKind;
    }
  | {
      ok: false;
      code: WizardErrorCode;
      message: string;
      assumptions: WizardAssumption[];
      confidence: WizardConfidence;
      flags: WizardFlag[];
      limits: WizardLimits;
    };

/**
 * Assumptions, not official values (D-13): used only when the consumption is unknown and the customer gives
 * the property's size. They are shown with the result as assumptions and set confidence to low. A company
 * that has measured values should enter the annual kWh or a bill instead.
 */
export const WIZARD_KWH_PER_M2: Record<WizardPropertyKind, number> = {
  residential: 50,
  business: 120,
  institution: 80,
  agricultural: 100,
  industrial: 150,
};
/** kWh a year per resident, for a home whose floor area is not known. */
export const WIZARD_KWH_PER_RESIDENT = 1600;
/**
 * A year's consumption by property kind when neither a meter file, an annual total, a bill nor the property's
 * size is known. An assumption, not a measured value: the result is marked "estimate" and low confidence.
 */
export const WIZARD_DEFAULT_ANNUAL_KWH: Record<WizardPropertyKind, number> = {
  residential: 8_000,
  business: 30_000,
  institution: 20_000,
  agricultural: 50_000,
  industrial: 100_000,
};

/** A wide search when no roof or connection limits it; a search bound, not a physical limit. */
export const WIZARD_WIDE_PV_MAX_KWP = 100;
/** A wide storage search (kWh) when no backup floor calls for more. */
export const WIZARD_WIDE_STORAGE_MAX_KWH = 100;
/** The DC/AC ratio used to state an inverter's kVA when the catalog does not price one. */
export const WIZARD_DC_AC_RATIO = 1.3;

const PROPERTY_TYPE_OF: Record<WizardPropertyKind, PropertyType> = {
  residential: "private_home",
  business: "office",
  institution: "school",
  agricultural: "industrial_day",
  industrial: "industrial_day",
};

const PROPERTY_TYPE_LABEL: Record<WizardPropertyKind, string> = {
  residential: "private_home",
  business: "office",
  institution: "school",
  agricultural: "industrial_day",
  industrial: "industrial_day",
};

const TIMING_PROFILE: Record<WizardTiming, PropertyType> = {
  day: "private_home",
  eveningNight: "private_home",
  aroundTheClock: "hotel",
  shabbat: "synagogue",
};

/** A round step that gives about 15 PV sizes. */
export function wizardStep(max: number): number {
  const raw = max / 15;
  for (const s of [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500]) if (raw <= s) return s;
  return 1000;
}

function connectionKva(amps: number | null, phases: number | null): number | null {
  if (!amps || (phases !== 1 && phases !== 3)) return null;
  return phases === 3 ? (Math.sqrt(3) * 400 * amps) / 1000 : (230 * amps) / 1000;
}

function isApplicable(a: SizingWizardAnswers, id: WizardQuestionId): boolean {
  return wizardQuestions(a).includes(id);
}

function skippedCount(a: SizingWizardAnswers): number {
  return a.skipped.filter((id) => isApplicable(a, id)).length;
}

function confidenceOf(
  a: SizingWizardAnswers,
  loadKind: "iec" | "annual" | "unknown" | "bill",
  areaKnown: boolean,
  connectionKnown: boolean,
  existingKnown: boolean,
): WizardConfidence {
  const skips = skippedCount(a) + (a.consumption === undefined ? 1 : 0);
  if (loadKind === "iec" && areaKnown && connectionKnown && existingKnown && skips === 0) return "high";
  if (
    skips > 0 ||
    loadKind === "unknown" ||
    loadKind === "bill" ||
    !areaKnown ||
    !connectionKnown ||
    !existingKnown
  )
    return "low";
  return "medium";
}

/**
 * Turns the answers into a sizing input, the context the job needs and the assumptions the result must show.
 * Pure: the same answers, project and regulation always give the same plan.
 */
export function normalizeWizard(a: SizingWizardAnswers, p: WizardProject, r: WizardRegulation): WizardPlan {
  const assumptions: WizardAssumption[] = [];
  const flags = new Set<WizardFlag>();
  const assumption = (code: WizardAssumptionCode, params?: Record<string, string | number>) => {
    if (!assumptions.some((x) => x.code === code)) assumptions.push(params ? { code, params } : { code });
  };
  const fail = (code: WizardErrorCode, message: string, limits: WizardLimits): WizardPlan => ({
    ok: false,
    code,
    message,
    assumptions,
    confidence: "low",
    flags: [...flags],
    limits,
  });

  if (a.skipped.includes("state")) {
    flags.add("STATE_SKIPPED");
    assumption("STATE_SKIPPED");
  }
  const existingPvAnswered = a.state === "pv" || a.state === "both";
  const existingStorageAnswered = a.state === "storage" || a.state === "both";
  let existingKwp = 0;
  let existingKnown = true;
  if (existingPvAnswered) {
    if (a.existingPv?.kwp) {
      existingKwp = a.existingPv.kwp;
      assumption("EXISTING_PV", { kwp: a.existingPv.kwp });
    } else if (a.existingPv?.panelCount && a.existingPv.panelWatts) {
      existingKwp = (a.existingPv.panelCount * a.existingPv.panelWatts) / 1000;
      assumption("EXISTING_PV", { kwp: Math.round(existingKwp * 10) / 10 });
    } else {
      existingKwp = p.site?.existingKwp ?? 0;
      existingKnown = false;
      flags.add("EXISTING_PV_CONFIRM");
      if (a.skipped.includes("existingPv")) assumption("EXISTING_PV_SKIPPED");
      else assumption("EXISTING_PV_UNKNOWN");
    }
  }
  if (existingStorageAnswered) {
    flags.add("EXISTING_STORAGE_IGNORED");
    assumption("EXISTING_STORAGE_IGNORED");
  }

  const goals: WizardGoal[] = a.goals ?? ["bill", "sale"];
  if (!a.goals && a.skipped.includes("goals")) assumption("GOALS_SKIPPED");
  const hasShabbat = goals.includes("shabbat");
  const hasBackup = goals.includes("backup");
  const holyBackup = hasShabbat;
  if (hasShabbat) flags.add("SHABBAT_NOTE");

  let metering: SizingInputParsed["metering"] = "selfConsumptionSurplus";
  if (existingPvAnswered && a.existingPv?.arrangement) {
    metering = a.existingPv.arrangement === "fullSale" ? "fullSale" : "selfConsumptionSurplus";
    assumption("METERING", { model: metering });
  } else if (goals.includes("independence")) {
    metering = "zeroExport";
    assumption("METERING", { model: metering });
  } else if (goals.includes("sale") && !goals.includes("bill")) {
    metering = "fullSale";
    assumption("METERING", { model: metering });
  } else {
    assumption("METERING", { model: metering });
  }

  const customerKind = p.customer.kind;
  const propertyKind: WizardPropertyKind =
    a.propertyType ??
    (customerKind === "individual"
      ? "residential"
      : customerKind === "nonProfit"
        ? "institution"
        : "business");
  if (a.skipped.includes("propertyType")) assumption("PROPERTY_TYPE_SKIPPED");
  if (propertyKind === "institution" || propertyKind === "agricultural") {
    assumption("PROPERTY_PROFILE_PROXY", {
      kind: propertyKind,
      propertyType: PROPERTY_TYPE_LABEL[propertyKind],
    });
  }

  let load: DesignLoad;
  let loadKind: "iec" | "annual" | "unknown" | "bill";
  if (a.consumption?.kind === "iec") {
    const profileId = a.consumption.profileId;
    const profile = p.profiles.find((x) => x.id === profileId);
    if (!profile) {
      return fail("PROFILE_REQUIRED", "The meter file is not on this project.", {
        roofKwp: null,
        connectionKva: null,
        budgetExVat: null,
        storageMaxKwh: 0,
      });
    }
    load = { kind: "meter", profileId: profile.id, propertyType: PROPERTY_TYPE_OF[propertyKind] };
    loadKind = "iec";
  } else if (a.consumption?.kind === "annual") {
    load = {
      kind: "annual",
      annualKwh: a.consumption.annualKwh,
      propertyType: PROPERTY_TYPE_OF[propertyKind],
    };
    loadKind = "annual";
  } else if (a.consumption?.kind === "bill") {
    if (!r.billTariff) {
      return fail("BILL_TARIFF_MISSING", "No flat tariff is loaded for this date.", {
        roofKwp: null,
        connectionKva: null,
        budgetExVat: null,
        storageMaxKwh: 0,
      });
    }
    const annualIls = a.consumption.monthlyIls * 12;
    const exVat = a.consumption.includesVat ? annualIls / (1 + r.vatRate) : annualIls;
    const annualKwh = Math.max(1, Math.round(exVat / (r.billTariff.agorotPerKwh / 100)));
    load = {
      kind: "annual",
      annualKwh,
      propertyType: PROPERTY_TYPE_OF[propertyKind],
    };
    loadKind = "bill";
    assumption("BILL_TO_KWH", {
      kwh: annualKwh,
      price: r.billTariff.agorotPerKwh,
      source: r.billTariff.source,
    });
  } else {
    if (a.consumption === undefined && a.skipped.includes("consumption")) assumption("CONSUMPTION_SKIPPED");
    const annualKwh =
      propertyKind === "residential" && a.size?.residents
        ? a.size.residents * WIZARD_KWH_PER_RESIDENT
        : a.size?.floorAreaM2
          ? a.size.floorAreaM2 * WIZARD_KWH_PER_M2[propertyKind]
          : WIZARD_DEFAULT_ANNUAL_KWH[propertyKind];
    load = {
      kind: "annual",
      annualKwh: Math.round(annualKwh),
      propertyType: PROPERTY_TYPE_OF[propertyKind],
    };
    loadKind = "unknown";
    assumption("CONSUMPTION_ESTIMATED", { kwh: Math.round(annualKwh) });
    if (a.size === undefined && a.skipped.includes("size")) assumption("SIZE_SKIPPED");
  }

  // the timing answer chooses a documented typical profile; without it, the property type's profile is used
  let profileType = load.propertyType;
  if (loadKind !== "iec") {
    if (a.timing) {
      profileType = a.timing === "day" ? load.propertyType : TIMING_PROFILE[a.timing];
      if (a.timing !== "day") {
        assumption("TIMING_PROFILE", { timing: a.timing, propertyType: profileType });
      }
    } else if (a.skipped.includes("timing")) {
      assumption("TIMING_SKIPPED");
    }
    load = { ...load, propertyType: profileType };
  }

  const areaM2 = a.site?.areaM2 ?? p.site?.roofAreaM2 ?? null;
  if (a.site?.areaM2 === undefined && p.site && p.site.roofAreaM2 !== null) assumption("ROOF_FROM_SITE");
  if (!areaM2) {
    flags.add("SURVEY_NEEDED");
    flags.add("NO_ROOF_LIMIT");
    assumption("SITE_SKIPPED");
  }
  if (a.site?.roofType) {
    assumption("ROOF_TYPE", { roofType: a.site.roofType });
    if (a.site.roofType === "other") flags.add("SURVEY_NEEDED");
  }
  if (a.site?.shading) {
    assumption("SHADING", { shading: a.site.shading });
    if (a.site.shading === "heavy") flags.add("SURVEY_NEEDED");
  }
  const roofKwp =
    areaM2 && p.settings.m2PerKwp > 0 ? Math.max(0, Math.floor(areaM2 / p.settings.m2PerKwp)) : null;

  let amps = p.site?.connectionAmps ?? null;
  let phases = p.site?.connectionPhases ?? null;
  if (a.connection?.kind === "3x25") {
    amps = 25;
    phases = 3;
  } else if (a.connection?.kind === "3x40") {
    amps = 40;
    phases = 3;
  } else if (a.connection?.kind === "3x63") {
    amps = 63;
    phases = 3;
  } else if (a.connection?.kind === "other") {
    amps = a.connection.amps;
    phases = 3;
    assumption("CONNECTION_OTHER_3_PHASES", { amps: a.connection.amps });
  } else if (a.connection?.kind === "unknown") {
    amps = null;
    phases = null;
    flags.add("CONNECTION_UNKNOWN");
    assumption("CONNECTION_SKIPPED");
  } else if (a.connection === undefined) {
    if (a.skipped.includes("connection")) {
      flags.add("CONNECTION_UNKNOWN");
      assumption("CONNECTION_SKIPPED");
    } else if (p.site && p.site.connectionAmps !== null) {
      assumption("CONNECTION_FROM_SITE", {
        amps: p.site.connectionAmps,
        phases: p.site.connectionPhases ?? 3,
      });
    } else {
      flags.add("CONNECTION_UNKNOWN");
      assumption("CONNECTION_SKIPPED");
    }
  }
  const connectionCapacity = connectionKva(amps, phases);
  let maxKwp = roofKwp ?? WIZARD_WIDE_PV_MAX_KWP;
  if (connectionCapacity !== null) maxKwp = Math.min(maxKwp, Math.floor(connectionCapacity));
  if (maxKwp <= 0) {
    return fail("NO_PV_SPACE", "No PV fits the roof and the connection.", {
      roofKwp,
      connectionKva: connectionCapacity,
      budgetExVat: null,
      storageMaxKwh: 0,
    });
  }

  let minStorageKwh: number | undefined;
  if (hasBackup || hasShabbat) {
    if (a.backup) {
      const dod = p.settings.battery.depthOfDischarge || 0.95;
      minStorageKwh = Math.ceil((a.backup.criticalKw * a.backup.hours) / dod);
      assumption("BACKUP", {
        kw: a.backup.criticalKw,
        hours: a.backup.hours,
        dod: Math.round(dod * 100),
        kwh: minStorageKwh,
      });
    } else {
      flags.add("NO_BACKUP_SIZING");
      assumption("BACKUP_SKIPPED");
    }
  }
  const storageStep = minStorageKwh && minStorageKwh * 2 > 50 ? 10 : 5;
  let storageMaxKwh = minStorageKwh
    ? Math.min(1000, Math.max(minStorageKwh, Math.ceil((minStorageKwh * 2) / storageStep) * storageStep))
    : WIZARD_WIDE_STORAGE_MAX_KWH;
  if (storageMaxKwh < storageStep) storageMaxKwh = storageStep;

  let budgetExVat: number | null = null;
  const vatReclaim = a.vat === "yes" ? true : a.vat === "no" ? false : p.customer.vatReclaim;
  if (a.budget) {
    let amount = a.budget.maxIls;
    if (a.budget.includesVat && !vatReclaim) amount /= 1 + r.vatRate;
    budgetExVat = Math.max(0, Math.round(amount));
    assumption("BUDGET", { ils: budgetExVat });
  } else {
    assumption("BUDGET_SKIPPED");
  }
  if (a.skipped.includes("vat")) assumption("VAT_SKIPPED");
  if (a.budget?.loan) {
    assumption("LOAN_FULL", {
      rate: Math.round(a.budget.loan.rate * 1000) / 10,
      years: a.budget.loan.years,
    });
  }

  const useCatalog = a.costSource === "catalog" || (a.costSource === undefined && p.catalog.available);
  let catalog: SizingInputParsed["catalog"];
  let costs: SizingInputParsed["costs"];
  if (useCatalog) {
    if (!p.catalog.available || !p.catalog.panelId) {
      return fail("CATALOG_REQUIRED", "The catalog has no priced panel.", {
        roofKwp,
        connectionKva: connectionCapacity,
        budgetExVat,
        storageMaxKwh,
      });
    }
    catalog = {
      panelId: p.catalog.panelId,
      batteryId: p.catalog.batteryId,
      priceListId: p.catalog.priceListId,
      maxDcAcRatio: WIZARD_DC_AC_RATIO,
    };
    costs = a.costs ?? { pvPerKwp: 0, storagePerKwh: 0, pvFixed: 0, storageFixed: 0, otherFixed: 0 };
    assumption("COSTS_CATALOG");
  } else {
    costs = a.costs ?? { pvPerKwp: 0, storagePerKwh: 0, pvFixed: 0, storageFixed: 0, otherFixed: 0 };
    if (!(costs.pvPerKwp > 0)) {
      return fail("COSTS_REQUIRED", "The cost per kWp is required without a catalog.", {
        roofKwp,
        connectionKva: connectionCapacity,
        budgetExVat,
        storageMaxKwh,
      });
    }
    assumption("COSTS_MANUAL", { pvPerKwp: costs.pvPerKwp });
    assumption("INVERTER_DC_AC", { ratio: WIZARD_DC_AC_RATIO });
  }

  const confidence = confidenceOf(a, loadKind, !!areaM2, connectionCapacity !== null, existingKnown);

  const input: SizingInputParsed = {
    load,
    metering,
    fitTrack: "staircase",
    urbanPremium: false,
    holyBackup,
    pv: { minKwp: 0, maxKwp, stepKwp: wizardStep(maxKwp) },
    storage: { maxKwh: storageMaxKwh, stepKwh: storageStep },
    costs,
    ...(budgetExVat !== null ? { budgetExVat } : {}),
    ...(minStorageKwh !== undefined ? { minStorageKwh } : {}),
    objective: "npvAtHurdle",
    loan: a.budget?.loan ? { fraction: 1, rate: a.budget.loan.rate, years: a.budget.loan.years } : null,
    ...(catalog ? { catalog } : {}),
  };

  return {
    ok: true,
    input,
    context: {
      site: { existingKwp, connectionAmps: amps, connectionPhases: phases },
      customer: { vatReclaim },
    },
    assumptions,
    confidence,
    flags: [...flags],
    limits: {
      roofKwp,
      connectionKva: connectionCapacity,
      budgetExVat,
      storageMaxKwh,
    },
    propertyKind,
  };
}

/** A human label for a property kind, for the result screen and the tests. */
export const WIZARD_PROPERTY_KIND_LABEL: Record<WizardPropertyKind, string> = {
  residential: "private_home",
  business: "office",
  institution: "school",
  agricultural: "industrial_day",
  industrial: "industrial_day",
};
