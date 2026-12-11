import type {
  CatalogSizingParts,
  CompanySettings,
  DesignInputParsed,
  DesignSummary,
  LoadEstimateData,
} from "@spark/domain";
import {
  buildHourContext,
  DEFAULT_HOLY_SETTINGS,
  DEFAULT_POLICY,
  EngineError,
  evaluateDesign,
  explainDesign,
  type ExplainNode,
  isoFromDays,
  localYearGrid,
  meterBaseYear,
  profileFromTotal,
  propertyType,
  PROTOTYPE_MONTHLY_FACTORS,
  pvPerKwpSine,
  RetailPlan,
  sumFinite,
  TimeZone,
  unifySources,
  type DesignInput as EngineDesignInput,
  type DesignResult,
  type EngineWarning,
  type HourGrid,
  type HourlySeries,
  pvPerKwpTmy,
  type WeatherYear,
} from "@spark/engine";
import { israelLocalities } from "@spark/regulation";
import type { BomComponents } from "./bom";
import { estimateSeries } from "../load-estimates/series";
import { regulationFor } from "../../util/regulation";
import { tracedSync } from "../../telemetry";

/** Something the server decided on the user's behalf; shown with the result (codes are translated in the UI). */
export interface Assumption {
  code:
    | "PROFILE_TYPICAL"
    | "LOAD_METER"
    | "GAPS_FILLED_TYPICAL"
    | "LOCATION_SITE"
    | "LOCATION_LOCALITY"
    | "LOCATION_DEFAULT"
    | "TARIFF_SITE"
    | "TARIFF_DEFAULT"
    | "EXISTING_PV_SAME_YIELD"
    | "BASE_YEAR"
    | "OPEX_NOT_SET"
    | "BATTERY_FROM_CATALOG"
    | "BATTERY_POWER"
    | "PANELS_FROM_CATALOG"
    | "LOAD_INVENTORY"
    | "LOAD_BILLS"
    | "PV_TMY"
    | "PV_ORIENTATION_SITE"
    | "PV_ORIENTATION_DEFAULT"
    | "CONNECTION_CAPACITY"
    | "CONNECTION_CAP";
  params?: Record<string, string | number>;
}

export interface WeatherContext {
  name: string;
  place: string;
  lat: number;
  lon: number;
  tzHours: number;
  ghi: number[];
  dni: number[];
  dhi: number[];
  tempC: number[];
}

export interface DesignContext {
  customer: {
    kind: "individual" | "business" | "nonProfit";
    vatReclaim: boolean;
    locality: string | null;
    address: string | null;
  };
  site: {
    lat: number | null;
    lon: number | null;
    locality: string | null;
    address: string | null;
    existingKwp: number;
    tariffPlan: unknown;
    pvTiltDeg?: number | null;
    pvAzimuthDeg?: number | null;
    connectionAmps?: number | null;
    connectionPhases?: number | null;
  } | null;
  settings: CompanySettings;
  /** Today in Israel (YYYY-MM-DD): the base year of the profile and the default request date. */
  today: string;
  /** The saved meter file, for designs whose load is "meter". */
  meter?: { name: string; startHour: number; hourly: readonly (number | null)[] };
  /** The saved consumption estimate, for designs whose load is "estimate". */
  estimate?: { name: string; data: LoadEstimateData };
  /** A typical year read from the design's EPW file (E-09); plain arrays, so a job can carry it as JSON. */
  weather?: WeatherContext;
  /**
   * Investment the replacement costs are a share of, when it differs from the design's (a proposal's
   * discount lowers today's price, not the price of an inverter in year 14).
   */
  replacementBaseExVat?: { pv: number; storage: number };
  /** What the components in the design's bill of quantities set instead of the company's assumptions. */
  components?: BomComponents;
  /** Sizing from the catalog (F-09): the parts with their prices, and the price list they came from. */
  catalog?: {
    parts: CatalogSizingParts;
    priceList: { id: string; name: string; validFrom: string } | null;
  };
}

export interface StoredDesignResult extends DesignResult {
  assumptions: Assumption[];
  baseYear: number;
  firstYear: number;
  location: { lat: number; lon: number };
  profile: { converged: boolean; iterations: number; maxRelativeError: number };
  /** The company assumptions used, so the design can be re-evaluated exactly (e.g. at a discount). */
  settings: CompanySettings;
  /** The explanation tree (CALC-21); designs saved before E-15 have none. */
  explain?: ExplainNode;
}

