import arcillaVivaJson from "../../../genomes/visual/arcilla-viva.json";
import { parseVisualGenome, type VisualGenome } from "./schema";

/**
 * The default visual genome, "Arcilla viva" (Requirement 10.1).
 *
 * It comes from `genomes/visual/arcilla-viva.json` through a plain JSON import,
 * so there is no file I/O at runtime and the same code works under Vite (Astro
 * and Vitest) and `tsx`. The JSON file stays the single source of truth for the
 * species; this module never restates a value from it.
 *
 * Validation happens once, when this module is first imported. If the file
 * stops matching `VisualGenomeSchema`, the import throws an `Error` that names
 * the file and lists every failing field, so a broken default fails at once and
 * loudly instead of theming the OS with a wrong value.
 *
 * Ownership. The exported value is the parsed copy that Zod builds, never the
 * JSON module object, and it is deeply frozen. Every importer shares this one
 * instance, so a write by one of them would change the theme for all of them;
 * in strict mode (ES modules always are) such a write throws a `TypeError`
 * instead. To derive a new genome, build a new object (for example with
 * `structuredClone(DEFAULT_VISUAL_GENOME)`, which returns a mutable copy).
 *
 * Pure and deterministic: no DOM, no clock, no randomness, no file access.
 */

/** Repo-relative path of the source file, named in the error message. */
const DEFAULT_GENOME_FILE = "genomes/visual/arcilla-viva.json";

/** Freezes a JSON-shaped value and everything inside it. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** Validates the shipped JSON as a visual genome, or throws an error that names the file. */
function loadDefaultVisualGenome(): VisualGenome {
  const result = parseVisualGenome(arcillaVivaJson);
  if (!result.ok) {
    const fields = result.errors.map((error) => `  - ${error.path}: ${error.message}`).join("\n");
    throw new Error(`The default visual genome ${DEFAULT_GENOME_FILE} is not a valid visual genome:\n${fields}`);
  }
  return deepFreeze(result.value);
}

/** The Arcilla viva visual genome, validated and frozen. See the module notes above. */
export const DEFAULT_VISUAL_GENOME: VisualGenome = loadDefaultVisualGenome();
