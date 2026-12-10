export type EngineErrorCode =
  | "INVALID_INPUT"
  | "UNSUPPORTED_TIMEZONE"
  | "TARIFF_OUT_OF_RANGE"
  | "MISSING_PARAMETER"
  | "NO_DATA"
  | "UNRECOGNISED_FILE"
  | "AMBIGUOUS_NUMBER_FORMAT";

/** Explained, typed failure. The engine fails loudly instead of returning a silent zero. */
export class EngineError extends Error {
  readonly code: EngineErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: EngineErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "EngineError";
    this.code = code;
    this.details = details;
  }
}

/** A non-fatal finding that must be shown to the user next to the result. */
export interface EngineWarning {
  code: string;
  message: string;
  severity: "info" | "warning";
  details?: Record<string, unknown>;
}
