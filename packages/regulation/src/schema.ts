import { z } from "zod";

/** ISO calendar date (YYYY-MM-DD), interpreted in the pack's time zone. */
export const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");

/**
 * How far a value can be trusted.
 * - high / medium / low: checked against the cited sources with that confidence.
 * - unverified: a working assumption; must not be shown to end customers as fact.
 * - tenant: entered by a company administrator (override), on their responsibility.
 */
export const Confidence = z.enum(["high", "medium", "low", "unverified", "tenant"]);
export type Confidence = z.infer<typeof Confidence>;

export const EntryStatus = z.enum(["inForce", "proposed"]);
export type EntryStatus = z.infer<typeof EntryStatus>;

export const KeyedBy = z.enum(["consumptionDate", "connectionRequestDate", "taxYear", "transactionDate"]);
export type KeyedBy = z.infer<typeof KeyedBy>;

const provenanceShape = {
  validFrom: IsoDate,
  validTo: IsoDate.nullable(),
  sources: z.array(z.string()).min(1),
  confidence: Confidence,
  note: z.string().optional(),
  status: EntryStatus.optional(),
  keyedBy: KeyedBy.optional(),
};

/** A value with validity dates (inclusive on both ends; validTo null = open-ended) and provenance. */
export const dated = <T extends z.ZodType>(value: T) => z.object({ ...provenanceShape, value });

/** A value without validity dates (descriptive rules), still with provenance. */
export const undated = <T extends z.ZodType>(value: T) =>
  z.object({
    value,
    sources: z.array(z.string()).min(1),
    confidence: Confidence,
    note: z.string().optional(),
  });

const HourWindow = z.tuple([z.number().int().min(0).max(23), z.number().int().min(1).max(24)]);

export const TouSeason = z.object({
  id: z.enum(["winter", "transition", "summer"]),
  months: z.array(z.number().int().min(1).max(12)).min(1),
  peakWindows: z.object({
    weekday: z.array(HourWindow),
    friday: z.array(HourWindow),
    restDay: z.array(HourWindow),
  }),
});
export type TouSeason = z.infer<typeof TouSeason>;

export const TouCalendar = z.object({
  seasons: z.array(TouSeason).length(3),
  weekdayDays: z.array(z.number().int().min(0).max(6)),
  fridayDays: z.array(z.number().int().min(0).max(6)),
  restDayDays: z.array(z.number().int().min(0).max(6)),
});
export type TouCalendar = z.infer<typeof TouCalendar>;

const PeakOffPeak = z.object({ peak: z.number().positive(), offPeak: z.number().positive() });

export const TouPrices = z.object({
  unit: z.literal("agorot/kWh excl. VAT"),
  winter: PeakOffPeak,
  transition: PeakOffPeak,
  summer: PeakOffPeak,
});
export type TouPrices = z.infer<typeof TouPrices>;

export const TouHolidayDefinition = z.object({
  restDayHolidays: z.enum(["yomTov", "yomTovAndIndependenceDay", "none"]),
  holidayEveAs: z.enum(["weekday", "friday"]),
});
export type TouHolidayDefinition = z.infer<typeof TouHolidayDefinition>;

export const FitTier = z.object({
  fromKw: z.number().min(0),
  toKw: z.number().positive(),
  rate: z.number().positive(),
});

export const FitStaircase = z.object({
  unit: z.literal("agorot/kWh"),
  termYears: z.number().int().positive(),
  maxKw: z.number().positive(),
  tiers: z.array(FitTier).min(1),
});
export type FitStaircase = z.infer<typeof FitStaircase>;

export const FitTrackPhase = z.object({
  fromYear: z.number().int().min(1),
  toYear: z.number().int().min(1),
  rate: z.number().positive().nullable(),
});

export const FitTrackValue = z.union([
  z.object({ unit: z.literal("agorot/kWh"), phases: z.array(FitTrackPhase).min(1) }),
  z.object({
    unit: z.literal("agorot/kWh"),
    baseRate: z.number().positive().nullable(),
    index: z.literal("CPI"),
  }),
]);

export const UrbanPremium = z.object({
  unit: z.literal("agorot/kWh"),
  rate: z.number().positive(),
  appliesTo: z.literal("exportedEnergy"),
  paymentEndDate: IsoDate,
  eligibility: z.string(),
});
export type UrbanPremium = z.infer<typeof UrbanPremium>;

