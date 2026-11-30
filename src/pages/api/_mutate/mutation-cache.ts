import { z } from "zod";
import { genomeContentKey } from "../../../core/evolution/content-key";
import { applyMutation } from "../../../core/evolution/mutation-apply";
import { MutationProposalSchema } from "../../../core/evolution/proposal";
import type { AppGenome } from "../../../core/genome";
import type { CollectionSchema } from "../../../core/store";

/** One Mutation_Cache file. Only real model output is cached, so `recordedWith` is required. */
export const MutationCacheEntrySchema = z.strictObject({
  contentKey: z.string().regex(/^gck-[0-9a-f]{16}$/),
  genomeId: z.string().min(1),
  proposal: MutationProposalSchema,
  recordedWith: z.string().min(1),
  recordedAt: z.iso.datetime(),
});
export type MutationCacheEntry = z.infer<typeof MutationCacheEntrySchema>;

export type MutationCache = readonly MutationCacheEntry[];

/**
 * The first entry whose Genome_Content_Key matches the Incumbent AND whose proposal
 * `applyMutation` accepts on it (so a lock, a binding or a block limit still wins), or null.
 */
export function lookupMutationCache(
  cache: MutationCache,
  incumbent: AppGenome,
  ctx: { schema: readonly CollectionSchema[]; version: number; now: Date },
): { entry: MutationCacheEntry; candidate: AppGenome } | null {
  const key = genomeContentKey(incumbent);
  for (const entry of cache) {
    if (entry.contentKey !== key) continue;
    const result = applyMutation(incumbent, entry.proposal, ctx);
    if (result.kind === "candidate") return { entry, candidate: result.candidate };
  }
  return null;
}
