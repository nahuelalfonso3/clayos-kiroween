import { describe, expect, it, vi } from "vitest";
import { DEMO_PROFILE_ID, NEWS_COLLECTION, createInMemoryStore } from "../../core/store";
import type { NewsAnswer, NewsSnapshot } from "../../pages/api/_news/news-schema";
import { NEWS_REFRESH_MS, startNewsFeeder, type NewsScheduler } from "./news-feeder";

const story = (id: string) => ({ id, title: `Story ${id}`, summary: "s", source: "hn", url: `https://example.test/${id}` });
const answer = (ids: string[]): NewsAnswer => ({
  stories: ids.map(story),
  fetchedAt: "2026-11-30T09:00:00.000Z",
  source: "live",
});
const bundled: NewsSnapshot = { fetchedAt: "2026-11-01T00:00:00.000Z", stories: [story("snap-1"), story("snap-2")] };

function setup(newsClient: () => Promise<NewsAnswer | null>) {
  const { store, feed } = createInMemoryStore();
  let tick: (() => void) | null = null;
  let interval: number | null = null;
  let cleared = false;
  const scheduler: NewsScheduler = {
    setInterval(cb, ms) {
      tick = cb;
      interval = ms;
      return "handle";
    },
    clearInterval() {
      cleared = true;
    },
  };
  const stop = startNewsFeeder({ newsClient, feed, store, profileId: DEMO_PROFILE_ID, bundled, scheduler });
  const ids = async () => (await store.read(DEMO_PROFILE_ID, NEWS_COLLECTION.name)).map((r) => r.id).sort();
  return { store, stop, ids, fire: () => tick?.(), interval: () => interval, cleared: () => cleared };
}

describe("startNewsFeeder", () => {
  it("feeds the stories on start and again after 15 minutes", async () => {
    const client = vi.fn<() => Promise<NewsAnswer | null>>().mockResolvedValueOnce(answer(["a", "b"])).mockResolvedValueOnce(answer(["c"]));
    const h = setup(client);
    expect(h.interval()).toBe(15 * 60 * 1000);
    expect(NEWS_REFRESH_MS).toBe(15 * 60 * 1000);
    await vi.waitFor(async () => expect(await h.ids()).toEqual(["a", "b"]));
    h.fire();
    await vi.waitFor(async () => expect(await h.ids()).toEqual(["c"]));
    expect(client).toHaveBeenCalledTimes(2);
    h.stop();
    expect(h.cleared()).toBe(true);
  });

  it("feeds the bundled snapshot when the call fails and news is empty", async () => {
    const h = setup(async () => null);
    await vi.waitFor(async () => expect(await h.ids()).toEqual(["snap-1", "snap-2"]));
  });

  it("keeps the stories already there when a later call fails", async () => {
    const client = vi.fn<() => Promise<NewsAnswer | null>>().mockResolvedValueOnce(answer(["a"])).mockResolvedValueOnce(null);
    const h = setup(client);
    await vi.waitFor(async () => expect(await h.ids()).toEqual(["a"]));
    h.fire();
    await vi.waitFor(() => expect(client).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(await h.ids()).toEqual(["a"]);
  });

  it("feeds nothing from an invalid answer", async () => {
    const invalid = { stories: [{ id: "x", title: "" }, { nope: 1 }], fetchedAt: "2026-11-30T09:00:00.000Z", source: "live" } as unknown as NewsAnswer;
    const h = setup(async () => invalid);
    // Nothing valid came back, so the bundled snapshot fills the empty collection; the invalid rows never appear.
    await vi.waitFor(async () => expect(await h.ids()).toEqual(["snap-1", "snap-2"]));
    expect(await h.ids()).not.toContain("x");
  });
});