export const ComplementaryStorageTariff = z.object({
  mechanism: z.string(),
  reducedTariffRule: z.literal("generationComponentMinus"),
  reductionUpTo300Kw: z.number().min(0).max(1),
  reductionAbove300Kw: z.number().min(0).max(1),
  reportedFixedRates: z
    .object({
      unit: z.literal("agorot/kWh"),
      upTo300Kw: z.number().positive(),
      from300To630Kw: z.number().positive(),
    })
    .optional(),
});
export type ComplementaryStorageTariff = z.infer<typeof ComplementaryStorageTariff>;

export const MeteringModelId = z.enum(["fullSale", "selfConsumptionSurplus", "zeroExport"]);
export type MeteringModelId = z.infer<typeof MeteringModelId>;

export const IndividualTax = z.object({
  currency: z.literal("ILS"),
  exemption: z.object({
    ceiling: z.number().positive(),
    /**
     * Income above the ceiling: "none" (the enacted 2016 law as published: the exemption applies only while
     * the year's income is within the ceiling), or the 2016 bill's adjusted ceiling (the exempt part falls
     * one shekel per shekel of excess and is gone at twice the ceiling).
     */
    phaseOut: z.enum(["none", "oneForOneAboveCeilingUntilZeroAtTwiceCeiling"]),
    base: z.literal("electricitySalesIncome"),
  }),
  flatTrack: z.object({
    rate: z.number().min(0).max(1),
    base: z.literal("grossElectricitySales"),
    cap: z.number().positive(),
    aboveCap: z.literal("marginal"),
  }),
});
export type IndividualTax = z.infer<typeof IndividualTax>;

export const CorporateTax = z.object({
  rate: z.number().min(0).max(1),
  depreciation: z.object({
    method: z.literal("straightLine"),
    ratePerYear: z.number().min(0).max(1),
    years: z.number().int().positive(),
  }),
});
export type CorporateTax = z.infer<typeof CorporateTax>;

export const NonProfitTax = z.object({
  incomeTax: z.number().min(0).max(1).nullable(),
  vatReclaim: z.boolean(),
});

export const Source = z.object({
  title: z.string(),
  url: z.string().url().optional(),
  kind: z.enum(["official", "official-consultation", "secondary", "press", "sponsored", "internal"]),
  note: z.string().optional(),
});

export const RegulationPack = z.object({
  $comment: z.string().optional(),
  schemaVersion: z.literal(1),
  id: z.string().min(2),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  asOf: IsoDate,
  currency: z.string().length(3),
  timezone: z.string(),
  sources: z.record(z.string(), Source),
  vat: z.array(dated(z.object({ rate: z.number().min(0).max(1) }))).min(1),
  retail: z.object({
    touApplicability: undated(
      z.object({
        mandatoryFor: z.array(z.string()),
        annualKwhThreshold: z.number().positive(),
        lowVoltageMinConnectionAmps: z.number().positive(),
        voluntaryForOthers: z.boolean(),
      }),
    ),
    touCalendar: z.array(dated(TouCalendar)).min(1),
    touHolidayDefinition: z.array(dated(TouHolidayDefinition)).min(1),
    touPrices: z.record(z.string(), z.array(dated(TouPrices)).min(1)),
    flatTariff: z.record(
      z.string(),
      z
        .array(dated(z.object({ unit: z.literal("agorot/kWh excl. VAT"), price: z.number().positive() })))
        .min(1),
    ),
  }),
  generation: z.object({
    fitStaircase: z.array(dated(FitStaircase)).min(1),
    fitTracks: z.array(dated(FitTrackValue).extend({ id: z.string() })),
    urbanPremium: z.array(dated(UrbanPremium)),
    complementaryStorageTariff: z.array(dated(ComplementaryStorageTariff)),
    meteringModel: z
      .array(dated(z.object({ default: MeteringModelId, options: z.array(MeteringModelId).min(1) })))
      .min(1),
  }),
  tax: z.object({
    individual: z.array(dated(IndividualTax)),
    corporate: z.array(dated(CorporateTax)),
    nonProfit: z.array(dated(NonProfitTax)),
  }),
});
export type RegulationPack = z.infer<typeof RegulationPack>;

export const Locality = z.object({
  name: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  aliases: z.array(z.string()),
  urbanPremiumEligible: z.boolean().nullable(),
});
export type Locality = z.infer<typeof Locality>;

export const LocalitiesFile = z.object({
  $comment: z.string().optional(),
  source: z.string(),
  coordinatesAccuracy: z.enum(["approximate", "surveyed"]),
  localities: z.array(Locality).min(1),
});