export interface EvaluatedDesign {
  summary: DesignSummary;
  result: StoredDesignResult;
}

/** Everything the engine needs for a design, and what the server decided on the way. */
export interface PreparedProjectDesign {
  engine: EngineDesignInput;
  assumptions: Assumption[];
  baseYear: number;
  firstYear: number;
  location: { lat: number; lon: number };
  profile: { converged: boolean; iterations: number; maxRelativeError: number };
  estimate: boolean;
  loadWarnings: EngineWarning[];
}

export function resolveLocation(c: DesignContext): {
  location: { lat: number; lon: number };
  assumption: Assumption;
} {
  if (c.site && c.site.lat !== null && c.site.lon !== null) {
    return { location: { lat: c.site.lat, lon: c.site.lon }, assumption: { code: "LOCATION_SITE" } };
  }
  const localities = israelLocalities();
  const byName = (name: string | null | undefined) => (name ? localities.byName(name) : null);
  const hit =
    byName(c.site?.locality) ??
    localities.matchAddress(c.site?.address) ??
    byName(c.customer.locality) ??
    localities.matchAddress(c.customer.address);
  if (hit) {
    return {
      location: { lat: hit.lat, lon: hit.lon },
      assumption: { code: "LOCATION_LOCALITY", params: { name: hit.name } },
    };
  }
  return { location: c.settings.defaultLocation, assumption: { code: "LOCATION_DEFAULT" } };
}

/**
 * Builds the engine input of a project design (server only, ADR-0003): the load (the latest year of a saved
 * meter file, or a typical hourly profile for the property type scaled to the annual consumption), PV from the
 * company's yield, the site's tariff plan, and the company's finance assumptions. Everything the server
 * assumed is listed in `assumptions`.
 */
