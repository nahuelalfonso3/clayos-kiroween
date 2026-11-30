import { NewsSnapshotSchema, type NewsSnapshot } from "./news-schema";

const files = import.meta.glob("/src/demo/cache/news-snapshot.json", {
  eager: true,
  import: "default",
}) as Record<string, unknown>;

const EMPTY: NewsSnapshot = { fetchedAt: "1970-01-01T00:00:00.000Z", stories: [] };

/** The recorded News_Snapshot, or an empty one with no stories until it is recorded. */
export const NEWS_SNAPSHOT: NewsSnapshot = (() => {
  const raw = Object.values(files)[0];
  if (raw === undefined) return EMPTY;
  const parsed = NewsSnapshotSchema.safeParse(raw);
  return parsed.success ? parsed.data : EMPTY;
})();
