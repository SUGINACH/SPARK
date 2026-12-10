import { EngineError } from "../errors";

/**
 * File-level number format detection (CALC-01, V-31). Decided once for the whole file from all values,
 * not value by value; an ambiguous file needs the user's confirmation.
 */
export type DecimalFormat = "dot" | "comma";

export interface NumberFormatDecision {
  format: DecimalFormat;
  /** How the decision was reached. */
  basis: "dot-present" | "comma-decimal-evidence" | "no-separators" | "user-confirmed";
  ambiguousValues: number;
}

const COMMA_ONLY = /^-?\d+,\d+$/;
const THOUSANDS_GROUPS = /^-?\d{1,3}(,\d{3})+$/;

function clean(raw: string): string {
  return raw.replace(/["\s\u00a0]/g, "");
}

export function decideNumberFormat(
  rawValues: readonly string[],
  userChoice?: DecimalFormat,
): NumberFormatDecision {
  let dot = 0;
  let commaDecimalEvidence = 0;
  let ambiguous = 0;
  for (const raw of rawValues) {
    const s = clean(raw);
    if (s === "") continue;
    if (s.includes(".")) {
      dot++;
      continue;
    }
    if (!s.includes(",")) continue;
    if (COMMA_ONLY.test(s)) {
      const [intPart, frac] = s.replace("-", "").split(",") as [string, string];
      // "1,234" may be thousands or decimal; "0,234", "1,5", "12,25" or "1,2345" can only be decimal.
      if (frac.length === 3 && intPart !== "0") ambiguous++;
      else commaDecimalEvidence++;
    } else if (THOUSANDS_GROUPS.test(s)) {
      ambiguous++;
    }
  }
  if (userChoice) return { format: userChoice, basis: "user-confirmed", ambiguousValues: ambiguous };
  if (dot > 0) return { format: "dot", basis: "dot-present", ambiguousValues: ambiguous };
  if (commaDecimalEvidence > 0)
    return { format: "comma", basis: "comma-decimal-evidence", ambiguousValues: ambiguous };
  if (ambiguous > 0) {
    throw new EngineError(
      "AMBIGUOUS_NUMBER_FORMAT",
      `The file's numbers use a comma that may be a decimal or a thousands separator (${ambiguous} values, e.g. "1,234"). Confirm the format.`,
      { ambiguousValues: ambiguous },
    );
  }
  return { format: "dot", basis: "no-separators", ambiguousValues: 0 };
}

/** Parses one value under the file's decided format. Returns NaN for an empty or invalid value. */
export function parseNumber(raw: string | undefined, format: DecimalFormat): number {
  if (raw === undefined) return Number.NaN;
  const s = clean(raw);
  if (s === "") return Number.NaN;
  const normalised = format === "dot" ? s.replace(/,/g, "") : s.replace(/\./g, "").replace(",", ".");
  if (!/^-?\d*\.?\d+(e-?\d+)?$/i.test(normalised)) return Number.NaN;
  return Number(normalised);
}
