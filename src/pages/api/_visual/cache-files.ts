import { VisualCacheEntrySchema, type VisualCache } from "./visual-cache";

const files = import.meta.glob("/src/demo/cache/visual/*.json", {
  eager: true,
  import: "default",
}) as Record<string, unknown>;

/** The real Visual_Cache: every file under `src/demo/cache/visual/`, empty while the folder is. */
export const VISUAL_CACHE_ENTRIES: VisualCache = Object.keys(files)
  .sort()
  .map((path) => VisualCacheEntrySchema.parse(files[path]));
