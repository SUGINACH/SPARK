/**
 * @spark/engine: the SPARK calculation engine. Pure, deterministic and versioned; server-only (ADR-0003).
 * Methodology: README.md; differences from the prototype: INTENTIONAL_DIFFS.md.
 */
export { ENGINE_VERSION } from "./version";
export { EngineError, type EngineErrorCode, type EngineWarning } from "./errors";

export * from "./time/civil";
export { TimeZone, type LocalTime, type Transition } from "./time/tz";
export * from "./time/grid";

export * from "./calendar/hebrew";
export * from "./calendar/holidays";
export * from "./sun/noaa";
export * from "./holy/windows";
export * from "./context/hour-context";

export * from "./tariffs/retail";
export * from "./tariffs/fit";

export * from "./ingest/csv";
export * from "./ingest/numbers";
export * from "./ingest/iec";

export * from "./profiles/property-types";
export * from "./profiles/synthesize";
export * from "./profiles/unify";
export * from "./profiles/base-year";
export * from "./pv/sine";
export * from "./pv/tmy";

export * from "./analysis/stats";
export * from "./analysis/analyze";

export * from "./simulate/balance";
export * from "./backup/holy-backup";

export * from "./finance/functions";
export * from "./finance/cashflow";

export * from "./design/evaluate";
export * from "./design/search";
export * from "./design/sensitivity";

export * from "./explain/tree";
export * from "./explain/design";
