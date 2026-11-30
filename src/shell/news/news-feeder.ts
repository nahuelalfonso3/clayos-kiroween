import type { DataStore, StoreRecord, SystemSourceFeed } from "../../core/store";
import { NEWS_COLLECTION } from "../../core/store";
import {
  NewsStorySchema,
  type NewsAnswer,
  type NewsSnapshot,
} from "../../pages/api/_news/news-schema";

/** How often `news` is fed again while the Desktop is open (Requirement 16.3). */
export const NEWS_REFRESH_MS = 15 * 60 * 1000;

/** The timer surface the feeder needs, injected so tests can drive time. */
export interface NewsScheduler {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

/** The default scheduler over the platform timers. */
export const realScheduler: NewsScheduler = {
  setInterval: (callback, ms) => globalThis.setInterval(callback, ms),
  clearInterval: (handle) => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
};

export interface NewsFeederDeps {
  /** `fetchNews` from `src/ai/news-client.ts`: null when the call fails or the body is invalid. */
  newsClient: () => Promise<NewsAnswer | null>;
  /** The privileged face of the store bootstrap. Only the feeder gets it. */
  feed: SystemSourceFeed;
  /** The app-facing face, used to see whether `news` is empty. */
  store: DataStore;
  profileId: string;
  /** The News_Snapshot from the Bundled_Cache. */
  bundled: NewsSnapshot;
  scheduler?: NewsScheduler;
}

/** Keeps only the stories that pass the schema, as store records. */
function validRecords(stories: readonly unknown[]): StoreRecord[] {
  const records: StoreRecord[] = [];
  for (const story of stories) {
    const parsed = NewsStorySchema.safeParse(story);
    if (parsed.success) records.push({ ...parsed.data });
  }
  return records;
}

/**
 * Fetches the News_Endpoint on start and every 15 minutes, and feeds the valid
 * stories into `news` (Requirements 16.2, 16.3, 16.5). When the call fails and
 * `news` is empty, it feeds the bundled News_Snapshot instead (16.4). Returns a
 * stop function that cancels the timer and ignores any call still in flight.
 */
export function startNewsFeeder(deps: NewsFeederDeps): () => void {
  const { newsClient, feed, store, profileId, bundled } = deps;
  const scheduler = deps.scheduler ?? realScheduler;
  let stopped = false;
  let running = false;

  const refresh = async (): Promise<void> => {
    if (running) return;
    running = true;
    try {
      const answer = await newsClient().catch(() => null);
      if (stopped) return;

      const live = answer === null ? [] : validRecords(answer.stories);
      if (live.length > 0) {
        await feed.feed(profileId, NEWS_COLLECTION.name, live);
        return;
      }

      const current = await store.read(profileId, NEWS_COLLECTION.name);
      if (stopped || current.length > 0) return;
      const fallback = validRecords(bundled.stories);
      if (fallback.length > 0) await feed.feed(profileId, NEWS_COLLECTION.name, fallback);
    } catch {
      // A store failure must not break the timer; the next tick tries again.
    } finally {
      running = false;
    }
  };

  void refresh();
  const handle = scheduler.setInterval(() => void refresh(), NEWS_REFRESH_MS);

  return () => {
    stopped = true;
    scheduler.clearInterval(handle);
  };
}
