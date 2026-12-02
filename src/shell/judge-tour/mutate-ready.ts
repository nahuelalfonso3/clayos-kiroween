import { lookupMutationCache, type MutationCache } from "../../core/evolution/mutation-cache";
import { incumbentOf } from "../../core/evolution/trials";
import type { EvolutionState } from "../../core/evolution/types";
import type { CollectionSchema } from "../../core/store";
import type { InstalledApp } from "../desktop/ProfileDesktop";

/**
 * The Mutate_Step's target: the id of the first Installed_App, in Dock order, whose Incumbent
 * has a Mutation_Cache_Entry (same Genome_Content_Key) that `applyMutation` accepts on it.
 * Null when none does. Pure.
 */
export function mutateReadyApp(
  installed: readonly InstalledApp[],
  evo: EvolutionState,
  cache: MutationCache,
  ctx: { schema: readonly CollectionSchema[]; now: Date },
): string | null {
  for (const app of installed) {
    const incumbent = incumbentOf(evo, app.species);
    if (!incumbent) continue;
    const version =
      Math.max(0, ...evo.specimens.filter((s) => s.species === app.species).map((s) => s.version)) + 1;
    if (lookupMutationCache(cache, incumbent.genome, { schema: ctx.schema, version, now: ctx.now })) {
      return app.id;
    }
  }
  return null;
}
