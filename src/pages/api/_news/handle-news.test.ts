import { afterEach, describe, expect, it, vi } from "vitest";
import type { Clock } from "../../../core/time/clock";
import { handleNews, type NewsHandlerDeps } from "./handle-news";
import { createNewsStore } from "./news-cache";
import { NewsAnswerSchema, type NewsSnapshot } from "./news-schema";

const T0 = new Date("2026-11-24T09:00:00.000Z");
const MINUTE = 60_000;

const SNAPSHOT: NewsSnapshot = {
  fetchedAt: "2026-11-01T00:00:00.000Z",
  stories: [
    { id: "hn-1", title: "Snapshot story", summary: "1 points · 0 comments", source: "example.com", url: "https://example.com/s" },
  ],
};

/** Items by id. Ids 1..12 are served; the first 7 valid stories are 1, 3, 5, 6, 7, 8, 9. */
const ITEMS: Record<number, unknown> = {
  1: { id: 1, type: "story", title: "First", url: "https://blog.example.com/a", score: 120, descendants: 45 },
  2: { id: 2, type: "story", title: "Dead one", url: "https://dead.example.com", dead: true, score: 5 },
  3: { id: 3, type: "story", title: "Ask HN: something", score: 10, descendants: 3 },
  4: { id: 4, type: "story", title: "Deleted one", deleted: true },
  5: { id: 5, type: "story", title: "Fifth", url: "https://five.example.org/x", score: 50, descendants: 2 },
  6: { id: 6, type: "job", title: "Hiring", url: "https://jobs.example.com" },
  7: { id: 7, type: "story", title: "Seventh", url: "https://seven.example.net", score: 7, descendants: 1 },
  8: { id: 8, type: "story", score: "oops" },
  9: { id: 9, type: "story", title: "Ninth", url: "https://nine.example.com", score: 9, descendants: 9 },
  10: { id: 10, type: "story", title: "Tenth", url: "https://ten.example.com", score: 1, descendants: 0 },
  11: { id: 11, type: "story", title: "Eleventh", url: "https://eleven.example.com", score: 1, descendants: 0 },
  12: { id: 12, type: "story", title: "Twelfth", url: "https://twelve.example.com", score: 1, descendants: 0 },
  13: { id: 13, type: "story", title: "Thirteenth", url: "https://thirteen.example.com", score: 1, descendants: 0 },
};
const IDS = Object.keys(ITEMS).map(Number);

function okJson(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200 });
}

function hnFetch() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/topstories.json")) return okJson(IDS);
    const match = /\/item\/(\d+)\.json$/.exec(url);
    if (match) return okJson(ITEMS[Number(match[1])] ?? null);
    return new Response("nope", { status: 404 });
  });
}