export function prepareProjectDesign(input: DesignInputParsed, c: DesignContext): PreparedProjectDesign {
  const reg = regulationFor(c.settings);
  const tz = TimeZone.of(reg.timezone);
  const s = c.settings;
  const assumptions: Assumption[] = [];

  const baseYear = Number(c.today.slice(0, 4));
  const firstYear = input.firstYear ?? baseYear + 1;

  const { location, assumption } = resolveLocation(c);
  assumptions.push(assumption);

  const loadWarnings: EngineWarning[] = [];
  let grid: HourGrid;
  let load: HourlySeries;
  let estimate: boolean;
  let profile = { converged: true, iterations: 0, maxRelativeError: 0 };
  if (input.load.kind === "meter") {
    if (!c.meter) throw new EngineError("MISSING_PARAMETER", "The design's meter file was not provided.");
    const series = {
      startHour: c.meter.startHour,
      length: c.meter.hourly.length,
      values: Float64Array.from(c.meter.hourly, (v) => v ?? Number.NaN),
    };
    // the latest 365 days of readings; missing hours are filled from a typical profile scaled to the meter
    const year = meterBaseYear(series, tz);
    grid = year.grid;
    const hourCtx = buildHourContext(grid, tz, reg, { assumeNearest: true });
    const annualKwh = year.coverage > 0 ? sumFinite(year.series.values) / year.coverage : 0;
    const typical = profileFromTotal(hourCtx, Math.max(annualKwh, 1), propertyType(input.load.propertyType), {
      location,
    });
    const unified = unifySources(hourCtx, [
      { kind: "iec", series: year.series },
      { kind: "annualTotal", series: typical.series },
    ]);
    load = unified.series;
    estimate = unified.primary !== "iec";
    loadWarnings.push(...unified.warnings.filter((w) => w.code !== "SOURCES_DISAGREE"));
    assumptions.push({
      code: "LOAD_METER",
      params: { name: c.meter.name, from: isoFromDays(year.fromDay), to: isoFromDays(year.toDay - 1) },
    });
    if (unified.filledHours > 0) {
      assumptions.push({
        code: "GAPS_FILLED_TYPICAL",
        params: { hours: String(unified.filledHours), propertyType: input.load.propertyType },
      });
    }
  } else if (input.load.kind === "estimate") {
    if (!c.estimate)
      throw new EngineError("MISSING_PARAMETER", "The design's consumption estimate was not provided.");
    assumptions.push({ code: "BASE_YEAR", params: { year: String(baseYear) } });
    grid = localYearGrid(tz, baseYear);
    const hourCtx = buildHourContext(grid, tz, reg, { assumeNearest: true });
    const built = estimateSeries(hourCtx, c.estimate.data, location);
    load = built.series;
    estimate = true;
    loadWarnings.push(...built.warnings);
    assumptions.push({
      code: c.estimate.data.kind === "inventory" ? "LOAD_INVENTORY" : "LOAD_BILLS",
      params:
        c.estimate.data.kind === "inventory"
          ? { name: c.estimate.name, devices: c.estimate.data.devices.length }
          : {
              name: c.estimate.name,
              months: c.estimate.data.periods.reduce((a, p) => a + p.months.length, 0),
              propertyType: c.estimate.data.propertyType,
            },
    });
  } else {
    // a year is a label, not a quantity: a string keeps the UI from formatting it as 2,026
    assumptions.push({ code: "BASE_YEAR", params: { year: String(baseYear) } });
    grid = localYearGrid(tz, baseYear);
    const hourCtx = buildHourContext(grid, tz, reg, { assumeNearest: true });
    const synth = profileFromTotal(hourCtx, input.load.annualKwh, propertyType(input.load.propertyType), {
      location,
    });
    assumptions.push({ code: "PROFILE_TYPICAL", params: { propertyType: input.load.propertyType } });
    load = synth.series;
    estimate = true;
    loadWarnings.push(...synth.warnings);
    profile = {
      converged: synth.converged,
      iterations: synth.iterations,
      maxRelativeError: synth.maxRelativeError,
    };
  }

  let pvPerKwp: Float64Array;
  if (c.weather) {
    // production from a typical year (E-09): the file's irradiance on the site's modules
    const tilt = c.site?.pvTiltDeg ?? null;
    const azimuth = c.site?.pvAzimuthDeg ?? null;
    const system = {
      tiltDeg: tilt ?? s.production.defaultTiltDeg,
      azimuthDeg: azimuth ?? s.production.defaultAzimuthDeg,
      albedo: s.production.albedo,
      noctC: s.production.noctC,
      tempCoeffPerC: s.production.tempCoeffPerC,
      systemLosses: s.production.systemLosses,
    };
    pvPerKwp = pvPerKwpTmy(grid, weatherYear(c.weather), system);
    assumptions.push({
      code: "PV_TMY",
      params: {
        name: c.weather.name,
        place: c.weather.place,
        kwhPerKwp: Math.round(pvPerKwp.reduce((a, v) => a + v, 0)),
        losses: String(Math.round(system.systemLosses * 100)),
      },
    });
    assumptions.push({
      code: tilt === null || azimuth === null ? "PV_ORIENTATION_DEFAULT" : "PV_ORIENTATION_SITE",
      params: { tilt: String(system.tiltDeg), azimuth: String(system.azimuthDeg) },
    });
  } else {
    pvPerKwp = pvPerKwpSine(grid, tz, {
      annualKwhPerKwp: s.production.yieldKwhPerKwp,
      monthlyFactors: PROTOTYPE_MONTHLY_FACTORS,
      shapeExponent: s.production.shapeExponent,
      location,
    });
  }

  const existingKwp = c.site?.existingKwp ?? 0;
  let existingPv: Float64Array | undefined;
  if (existingKwp > 0) {
    existingPv = pvPerKwp.map((v) => v * existingKwp);
    assumptions.push({ code: "EXISTING_PV_SAME_YIELD", params: { kwp: existingKwp } });
  }

  const sitePlan = RetailPlan.safeParse(c.site?.tariffPlan);
  const tariffPlan = sitePlan.success ? sitePlan.data : RetailPlan.parse({ kind: "tou", voltage: "LV" });
  assumptions.push({ code: sitePlan.success ? "TARIFF_SITE" : "TARIFF_DEFAULT" });

  const f = s.finance;
  if (f.opexPvPerKwp === 0 && f.opexStoragePerKwh === 0 && f.opexFixed === 0 && f.insurance === 0) {
    assumptions.push({ code: "OPEX_NOT_SET" });
  }

  const kwh = input.system.batteryKwh;
  // the batteries and panels listed in the bill of quantities, where the catalog has their data
  const listedBattery = kwh > 0 ? c.components?.battery : undefined;
  const listedPanels = input.system.kwp > 0 ? c.components?.panels : undefined;
  let battery: EngineDesignInput["system"]["battery"] = null;
  if (kwh > 0) {
    const cRate = listedBattery?.cRate ?? s.battery.cRate;
    // one efficiency each way from the round trip, when the catalog gives it
    const oneWay = listedBattery?.roundTripEfficiency ? Math.sqrt(listedBattery.roundTripEfficiency) : null;
    const byRate = kwh * cRate;
    const inverterKw =
      input.system.batteryInverterKw ??
      (listedBattery?.storageInverterKw ? Math.min(byRate, listedBattery.storageInverterKw) : byRate);
    battery = {
      nominalKwh: kwh,
      depthOfDischarge: listedBattery?.depthOfDischarge ?? s.battery.depthOfDischarge,
      chargeEfficiency: oneWay ?? s.battery.chargeEfficiency,
      dischargeEfficiency: oneWay ?? s.battery.dischargeEfficiency,
      cRate,
      inverterKw,
    };
    if (listedBattery) {
      assumptions.push({ code: "BATTERY_FROM_CATALOG", params: { models: listedBattery.models.join(", ") } });
      assumptions.push({ code: "BATTERY_POWER", params: { kw: Math.round(inverterKw * 10) / 10 } });
    }
  }
  if (listedPanels && listedPanels.degradationAnnual !== null) {
    assumptions.push({ code: "PANELS_FROM_CATALOG", params: { models: listedPanels.models.join(", ") } });
  }

  const base = c.replacementBaseExVat ?? { pv: input.capexExVat.pv, storage: input.capexExVat.storage };
  const replacements: { year: number; costExVat: number; label: string }[] = [];
  if (base.pv > 0 && f.inverterReplacementYear <= f.horizonYears) {
    replacements.push({
      year: f.inverterReplacementYear,
      costExVat: base.pv * f.inverterReplacementShare,
      label: "inverter",
    });
  }
  const batteryReplacementYears: number[] = [];
  if (battery && f.batteryReplacementYear <= f.horizonYears) {
    batteryReplacementYears.push(f.batteryReplacementYear);
    if (base.storage > 0) {
      replacements.push({
        year: f.batteryReplacementYear,
        costExVat: base.storage * f.batteryReplacementShare,
        label: "battery",
      });
    }
  }

  const engine: EngineDesignInput = {
    regulation: reg,
    site: { location, load, pvPerKwp, existingKwp, ...(existingPv ? { existingPv } : {}) },
    system: { kwp: input.system.kwp, battery },
    tariffPlan,
    metering: input.metering,
    policy: { ...DEFAULT_POLICY, holyReserve: input.holyBackup },
    ...(input.holyBackup
      ? {
          holy: {
            enabled: true,
            settings: {
              ...DEFAULT_HOLY_SETTINGS,
              entryOffsetMinutes: s.holy.entryOffsetMinutes,
              exitOffsetMinutes: s.holy.exitOffsetMinutes,
            },
          },
        }
      : {}),
    connectionRequestDate: input.connectionRequestDate ?? c.today,
    fit: { track: input.fitTrack },
    urbanPremium: { eligible: input.urbanPremium },
    degradation: {
      pvAnnual: listedPanels?.degradationAnnual ?? s.production.pvDegradationAnnual,
      batteryAnnual: listedBattery?.degradationAnnual ?? s.battery.degradationAnnual,
    },
    finance: {
      horizonYears: f.horizonYears,
      firstYear,
      customer: { kind: c.customer.kind, vatReclaim: c.customer.vatReclaim },
      capexExVat: input.capexExVat,
      opex: {
        pvPerKwp: f.opexPvPerKwp,
        storagePerKwh: f.opexStoragePerKwh,
        fixed: f.opexFixed,
        insurance: f.insurance,
      },
      replacements,
      escalation: { cpi: f.cpiEscalation, retail: f.retailEscalation },
      loan: input.loan,
      discountRate: f.discountRate,
      batteryReplacementYears,
    },
  };
  return { engine, assumptions, baseYear, firstYear, location, profile, estimate, loadWarnings };
}

