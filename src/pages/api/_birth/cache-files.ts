import { CacheEntrySchema, type ResponseCache } from "./response-cache";

const files = import.meta.glob("/src/demo/cache/birth/*.json", {
  eager: true,
  import: "default",
}) as Record<string, unknown>;

/** The real Response_Cache: every file under `src/demo/cache/birth/`, parsed with `CacheEntrySchema`. */
export const CACHE_ENTRIES: ResponseCache = Object.keys(files)
  .sort()
  .map((path) => CacheEntrySchema.parse(files[path]));
