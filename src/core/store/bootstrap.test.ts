import { describe, expect, it } from "vitest";
import {
  bootstrapStore,
  createInMemoryStore,
  createIndexedDbStore,
  NEWS_COLLECTION,
  SYSTEM_SOURCES,
  type StoreBootstrap,
} from "./bootstrap";
import { InMemoryStore } from "./memory-store";
import { MemoryBackend } from "./memory-backend";
import { createProfile } from "./profiles";
import { createRandom } from "../time/random";
import {
  StoreError,
  type CollectionSchema,
  type StoreErrorCode,
  type StoreRecord,
  type SystemSourceFeed,
} from "./types";

// Unit tests for the store bootstrap (Requirements 11.4, 11.21, 11.22). The shared
// contract and property suites over both implementations come in tasks 7.7 to 7.16.

const DATA_STORE_METHODS = ["defineCollection", "listCollections", "put", "read", "remove", "subscribe"];

const stories: StoreRecord[] = [
  { id: "a", title: "First", summary: "One", source: "news.ycombinator.com", url: "https://example.com/a" },
  { id: "b", title: "Second", summary: "Two", source: "news.ycombinator.com", url: "https://example.com/b" },
];

/** Both ways to build a store with `news` declared, so each check runs against both. */
const HELPERS: ReadonlyArray<readonly [string, () => Promise<StoreBootstrap>]> = [
  ["createInMemoryStore", async () => createInMemoryStore()],
  ["createIndexedDbStore over MemoryBackend", () => createIndexedDbStore(new MemoryBackend())],
];

async function expectStoreError(promise: Promise<unknown>, code: StoreErrorCode): Promise<void> {
  await expect(promise).rejects.toBeInstanceOf(StoreError);
  await expect(promise).rejects.toMatchObject({ code });
}

function codeOfThrow(fn: () => unknown): StoreErrorCode {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(StoreError);
    return (error as StoreError).code;
  }
  throw new Error("expected the call to throw a StoreError");
}

describe("NEWS_COLLECTION", () => {
  it("is the read-only news system source with the fields Dev News reads", () => {
    expect(NEWS_COLLECTION.name).toBe("news");
    expect(NEWS_COLLECTION.systemSource).toBe(true);
    expect(NEWS_COLLECTION.fields).toEqual(expect.arrayContaining(["title", "summary", "source", "url"]));
  });

  it("cannot be changed, so every Profile is built from the same declaration", () => {
    expect(Object.isFrozen(NEWS_COLLECTION)).toBe(true);
    expect(Object.isFrozen(NEWS_COLLECTION.fields)).toBe(true);
    expect(() => {
      NEWS_COLLECTION.fields.push("extra");
    }).toThrow(TypeError);
    expect(() => {
      (NEWS_COLLECTION as CollectionSchema).name = "other";
    }).toThrow(TypeError);
  });

  it("is the only entry of SYSTEM_SOURCES, which is also frozen", () => {
    expect(SYSTEM_SOURCES).toEqual([NEWS_COLLECTION]);
    expect(Object.isFrozen(SYSTEM_SOURCES)).toBe(true);
  });
});

describe("bootstrapStore faces", () => {
  const implementation = new InMemoryStore({ systemSources: [{ ...NEWS_COLLECTION, fields: [...NEWS_COLLECTION.fields] }] });
  const { store, feed } = bootstrapStore(implementation);

  it("gives apps a store with exactly the six DataStore methods and no feed", () => {
    expect("feed" in store).toBe(false);
    expect((store as unknown as Partial<SystemSourceFeed>).feed).toBeUndefined();
    expect(Object.keys(store).sort()).toEqual(DATA_STORE_METHODS);
    for (const name of DATA_STORE_METHODS) {
      expect(typeof (store as unknown as Record<string, unknown>)[name]).toBe("function");
    }
  });

  it("gives the privileged side a feed with only feed", () => {
    expect(Object.keys(feed)).toEqual(["feed"]);
    expect(typeof feed.feed).toBe("function");
  });

  it("keeps the implementation out of reach of apps", () => {
    expect(store).not.toBe(implementation);
    expect(feed).not.toBe(implementation);
    expect(Object.getPrototypeOf(store)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(feed)).toBe(Object.prototype);
    expect(Object.getOwnPropertyNames(store).sort()).toEqual(DATA_STORE_METHODS);
    expect(Object.getOwnPropertySymbols(store)).toEqual([]);
    for (const value of Object.values(store)) {
      expect(value).not.toBe(implementation);
    }
  });

  it("freezes both faces, so an app cannot replace a method", () => {
    expect(Object.isFrozen(store)).toBe(true);
    expect(Object.isFrozen(feed)).toBe(true);
    expect(() => {
      (store as { put: unknown }).put = () => Promise.resolve();
    }).toThrow(TypeError);
    expect(() => {
      (store as unknown as { feed: unknown }).feed = () => Promise.resolve();
    }).toThrow(TypeError);
  });

  it("forwards detached methods to the implementation", async () => {
    const { store: own, feed: ownFeed } = bootstrapStore(new InMemoryStore({ systemSources: [] }));
    const { defineCollection, listCollections, put, read, remove, subscribe } = own;

    defineCollection("p", { name: "notes", fields: ["text"], systemSource: false });
    expect(listCollections("p")).toEqual([{ name: "notes", fields: ["text"], systemSource: false }]);

    let notified = 0;
    const unsubscribe = subscribe("p", "notes", () => {
      notified += 1;
    });
    await put("p", "notes", { id: "n1", text: "hello" });
    expect(await read("p", "notes")).toEqual([{ id: "n1", text: "hello" }]);
    await remove("p", "notes", "n1");
    expect(await read("p", "notes")).toEqual([]);
    expect(notified).toBe(2);
    unsubscribe();

    await expectStoreError(ownFeed.feed("p", "notes", []), "unknown_collection");
  });
});

