import type { CollectionSchema } from "../store";
import { KIT_TYPES } from "./kit-types";
import type { AppGenome } from "./schema";
import { parseAppGenome } from "./validate";

/** Collections the shell uses for its own bookkeeping; never sent to the model, never bindable. */
export const INTERNAL_COLLECTIONS: readonly string[] = [
  "apps",
  "unborn",
  "specimens",
  "tasks",
  "selections",
  "visuals",
  "look-signals",
  "environment",
  "environment-use",
  "study-blocks",
  "settings",
  "demo-week",
  "hybrids",
  "pieces",
  "sync-journal",
  "desktop-icons",
];

/**
 * Bindable_Genome: the genome passes `parseAppGenome`, uses only the eight kit
 * pieces, reads and writes only Store_Schema collections or the New_Collection,
 * never writes a system source, never touches an Internal_Collection, and any
 * New_Collection is a single non-system collection with a fresh name.
 *
 * `preservedCustomIds` names blocks (the Incumbent's own `custom` blocks) that
 * skip the kit-type check; their `reads` and `writes` are still checked.
 */
export function isBindableGenome(
  genome: AppGenome,
  schema: readonly CollectionSchema[],
  newCollection: CollectionSchema | undefined,
  preservedCustomIds: ReadonlySet<string> = new Set(),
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
    if (!kit.includes(block.type) && !preservedCustomIds.has(block.id)) return false;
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
