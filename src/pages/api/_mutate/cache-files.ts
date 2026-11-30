import { MutationCacheEntrySchema, type MutationCache } from "./mutation-cache";

const files = import.meta.glob("/src/demo/cache/mutate/*.json", {
  eager: true,
  import: "default",
}) as Record<string, unknown>;

/** The real Mutation_Cache: every file under `src/demo/cache/mutate/`, empty while the folder is. */
export const MUTATION_CACHE_ENTRIES: MutationCache = Object.keys(files)
  .sort()
  .map((path) => MutationCacheEntrySchema.parse(files[path]));
