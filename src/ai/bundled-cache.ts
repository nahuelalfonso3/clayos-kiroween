import { CacheEntrySchema, type ResponseCache } from "../pages/api/_birth/response-cache";
import { MutationCacheEntrySchema, type MutationCache } from "../pages/api/_mutate/mutation-cache";
import { VisualCacheEntrySchema, type VisualCache } from "../pages/api/_visual/visual-cache";
import { NewsSnapshotSchema, type NewsSnapshot } from "../pages/api/_news/news-schema";

/** What the client build carries so the demo path works with no network and no API credit. */
export interface BundledCache {
  readonly responses: ResponseCache;
  readonly news: NewsSnapshot;
  readonly mutations: MutationCache;
  readonly visuals: VisualCache;
}

const birthFiles = import.meta.glob("/src/demo/cache/birth/*.json", {
  eager: true,
  import: "default",
}) as Record<string, unknown>;

const newsFiles = import.meta.glob("/src/demo/cache/news-snapshot.json", {
  eager: true,
  import: "default",
}) as Record<string, unknown>;

const mutationFiles = import.meta.glob("/src/demo/cache/mutate/*.json", {
  eager: true,
  import: "default",
}) as Record<string, unknown>;

const visualFiles = import.meta.glob("/src/demo/cache/visual/*.json", {
  eager: true,
  import: "default",
}) as Record<string, unknown>;

const EMPTY_NEWS: NewsSnapshot = { fetchedAt: "1970-01-01T00:00:00.000Z", stories: [] };

/** The Response_Cache: every recorded birth file, parsed with the schema. Empty while no file exists. */
export const BUNDLED_RESPONSES: ResponseCache = Object.keys(birthFiles)
  .sort()
  .map((path) => CacheEntrySchema.parse(birthFiles[path]));

/** The News_Snapshot, or an empty one while the file is absent. */
export const BUNDLED_NEWS: NewsSnapshot = (() => {
  const raw = Object.values(newsFiles)[0];
  if (raw === undefined) return EMPTY_NEWS;
  const parsed = NewsSnapshotSchema.safeParse(raw);
  return parsed.success ? parsed.data : EMPTY_NEWS;
})();

/** The Mutation_Cache: every recorded mutation file, parsed with the schema. Empty while no file exists. */
export const BUNDLED_MUTATIONS: MutationCache = Object.keys(mutationFiles)
  .sort()
  .map((path) => MutationCacheEntrySchema.parse(mutationFiles[path]));

/** The Visual_Cache: every recorded visual file, parsed with the schema. Empty while no file exists. */
export const BUNDLED_VISUALS: VisualCache = Object.keys(visualFiles)
  .sort()
  .map((path) => VisualCacheEntrySchema.parse(visualFiles[path]));

export const BUNDLED_CACHE: BundledCache = {
  responses: BUNDLED_RESPONSES,
  news: BUNDLED_NEWS,
  mutations: BUNDLED_MUTATIONS,
  visuals: BUNDLED_VISUALS,
};