function setup(fetchMock: ReturnType<typeof vi.fn>, now = { value: T0 }) {
  const clock: Clock = { now: () => new Date(now.value) };
  const store = createNewsStore();
  const deps: NewsHandlerDeps = {
    clock,
    fetch: fetchMock as unknown as typeof fetch,
    store,
    snapshot: SNAPSHOT,
  };
  const get = () => handleNews(new Request("https://clayos.test/api/news"), deps);
  return { deps, store, now, get };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("handleNews (Requirements 15.1-15.8)", () => {
  it("answers 405 for a POST and never fetches", async () => {
    const fetchMock = hnFetch();
    const { deps } = setup(fetchMock);
    const response = await handleNews(new Request("https://clayos.test/api/news", { method: "POST" }), deps);
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET");
    expect((await response.json()).code).toBe("method_not_allowed");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns the first 7 valid stories, skipping dead, deleted, job and malformed items", async () => {
    const { get } = setup(hnFetch());
    const response = await get();
    expect(response.status).toBe(200);
    const body = NewsAnswerSchema.parse(await response.json());
    expect(body.source).toBe("live");
    expect(body.fetchedAt).toBe(T0.toISOString());
    expect(body.stories.map((s) => s.id)).toEqual(["hn-1", "hn-3", "hn-5", "hn-7", "hn-9", "hn-10", "hn-11"]);
  });

  it("maps an item to a story, using the discussion URL when it has no URL", async () => {
    const { get } = setup(hnFetch());
    const { stories } = await (await get()).json();
    expect(stories[0]).toEqual({
      id: "hn-1",
      title: "First",
      summary: "120 points · 45 comments",
      source: "blog.example.com",
      url: "https://blog.example.com/a",
    });
    expect(stories[1]).toEqual({
      id: "hn-3",
      title: "Ask HN: something",
      summary: "10 points · 3 comments",
      source: "news.ycombinator.com",
      url: "https://news.ycombinator.com/item?id=3",
    });
  });

  it("reuses the stored copy within 15 minutes without fetching", async () => {
    const fetchMock = hnFetch();
    const { get, now } = setup(fetchMock);
    await get();
    const calls = fetchMock.mock.calls.length;
    now.value = new Date(T0.getTime() + 14 * MINUTE);
    const body = await (await get()).json();
    expect(fetchMock.mock.calls.length).toBe(calls);
    expect(body.source).toBe("stored");
    expect(body.fetchedAt).toBe(T0.toISOString());
  });

  it("fetches again once the stored copy is 15 minutes old", async () => {
    const fetchMock = hnFetch();
    const { get, now } = setup(fetchMock);
    await get();
    const calls = fetchMock.mock.calls.length;
    now.value = new Date(T0.getTime() + 15 * MINUTE);
    const body = await (await get()).json();
    expect(fetchMock.mock.calls.length).toBeGreaterThan(calls);
    expect(body.source).toBe("live");
  });

  it("falls back to the snapshot when the fetch fails and nothing is stored", async () => {
    const failing = vi.fn(async () => {
      throw new Error("network down");
    });
    const { get } = setup(failing);
    const body = NewsAnswerSchema.parse(await (await get()).json());
    expect(body.source).toBe("snapshot");
    expect(body.stories).toEqual(SNAPSHOT.stories);
    expect(body.fetchedAt).toBe(SNAPSHOT.fetchedAt);
  });

  it("falls back to the stored copy when a later fetch fails", async () => {
    const { deps, now } = setup(hnFetch());
    const first = await handleNews(new Request("https://clayos.test/api/news"), deps);
    const firstBody = await first.json();
    now.value = new Date(T0.getTime() + 60 * MINUTE);
    const failing = { ...deps, fetch: vi.fn(async () => new Response("err", { status: 500 })) as unknown as typeof fetch };
    const body = await (await handleNews(new Request("https://clayos.test/api/news"), failing)).json();
    expect(body.source).toBe("stored");
    expect(body.stories).toEqual(firstBody.stories);
    expect(body.fetchedAt).toBe(T0.toISOString());
  });

  it("gives up after 8 seconds and answers the stored copy, then the snapshot", async () => {
    vi.useFakeTimers();
    const hanging = vi.fn(() => new Promise<Response>(() => {}));

    const snapshotRun = setup(hanging);
    const pending = snapshotRun.get();
    await vi.advanceTimersByTimeAsync(7999);
    let settled = false;
    void pending.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await pending).status).toBe(200);
    expect((await (await pending.then((r) => r.clone())).json()).source).toBe("snapshot");

    const storedRun = setup(hanging);
    storedRun.store.set({ stories: SNAPSHOT.stories, fetchedAt: new Date(T0.getTime() - 60 * MINUTE) });
    const pendingStored = storedRun.get();
    await vi.advanceTimersByTimeAsync(8000);
    const body = await (await pendingStored).json();
    expect(body.source).toBe("stored");
  });

  it("sets Cache-Control for 15 minutes and a valid source on every answer", async () => {
    const live = await setup(hnFetch()).get();
    const snapshot = await setup(vi.fn(async () => { throw new Error("x"); })).get();
    for (const response of [live, snapshot]) {
      expect(response.headers.get("cache-control")).toBe("public, max-age=900, s-maxage=900");
      expect(["live", "stored", "snapshot"]).toContain((await response.json()).source);
    }
  });
});
