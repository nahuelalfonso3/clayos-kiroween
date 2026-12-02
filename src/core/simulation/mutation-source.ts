import { lookupMutationCache, type MutationCache } from "../evolution/mutation-cache";
import type { MutationSource } from "../evolution/types";
import type { AppGenome } from "../genome";
import type { Clock } from "../time/clock";

const EPOCH = new Date(0);

/**
 * The Simulation_Mutation_Source: answers only from the Mutation_Cache, never from the network.
 * A hit whose proposal `applyMutation` accepts answers `origin: "cache"`; otherwise `onAsk` is
 * told which Incumbent had no entry and the answer is no proposal.
 *
 * The Candidate is stamped with `clock.now()` (the simulation's scripted clock); the schema and
 * version come from each ask (the Demo_Store_Schema the run was given).
 */
export function createSimulationMutationSource(
  cache: MutationCache,
  opts: { onAsk?: (incumbent: AppGenome) => void; clock?: Clock } = {},
): MutationSource {
  return {
    async propose({ incumbent, schema, nextVersion }) {
      const now = opts.clock ? opts.clock.now() : EPOCH;
      const hit = lookupMutationCache(cache, incumbent, { schema, version: nextVersion, now });
      if (hit) return { proposal: hit.entry.proposal, origin: "cache" };
      opts.onAsk?.(incumbent);
      return { proposal: null, why: "none" };
    },
  };
}
