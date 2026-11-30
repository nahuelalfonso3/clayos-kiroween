import type { MutationClient } from "../../ai/mutation-client";
import type { MutationSource, NoProposalWhy } from "../../core/evolution/types";
import type { CollectionSchema } from "../../core/store";

/** Typed_Error codes the engine tells apart; any other code is a plain `error`. */
const KNOWN_CODES: readonly NoProposalWhy[] = ["cache_only", "daily_cap_reached", "rate_limited"];

export interface DesktopMutationSourceOptions {
  profileId: string;
  /** Store_Schema, Internal_Collections excluded. */
  schema: readonly CollectionSchema[];
}

/**
 * Adapts the Mutation_Client to the engine's `MutationSource`. A proposal comes back
 * with its origin; otherwise `why` keeps the Typed_Error code, `none` for a
 * No_Mutation_Answer, or `failed` for a call that got no valid answer.
 */
export function createDesktopMutationSource(
  client: MutationClient,
  options: DesktopMutationSourceOptions,
): MutationSource {
  return {
    async propose(input) {
      const answer = await client.requestMutation({
        profileId: options.profileId,
        incumbent: input.incumbent,
        fitness: input.fitness,
        collections: input.schema.length > 0 ? input.schema : options.schema,
        nextVersion: input.nextVersion,
      });
      if ("code" in answer) {
        const why = KNOWN_CODES.find((code) => code === answer.code);
        return { proposal: null, why: why ?? "error" };
      }
      if (answer.kind === "mutated") return { proposal: answer.proposal, origin: answer.origin };
      if (answer.kind === "none") return { proposal: null, why: "none" };
      return { proposal: null, why: "failed" };
    },
  };
}
