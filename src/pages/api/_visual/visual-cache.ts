import { z } from "zod";
import { acceptVisual, type Acceptance } from "../../../core/visual/acceptance";
import { VisualModelOutputSchema, applyGeneChanges } from "../../../core/visual/gene-changes";
import type { VisualGenome } from "../../../core/visual/schema";
import { stampVisual } from "../../../core/visual/stamping";
import { cacheKey } from "../_birth/cache-key";

/** The request the judges' demo path asks for. Its answer is recorded in the Visual_Cache. */
export const VISUAL_DEMO_REQUEST = "make it feel like a library at night";

/** One Visual_Cache file. Only real model output is cached, so `recordedWith` is required. */
export const VisualCacheEntrySchema = z.strictObject({
  requests: z.array(z.string().min(1)).min(1),
  changes: VisualModelOutputSchema.shape.changes,
  name: VisualModelOutputSchema.shape.name,
  reason: VisualModelOutputSchema.shape.reason,
  recordedOn: z.string().min(1),
  recordedWith: z.string().min(1),
  recordedAt: z.iso.datetime(),
});
export type VisualCacheEntry = z.infer<typeof VisualCacheEntrySchema>;

export type VisualCache = readonly VisualCacheEntry[];

/**
 * The first entry whose `requests` hold the text's Cache_Key, with `acceptVisual`'s verdict
 * on `genome` (the accepted genome is stamped), or null. Matching uses the Cache_Key alone.
 */
export function lookupVisualCache(
  cache: VisualCache,
  text: string,
  genome: VisualGenome,
  takenIds: ReadonlySet<string>,
): { entry: VisualCacheEntry; result: Acceptance } | null {
  const key = cacheKey(text);
  for (const entry of cache) {
    if (!entry.requests.some((request) => cacheKey(request) === key)) continue;
    const verdict = acceptVisual(genome, applyGeneChanges(genome, entry.changes));
    const result: Acceptance =
      verdict.kind === "accepted"
        ? {
            kind: "accepted",
            genome: stampVisual(genome, verdict.genome, {
              name: entry.name,
              reason: entry.reason,
              takenIds,
            }),
          }
        : verdict;
    return { entry, result };
  }
  return null;
}
