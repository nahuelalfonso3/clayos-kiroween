import type { AppGenome } from "../../../core/genome";
import { toSpecies } from "./species";

/**
 * Stamping: sets the fields of a born genome that the model never chooses.
 * Returns a new genome; the input is not changed. The species is kept from the
 * genome when it is already a valid species, otherwise derived from the request.
 */
export function stamp(
  genome: AppGenome,
  options: { request: string; now: Date | string },
): AppGenome {
  const species = toSpecies(genome.species);
  const born = typeof options.now === "string" ? options.now : options.now.toISOString();
  return {
    ...structuredClone(genome),
    format: 1,
    id: `${species}-v1`,
    species,
    gen: 1,
    parents: [],
    born,
    request: options.request,
    hypothesis: null,
  };
}
