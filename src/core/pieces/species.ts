import { INTERNAL_COLLECTIONS } from "../genome/bindable";
import { kebabName } from "../visual/stamping";

const MAX_SPECIES_CHARS = 24;

/**
 * The species of a request that grows into a Piece: its first three words as a kebab slug.
 * The shell offers this Collection to the model and the Record_Cache_Script records with it,
 * so a recorded Piece always binds to the Collection the shell offers.
 */
export function pieceSpeciesOf(request: string): string {
  const words = request.trim().split(/\s+/).slice(0, 3).join(" ");
  const slug = kebabName(words).slice(0, MAX_SPECIES_CHARS).replace(/-+$/, "");
  const base = slug.length > 0 ? slug : "piece";
  return INTERNAL_COLLECTIONS.includes(base) ? `${base}-piece` : base;
}
