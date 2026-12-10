import type { RegulationPack } from "./schema";
import type { DatedEntryLike } from "./select";

/**
 * Structural checks that a schema cannot express: references, overlaps, coverage, tier continuity.
 * Returns a list of problems (empty = valid). Run on every load and in CI.
 */
export function checkPackIntegrity(pack: RegulationPack): string[] {
  const problems: string[] = [];
  const sourceIds = new Set(Object.keys(pack.sources));

  const families: [string, readonly DatedEntryLike<unknown>[]][] = [
    ["vat", pack.vat],
    ["retail.touCalendar", pack.retail.touCalendar],
    ["retail.touHolidayDefinition", pack.retail.touHolidayDefinition],
    ...Object.entries(pack.retail.touPrices).map(
      ([k, v]) => [`retail.touPrices.${k}`, v] as [string, readonly DatedEntryLike<unknown>[]],
    ),
    ...Object.entries(pack.retail.flatTariff).map(
      ([k, v]) => [`retail.flatTariff.${k}`, v] as [string, readonly DatedEntryLike<unknown>[]],
    ),
    ["generation.fitStaircase", pack.generation.fitStaircase],
    ["generation.urbanPremium", pack.generation.urbanPremium],
    ["generation.complementaryStorageTariff", pack.generation.complementaryStorageTariff],
    ["generation.meteringModel", pack.generation.meteringModel],
    ["tax.individual", pack.tax.individual],
    ["tax.corporate", pack.tax.corporate],
    ["tax.nonProfit", pack.tax.nonProfit],
  ];
  const trackIds = [...new Set(pack.generation.fitTracks.map((t) => t.id))];
  for (const id of trackIds) {
    families.push([`generation.fitTracks.${id}`, pack.generation.fitTracks.filter((t) => t.id === id)]);
  }

  for (const [family, entries] of families) {
    for (const e of entries) {
      if (e.validTo !== null && e.validTo < e.validFrom) {
        problems.push(`${family}: validTo ${e.validTo} is before validFrom ${e.validFrom}`);
      }
      for (const s of e.sources) {
        if (!sourceIds.has(s)) problems.push(`${family}: unknown source '${s}'`);
      }
    }
    for (const status of ["inForce", "proposed"] as const) {
      const group = entries
        .filter((e) => (e.status ?? "inForce") === status)
        .slice()
        .sort((a, b) => a.validFrom.localeCompare(b.validFrom));
      for (let i = 1; i < group.length; i++) {
        const prev = group[i - 1]!;
        const cur = group[i]!;
        if (prev.validTo === null || prev.validTo >= cur.validFrom) {
          problems.push(
            `${family}: ${status} entries starting ${prev.validFrom} and ${cur.validFrom} overlap`,
          );
        }
      }
    }
  }

  for (const id of pack.retail.touApplicability.sources) {
    if (!sourceIds.has(id)) problems.push(`retail.touApplicability: unknown source '${id}'`);
  }

  for (const entry of pack.retail.touCalendar) {
    const months = entry.value.seasons.flatMap((s) => s.months).sort((a, b) => a - b);
    const expected = Array.from({ length: 12 }, (_, i) => i + 1);
    if (months.join(",") !== expected.join(",")) {
      problems.push(`retail.touCalendar@${entry.validFrom}: seasons must cover months 1..12 exactly once`);
    }
    const days = [...entry.value.weekdayDays, ...entry.value.fridayDays, ...entry.value.restDayDays].sort();
    if (days.join(",") !== "0,1,2,3,4,5,6") {
      problems.push(`retail.touCalendar@${entry.validFrom}: day types must partition 0..6`);
    }
    for (const season of entry.value.seasons) {
      for (const windows of Object.values(season.peakWindows)) {
        for (const [start, end] of windows) {
          if (end <= start)
            problems.push(`retail.touCalendar@${entry.validFrom}: empty window ${start}-${end}`);
        }
      }
    }
  }

  for (const entry of pack.generation.fitStaircase) {
    const tiers = entry.value.tiers;
    if (tiers[0]?.fromKw !== 0)
      problems.push(`generation.fitStaircase@${entry.validFrom}: first tier must start at 0`);
    for (let i = 1; i < tiers.length; i++) {
      if (tiers[i]!.fromKw !== tiers[i - 1]!.toKw) {
        problems.push(
          `generation.fitStaircase@${entry.validFrom}: tiers are not contiguous at ${tiers[i]!.fromKw}`,
        );
      }
    }
    const last = tiers[tiers.length - 1];
    if (last && last.toKw !== entry.value.maxKw) {
      problems.push(`generation.fitStaircase@${entry.validFrom}: last tier must end at maxKw`);
    }
  }

  return problems;
}
