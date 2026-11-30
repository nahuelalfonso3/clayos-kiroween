import type { NewsStory } from "./news-schema";

export const NEWS_TTL_MS = 15 * 60 * 1000;

export interface StoredNews {
  stories: NewsStory[];
  fetchedAt: Date;
}

/** The in-instance copy of the last live fetch. */
export interface NewsStore {
  get(): StoredNews | null;
  set(value: StoredNews): void;
}

export function createNewsStore(): NewsStore {
  let current: StoredNews | null = null;
  return {
    get: () => current,
    set: (value) => {
      current = value;
    },
  };
}

/** True when the stored copy is younger than 15 minutes at `now`. */
export function isFresh(stored: StoredNews, now: Date): boolean {
  const age = now.getTime() - stored.fetchedAt.getTime();
  return age >= 0 && age < NEWS_TTL_MS;
}
