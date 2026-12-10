import type { Provenance } from "@spark/regulation";

/**
 * Explanation tree (CALC-21): every important result carries the formula, the inputs and the regulatory
 * parameters it used (with source and validity), so the UI can answer "why this number?".
 */
export interface ExplainNode {
  id: string;
  /** Short formula or rule, e.g. "sold_kWh × (tariff + premium)". */
  formula: string;
  value: number | null;
  unit: string;
  children?: ExplainNode[];
  params?: Provenance[];
  /** Lowest confidence among the parameters used ("estimate" for profile-based inputs). */
  confidence?: "high" | "medium" | "low" | "unverified" | "estimate" | "tenant";
  note?: string;
}

export function node(
  id: string,
  formula: string,
  value: number | null,
  unit: string,
  children?: ExplainNode[],
  extra: Partial<Pick<ExplainNode, "params" | "confidence" | "note">> = {},
): ExplainNode {
  return { id, formula, value, unit, ...(children && children.length > 0 ? { children } : {}), ...extra };
}

const ORDER = ["high", "tenant", "medium", "estimate", "low", "unverified"] as const;

/** The weakest confidence of a set of provenance records. */
export function weakestConfidence(params: readonly Provenance[]): ExplainNode["confidence"] {
  let worst = 0;
  for (const p of params) worst = Math.max(worst, ORDER.indexOf(p.confidence as (typeof ORDER)[number]));
  return ORDER[worst];
}
