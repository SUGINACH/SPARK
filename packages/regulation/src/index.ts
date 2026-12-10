import ilLocalitiesJson from "../packs/il/localities.json";
import ilPackJson from "../packs/il/pack.json";
import { checkPackIntegrity } from "./integrity";
import { LocalityIndex } from "./localities";
import { LocalitiesFile, RegulationPack } from "./schema";
import { RegulationView } from "./view";

export * from "./schema";
export * from "./select";
export { checkPackIntegrity } from "./integrity";
export { weightedStaircaseRate, type StaircaseTier } from "./formulas";
export { LocalityIndex, normalizeHebrew, type LocalityMatch } from "./localities";
export { RegulationView } from "./view";

export class RegulationPackError extends Error {
  readonly problems: string[];
  constructor(message: string, problems: string[]) {
    super(`${message}:\n- ${problems.join("\n- ")}`);
    this.name = "RegulationPackError";
    this.problems = problems;
  }
}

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
