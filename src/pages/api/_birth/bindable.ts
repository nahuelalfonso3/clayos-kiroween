import { KIT_TYPES, parseAppGenome, type AppGenome } from "../../../core/genome";
import type { CollectionSchema } from "../../../core/store";

/** Collections the shell uses for its own bookkeeping; never sent to the model, never bindable. */
export const INTERNAL_COLLECTIONS: readonly string[] = ["apps", "unborn"];

/**
 * Bindable_Genome: the genome passes `parseAppGenome`, uses only the eight kit
 * pieces, reads and writes only Store_Schema collections or the New_Collection,
 * never writes a system source, never touches an Internal_Collection, and any
 * New_Collection is a single non-system collection with a fresh name.
 */
export function isBindableGenome(
  genome: AppGenome,
  schema: readonly CollectionSchema[],
  newCollection: CollectionSchema | undefined,
): boolean {
  if (!parseAppGenome(genome).ok) return false;

  const known = new Map<string, CollectionSchema>();
  for (const c of schema) known.set(c.name, c);

  if (newCollection !== undefined) {
    if (newCollection.systemSource) return false;
    if (known.has(newCollection.name)) return false;
    if (INTERNAL_COLLECTIONS.includes(newCollection.name)) return false;
    known.set(newCollection.name, newCollection);
  }

  const kit: readonly string[] = KIT_TYPES;
  for (const block of genome.blocks) {
    if (!kit.includes(block.type)) return false;
    if (block.reads !== undefined) {
      if (INTERNAL_COLLECTIONS.includes(block.reads) || !known.has(block.reads)) return false;
    }
    if (block.writes !== undefined) {
      const target = known.get(block.writes);
      if (INTERNAL_COLLECTIONS.includes(block.writes) || !target || target.systemSource) return false;
    }
  }
  return true;
}
