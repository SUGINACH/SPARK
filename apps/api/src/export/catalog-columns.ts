import type { MessageKey } from "@spark/i18n";
import type { StyleName } from "./xlsx";

/**
 * The columns of the catalog workbook after the common ones (manufacturer, model, SKU, unit, group, in use):
 * the specs and rules of each category. The export writes them and the import reads them back by header.
 */
export type Spec = {
  key: string;
  label: MessageKey;
  style?: StyleName;
  kind?: "percent" | "list" | "type" | "bool";
  /** Shown in the export, ignored by the import (worked out from other columns). */
  derived?: boolean;
};

export const SPECS: Partial<Record<string, Spec[]>> = {
  panel: [
    { key: "powerW", label: "spec.powerW", style: "int" },
    { key: "lengthMm", label: "spec.lengthMm", style: "int" },
    { key: "widthMm", label: "spec.widthMm", style: "int" },
    { key: "spacingM2", label: "spec.spacingM2", style: "dec2" },
    { key: "footprintM2", label: "spec.footprintM2", style: "dec2", derived: true },
    { key: "efficiency", label: "spec.efficiency", style: "pct" },
    { key: "degradationFirstYear", label: "spec.degradationFirstYear", style: "pct" },
    { key: "degradationAnnual", label: "spec.degradationAnnual", style: "pct" },
    { key: "warrantyYears", label: "spec.warrantyYears", style: "int" },
  ],
  inverter: [
    { key: "type", label: "spec.type", kind: "type" },
    { key: "acKw", label: "spec.acKw", style: "dec1" },
    { key: "dcMinV", label: "spec.dcMinV", style: "int" },
    { key: "dcMaxV", label: "spec.dcMaxV", style: "int" },
    { key: "mpptCount", label: "spec.mpptCount", style: "int" },
    { key: "maxDcAcRatio", label: "spec.maxDcAcRatio", style: "dec2" },
    { key: "phases", label: "spec.phases", style: "int" },
    { key: "batteryGroups", label: "spec.batteryGroups", kind: "list" },
    { key: "warrantyYears", label: "spec.warrantyYears", style: "int" },
  ],
  battery: [
    { key: "nominalKwh", label: "spec.nominalKwh", style: "dec1" },
    { key: "depthOfDischarge", label: "spec.depthOfDischarge", style: "pct" },
    { key: "roundTripEfficiency", label: "spec.roundTripEfficiency", style: "pct" },
    { key: "cRate", label: "spec.cRate", style: "dec2" },
    { key: "voltageV", label: "spec.voltageV", style: "int" },
    { key: "warrantyYears", label: "spec.warrantyYears", style: "int" },
    { key: "warrantyCycles", label: "spec.warrantyCycles", style: "int" },
    { key: "warrantyCapacityShare", label: "spec.warrantyCapacityShare", style: "pct" },
    { key: "degradationAnnual", label: "spec.degradationAnnual", style: "pct" },
  ],
};
export const GENERAL: Spec[] = [{ key: "description", label: "spec.description" }];
export const RULES: Partial<Record<string, Spec[]>> = {
  inverter: [{ key: "maxParallel", label: "rule.maxParallel", style: "int" }],
  battery: [
    { key: "compatGroup", label: "rule.compatGroup" },
    { key: "maxParallel", label: "rule.maxParallel", style: "int" },
    { key: "maxPerInverter", label: "rule.maxPerInverter", style: "int" },
    { key: "bmsIncluded", label: "rule.bmsIncluded", kind: "bool" },
  ],
};
