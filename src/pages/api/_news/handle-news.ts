import type { Clock } from "../../../core/time/clock";
import type { TypedError } from "../_birth/birth-answer";
import { fetchTopStories } from "./hacker-news";
import { isFresh, type NewsStore } from "./news-cache";
import { NewsAnswerSchema, type NewsAnswer, type NewsSnapshot } from "./news-schema";

export const NEWS_FETCH_TIMEOUT_MS = 8000;

export interface NewsHandlerDeps {
  clock: Clock;
  fetch: typeof fetch;
  store: NewsStore;
  snapshot: NewsSnapshot;
  timeoutMs?: number;
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

function answer(value: NewsAnswer): Response {
  const body = NewsAnswerSchema.parse(value);
  return json(body, 200, { "cache-control": "public, max-age=900, s-maxage=900" });
}

async function fetchLive(deps: NewsHandlerDeps) {
  const controller = new AbortController();
  const ms = deps.timeoutMs ?? NEWS_FETCH_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("timeout"));
    }, ms);
  });
  try {
    return await Promise.race([fetchTopStories(deps.fetch, controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** `GET /api/news`: fresh stored copy, else live fetch, else stored copy, else the snapshot. */
export async function handleNews(request: Request, deps: NewsHandlerDeps): Promise<Response> {
  if (request.method !== "GET") {
    const error: TypedError = { code: "method_not_allowed", message: "News is read with GET." };
    return json(error, 405, { allow: "GET", "cache-control": "no-store" });
  }

  const now = deps.clock.now();
  const stored = deps.store.get();
  if (stored && isFresh(stored, now)) {
    return answer({ stories: stored.stories, fetchedAt: stored.fetchedAt.toISOString(), source: "stored" });
  }

  try {
    const stories = await fetchLive(deps);
    if (stories.length > 0) {
      deps.store.set({ stories, fetchedAt: now });
      return answer({ stories, fetchedAt: now.toISOString(), source: "live" });
    }
  } catch {
    // Fall through to the stored copy, then the snapshot.
  }

  if (stored) {
    return answer({ stories: stored.stories, fetchedAt: stored.fetchedAt.toISOString(), source: "stored" });
  }
  return answer({ stories: deps.snapshot.stories, fetchedAt: deps.snapshot.fetchedAt, source: "snapshot" });
}
