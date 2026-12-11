import ilLocalitiesJson from "../packs/il/localities.json";
import ilPackJson from "../packs/il/pack.json";
import { RegulationPackError } from "./errors";
import { checkPackIntegrity } from "./integrity";
import { applyOverrides, overridesTag, type PackOverride } from "./overrides";
import { LocalityIndex } from "./localities";
import { LocalitiesFile, RegulationPack } from "./schema";
import { RegulationView } from "./view";

export * from "./schema";
export * from "./select";
export { checkPackIntegrity } from "./integrity";
export { weightedStaircaseRate, type StaircaseTier } from "./formulas";
export { LocalityIndex, normalizeHebrew, type LocalityMatch } from "./localities";
export { RegulationView } from "./view";
export { RegulationPackError } from "./errors";
export { applyOverrides, overridableFamilies, overridesTag, type PackOverride } from "./overrides";

/** Parse and validate a pack (schema + integrity). Throws RegulationPackError with every problem found. */
export function parsePack(raw: unknown): RegulationPack {
  const parsed = RegulationPack.safeParse(raw);
  if (!parsed.success) {
    throw new RegulationPackError(
      "Regulation pack failed schema validation",
      parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    );
  }
  const problems = checkPackIntegrity(parsed.data);
  if (problems.length > 0) throw new RegulationPackError("Regulation pack failed integrity checks", problems);
  return parsed.data;
}

let ilPackCache: RegulationPack | undefined;
let ilLocalitiesCache: LocalityIndex | undefined;

/** The bundled Israel pack, validated once per process. */
export function israelPack(): RegulationPack {
  ilPackCache ??= parsePack(ilPackJson);
  return ilPackCache;
}

export function israelRegulation(): RegulationView {
  return new RegulationView(israelPack());
}

export function israelLocalities(): LocalityIndex {
  ilLocalitiesCache ??= new LocalityIndex(LocalitiesFile.parse(ilLocalitiesJson).localities);
  return ilLocalitiesCache;
}

const withOverrides = new Map<string, RegulationView>();

/**
 * The Israel pack with a company's overrides (B-08, F-11), validated like the pack itself. The version gets a
 * fingerprint of the overrides (2026.11.0+t1a2b3c4d), so every result records which values it used.
 */
export function israelRegulationWith(overrides: readonly PackOverride[] | undefined): RegulationView {
  if (!overrides || overrides.length === 0) return israelRegulation();
  const tag = overridesTag(overrides);
  let view = withOverrides.get(tag);
  if (!view) {
    const pack = parsePack(applyOverrides(israelPack(), overrides));
    pack.version = `${pack.version}+t${tag}`;
    view = new RegulationView(pack);
    if (withOverrides.size >= 200) withOverrides.clear();
    withOverrides.set(tag, view);
  }
  return view;
}