/** Evaluates a project design with the full engine; see `prepareProjectDesign` for what is assumed. */
export function evaluateProjectDesign(input: DesignInputParsed, c: DesignContext): EvaluatedDesign {
  return tracedSync(
    "engine.evaluate_design",
    {
      "spark.kwp": input.system.kwp,
      "spark.battery_kwh": input.system.batteryKwh,
      "spark.metering": input.metering,
      "spark.horizon_years": c.settings.finance.horizonYears,
    },
    () => evaluateNow(input, c),
  );
}

function evaluateNow(input: DesignInputParsed, c: DesignContext): EvaluatedDesign {
  const { engine, assumptions, baseYear, firstYear, location, profile, estimate, loadWarnings } =
    prepareProjectDesign(input, c);
  const s = c.settings;
  const f = s.finance;
  const kwh = input.system.batteryKwh;
  const result = evaluateDesign(engine);

  const warnings: DesignWarning[] = [...loadWarnings, ...result.warnings];
  // the connection's capacity (F-08): the inverters' AC power, or the panels' when it is not known
  const capacity = connectionCapacityKva(c.site);
  if (capacity !== null && input.system.kwp > 0) {
    const fromInverters = c.components?.inverterAcKw ?? null;
    const acKw = fromInverters ?? input.system.kwp;
    assumptions.push({
      code: "CONNECTION_CAPACITY",
      params: {
        amps: String(c.site!.connectionAmps),
        phases: String(c.site!.connectionPhases),
        kva: String(Math.round(capacity * 10) / 10),
      },
    });
    if (acKw > capacity + 1e-9) {
      warnings.push({
        code: fromInverters === null ? "CONNECTION_EXCEEDED_PANELS" : "CONNECTION_EXCEEDED",
        message: `${Math.round(acKw * 10) / 10} kW exceeds the connection's ${Math.round(capacity * 10) / 10} kVA.`,
        severity: "warning",
        params: { kw: String(Math.round(acKw * 10) / 10), kva: String(Math.round(capacity * 10) / 10) },
      });
    }
  }
  const y1 = result.energyByYear[0]!;
  const row1 = result.finance.rows[0]!;
  const summary: DesignSummary = {
    kwp: input.system.kwp,
    batteryKwh: kwh,
    metering: input.metering,
    annualPvKwh: y1.pvKwh,
    selfConsumptionShare:
      input.metering === "fullSale"
        ? null
        : y1.pvKwh > 0
          ? Math.min(1, Math.max(0, (y1.pvKwh - y1.soldKwh) / y1.pvKwh))
          : 0,
    year1BenefitIls: row1.sales + row1.premium + row1.savings + row1.generator,
    investmentIls: result.finance.capex0,
    npvIls: result.finance.metrics.npvEquity,
    irr: result.finance.metrics.irrEquity,
    paybackYears: result.finance.metrics.paybackYears,
    lcoeIlsPerKwh: result.finance.metrics.lcoeIlsPerKwh,
    totalProfitIls: result.finance.metrics.totalProfit,
    horizonYears: f.horizonYears,
    discountRate: f.discountRate,
    estimate,
  };
  return {
    summary,
    result: {
      ...result,
      // "why this number?" (CALC-21): year one's energy and the economics, with their parameters
      explain: explainDesign(engine, result, { loadEstimated: estimate }),
      warnings,
      assumptions,
      baseYear,
      firstYear,
      location,
      profile,
      settings: s,
    },
  };
}

/** The engine's weather year from the context's plain arrays. */
export function weatherYear(w: WeatherContext): WeatherYear {
  return {
    lat: w.lat,
    lon: w.lon,
    tzHours: w.tzHours,
    place: w.place,
    ghi: Float32Array.from(w.ghi),
    dni: Float32Array.from(w.dni),
    dhi: Float32Array.from(w.dhi),
    tempC: Float32Array.from(w.tempC),
  };
}

/** A warning with values for its message (the engine's warnings have none). */
export type DesignWarning = EngineWarning & { params?: Record<string, string> };

/**
 * The connection's capacity in kVA (F-08): 230 V per phase, 400 V between phases (IEC 60038), times the
 * main breaker's amps. Null when the site lacks the amps or the phases.
 */
export function connectionCapacityKva(
  site: { connectionAmps?: number | null; connectionPhases?: number | null } | null,
): number | null {
  if (!site?.connectionAmps || (site.connectionPhases !== 1 && site.connectionPhases !== 3)) return null;
  return site.connectionPhases === 3
    ? (Math.sqrt(3) * 400 * site.connectionAmps) / 1000
    : (230 * site.connectionAmps) / 1000;
}
