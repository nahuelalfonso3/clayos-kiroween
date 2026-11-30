import { z } from "zod";
import type { NewsStory } from "./news-schema";

const API = "https://hacker-news.firebaseio.com/v0";
export const STORY_COUNT = 7;
const BATCH = 10;
const MAX_IDS = 60;

/** The fields of a Hacker News item that ClayOS reads. Unknown fields are ignored. */
const ItemSchema = z.object({
  id: z.number().int().nonnegative(),
  type: z.string(),
  title: z.string().optional(),
  url: z.string().optional(),
  score: z.number().optional(),
  descendants: z.number().optional(),
  dead: z.boolean().optional(),
  deleted: z.boolean().optional(),
});
type Item = z.infer<typeof ItemSchema>;

const IdsSchema = z.array(z.number().int().nonnegative());

type FetchFn = typeof fetch;

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "news.ycombinator.com";
  }
}

function isStory(item: Item): item is Item & { title: string } {
  return (
    item.type === "story" &&
    typeof item.title === "string" &&
    item.title.trim() !== "" &&
    item.deleted !== true &&
    item.dead !== true
  );
}

function toStory(item: Item & { title: string }): NewsStory {
  const discussion = `https://news.ycombinator.com/item?id=${item.id}`;
  const url = item.url && item.url.trim() !== "" ? item.url : discussion;
  return {
    id: `hn-${item.id}`,
    title: item.title.trim(),
    summary: `${item.score ?? 0} points · ${item.descendants ?? 0} comments`,
    source: hostOf(url),
    url,
  };
}

async function fetchItem(fetchFn: FetchFn, id: number, signal: AbortSignal): Promise<Item | null> {
  try {
    const response = await fetchFn(`${API}/item/${id}.json`, { signal });
    if (!response.ok) return null;
    const parsed = ItemSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    if (signal.aborted) throw new Error("aborted");
    return null;
  }
}

/**
 * The first 7 live stories of Hacker News, in rank order. Items that fail the schema,
 * are not stories, lack a title, or are dead or deleted are skipped.
 * Throws when the id list cannot be read or the signal aborts.
 */
export async function fetchTopStories(fetchFn: FetchFn, signal: AbortSignal): Promise<NewsStory[]> {
  const response = await fetchFn(`${API}/topstories.json`, { signal });
  if (!response.ok) throw new Error(`topstories ${response.status}`);
  const ids = IdsSchema.parse(await response.json()).slice(0, MAX_IDS);

  const stories: NewsStory[] = [];
  for (let i = 0; i < ids.length && stories.length < STORY_COUNT; i += BATCH) {
    const items = await Promise.all(ids.slice(i, i + BATCH).map((id) => fetchItem(fetchFn, id, signal)));
    for (const item of items) {
      if (stories.length >= STORY_COUNT) break;
      if (item && isStory(item)) stories.push(toStory(item));
    }
  }
  return stories;
}
