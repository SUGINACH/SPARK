import type { LoadEstimateDto, LoadProfileDto } from "@spark/api-client";
import type { DesignInput } from "@spark/domain";
import type { Translator } from "@spark/i18n";

/** What a design's or a sizing run's consumption can come from: meter files and estimates of the project. */
export interface LoadChoices {
  profiles: LoadProfileDto[];
  estimates: LoadEstimateDto[];
}

type Load = DesignInput["load"];
const ESTIMATE = "est:";

export const isEstimateSource = (source: string) => source.startsWith(ESTIMATE);

/** The source select's value for a load; a new design starts from the newest meter file when there is one. */
export function sourceValue(load: Load | undefined, choices: LoadChoices, isNew: boolean): string {
  if (load?.kind === "meter") return load.profileId;
  if (load?.kind === "estimate") return ESTIMATE + load.estimateId;
  if (!load && isNew && choices.profiles[0]) return choices.profiles[0].id;
  return "annual";
}

export const loadPropertyType = (load: Load | undefined): string =>
  load && "propertyType" in load ? load.propertyType : "";

/** The load to send for the selected source. */
export function loadFromSource(source: string, annualKwh: number | undefined, propertyType: string) {
  if (source === "annual") return { kind: "annual", annualKwh, propertyType: propertyType || undefined };
  if (isEstimateSource(source)) return { kind: "estimate", estimateId: source.slice(ESTIMATE.length) };
  return { kind: "meter", profileId: source, propertyType: propertyType || undefined };
}

export function sourceOptions(t: Translator, choices: LoadChoices) {
  return [
    ...choices.profiles.map((p) => ({
      value: p.id,
      label: t.t("designs.loadSource.meter", { name: p.name }),
    })),
    ...choices.estimates.map((e) => ({
      value: ESTIMATE + e.id,
      label: t.t(e.kind === "inventory" ? "designs.loadSource.inventory" : "designs.loadSource.bills", {
        name: e.name,
      }),
    })),
    { value: "annual", label: t.t("designs.loadSource.annual") },
  ];
}
