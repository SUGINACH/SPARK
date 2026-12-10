import type {
  ComplementaryStorageTariff,
  CorporateTax,
  FitStaircase,
  IndividualTax,
  MeteringModelId,
  RegulationPack,
  TouCalendar,
  TouHolidayDefinition,
  TouPrices,
  UrbanPremium,
} from "./schema";
import {
  RegulationLookupError,
  selectEntry,
  type PackMeta,
  type Resolved,
  type SelectOptions,
} from "./select";

/** Typed, date-aware access to one regulation pack. Pure: no I/O, no clock. */
export class RegulationView {
  readonly pack: RegulationPack;
  private readonly meta: PackMeta;

  constructor(pack: RegulationPack) {
    this.pack = pack;
    this.meta = { id: pack.id, version: pack.version };
  }

  get timezone(): string {
    return this.pack.timezone;
  }

  vat(date: string, options: SelectOptions = {}): Resolved<{ rate: number }> {
    return selectEntry("vat", this.pack.vat, date, this.meta, options);
  }

  touCalendar(date: string, options: SelectOptions = {}): Resolved<TouCalendar> {
    return selectEntry("retail.touCalendar", this.pack.retail.touCalendar, date, this.meta, options);
  }

  touHolidayDefinition(date: string, options: SelectOptions = {}): Resolved<TouHolidayDefinition> {
    return selectEntry(
      "retail.touHolidayDefinition",
      this.pack.retail.touHolidayDefinition,
      date,
      this.meta,
      options,
    );
  }

  touPrices(voltage: string, date: string, options: SelectOptions = {}): Resolved<TouPrices> {
    const entries = this.pack.retail.touPrices[voltage];
    if (!entries) {
      throw new RegulationLookupError(
        "VALUE_NOT_LOADED",
        `retail.touPrices.${voltage}`,
        `No TOU prices for voltage '${voltage}'`,
      );
    }
    return selectEntry(`retail.touPrices.${voltage}`, entries, date, this.meta, options);
  }

  flatTariff(
    segment: string,
    date: string,
    options: SelectOptions = {},
  ): Resolved<{ price: number; unit: string }> {
    const entries = this.pack.retail.flatTariff[segment];
    if (!entries) {
      throw new RegulationLookupError(
        "VALUE_NOT_LOADED",
        `retail.flatTariff.${segment}`,
        `No flat tariff for '${segment}'`,
      );
    }
    return selectEntry(`retail.flatTariff.${segment}`, entries, date, this.meta, options);
  }

  /** FIT staircase applicable to a connection request submitted on `requestDate`. */
  fitStaircase(requestDate: string): Resolved<FitStaircase> {
    return selectEntry("generation.fitStaircase", this.pack.generation.fitStaircase, requestDate, this.meta);
  }

  fitTrack(id: string, requestDate: string) {
    const entries = this.pack.generation.fitTracks.filter((t) => t.id === id);
    return selectEntry(`generation.fitTracks.${id}`, entries, requestDate, this.meta);
  }

  urbanPremium(requestDate: string, options: SelectOptions = {}): Resolved<UrbanPremium> {
    return selectEntry(
      "generation.urbanPremium",
      this.pack.generation.urbanPremium,
      requestDate,
      this.meta,
      options,
    );
  }

  complementaryStorageTariff(requestDate: string): Resolved<ComplementaryStorageTariff> {
    return selectEntry(
      "generation.complementaryStorageTariff",
      this.pack.generation.complementaryStorageTariff,
      requestDate,
      this.meta,
    );
  }

  meteringModel(date: string): Resolved<{ default: MeteringModelId; options: MeteringModelId[] }> {
    return selectEntry("generation.meteringModel", this.pack.generation.meteringModel, date, this.meta);
  }

  individualTax(taxYear: number, options: SelectOptions = {}): Resolved<IndividualTax> {
    return selectEntry("tax.individual", this.pack.tax.individual, `${taxYear}-01-01`, this.meta, options);
  }

  corporateTax(taxYear: number, options: SelectOptions = {}): Resolved<CorporateTax> {
    return selectEntry("tax.corporate", this.pack.tax.corporate, `${taxYear}-01-01`, this.meta, options);
  }

  nonProfitTax(taxYear: number, options: SelectOptions = {}) {
    return selectEntry("tax.nonProfit", this.pack.tax.nonProfit, `${taxYear}-01-01`, this.meta, options);
  }

  /** Human-readable title of a source id (for explanations and reports). */
  sourceTitle(id: string): string {
    return this.pack.sources[id]?.title ?? id;
  }
}