describe.each(HELPERS)("%s", (_name, create) => {
  it("lists news as a system source in a brand new Start your own profile and nothing else", async () => {
    const { store } = await create();
    const profileId = createProfile(createRandom(7));

    expect(store.listCollections(profileId)).toEqual([NEWS_COLLECTION]);
    expect(await store.read(profileId, "news")).toEqual([]);
  });

  it("lists news in the demo profile too", async () => {
    const { store } = await create();
    expect(store.listCollections("demo")).toEqual([NEWS_COLLECTION]);
  });

  it("fills news through the privileged face and lets the store face read it", async () => {
    const { store, feed } = await create();
    let notified = 0;
    store.subscribe("demo", "news", () => {
      notified += 1;
    });

    await feed.feed("demo", "news", stories);

    expect(await store.read("demo", "news")).toEqual(stories);
    expect(notified).toBe(1);
    expect(await store.read("other-profile", "news")).toEqual([]);
  });

  it("rejects put on news through the store face, before and after a feed", async () => {
    const { store, feed } = await create();
    const intruder: StoreRecord = { id: "x", title: "Mine" };

    await expectStoreError(store.put("demo", "news", intruder), "system_source_read_only");
    expect(await store.read("demo", "news")).toEqual([]);

    await feed.feed("demo", "news", stories);
    await expectStoreError(store.put("demo", "news", intruder), "system_source_read_only");
    expect(await store.read("demo", "news")).toEqual(stories);
  });

  it("rejects remove and defineCollection on news through the store face", async () => {
    const { store, feed } = await create();
    await feed.feed("demo", "news", stories);

    await expectStoreError(store.remove("demo", "news", "a"), "system_source_read_only");
    expect(
      codeOfThrow(() => store.defineCollection("demo", { name: "news", fields: ["title"], systemSource: false })),
    ).toBe("system_source_read_only");
    expect(await store.read("demo", "news")).toEqual(stories);
  });

  it("rejects feeding a collection that is not a system source", async () => {
    const { store, feed } = await create();
    store.defineCollection("demo", { name: "expenses", fields: ["amount"], systemSource: false });

    await expectStoreError(feed.feed("demo", "expenses", [{ id: "e1", amount: 3 }]), "unknown_collection");
    expect(await store.read("demo", "expenses")).toEqual([]);
  });

  it("builds independent stores on each call and never changes the shared declaration", async () => {
    const first = await create();
    const second = await create();

    await first.feed.feed("demo", "news", stories);

    expect(await first.store.read("demo", "news")).toEqual(stories);
    expect(await second.store.read("demo", "news")).toEqual([]);
    expect(NEWS_COLLECTION).toEqual({
      name: "news",
      fields: ["title", "summary", "source", "url"],
      systemSource: true,
    });
  });
});

describe("createIndexedDbStore", () => {
  it("persists through the injected backend, so reopening it restores app data", async () => {
    const backend = new MemoryBackend();
    const first = await createIndexedDbStore(backend);
    first.store.defineCollection("demo", { name: "notes", fields: ["text"], systemSource: false });
    await first.store.put("demo", "notes", { id: "n1", text: "kept" });

    const reopened = await createIndexedDbStore(backend);

    expect(reopened.store.listCollections("demo")).toEqual([
      NEWS_COLLECTION,
      { name: "notes", fields: ["text"], systemSource: false },
    ]);
    expect(await reopened.store.read("demo", "notes")).toEqual([{ id: "n1", text: "kept" }]);
  });
});
