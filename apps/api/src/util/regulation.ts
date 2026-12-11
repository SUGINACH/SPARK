import type { CompanySettings } from "@spark/domain";
import {
  israelRegulationWith,
  RegulationPackError,
  type PackOverride,
  type RegulationView,
} from "@spark/regulation";
import { HttpError } from "../http/errors";

/** The regulation values a company's calculations use: the platform pack with its overrides (B-08, F-11). */
export function regulationFor(settings: Pick<CompanySettings, "regulationOverrides">): RegulationView {
  return israelRegulationWith((settings.regulationOverrides ?? []) as PackOverride[]);
}

/** Checks overrides against the pack before they are saved; a problem is a 400 with each problem listed. */
export function checkOverrides(settings: Pick<CompanySettings, "regulationOverrides">): RegulationView {
  try {
    return regulationFor(settings);
  } catch (e) {
    if (e instanceof RegulationPackError) {
      throw new HttpError(400, "INVALID_OVERRIDE", "An override does not fit the regulation pack.", {
        problems: e.problems,
      });
    }
    throw e;
  }
}
