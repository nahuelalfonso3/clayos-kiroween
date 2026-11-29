import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRandom } from "../time/random";
import { NEWS_COLLECTION } from "./bootstrap";
import { createProfile, DEMO_PROFILE_ID } from "./profiles";
import { STORE_IMPLEMENTATIONS } from "./testing/implementations";
import {
  StoreError,
  type CollectionSchema,
  type DataStore,
  type StoreErrorCode,
  type StoreRecord,
  type SystemSourceFeed,
} from "./types";

// Example-based unit tests for the store contract, run over both implementations
// (`InMemoryStore` and `IndexedDbStoreAdapter` over `MemoryBackend`)
// (Requirements 11.4, 11.7, 11.9, 11.15, 11.21, 11.22). The numbered properties
// live in the `*.prop.test.ts` files next to this one; the focused unit tests of
// each class live in `memory-store.test.ts`, `indexeddb-store.test.ts`,
// `bootstrap.test.ts` and `profiles.test.ts`.
//
// Order: `read` returns insertion order in `InMemoryStore` and key order in the
// IndexedDB adapter, so every comparison of more than one record sorts by id.

const DEMO = DEMO_PROFILE_ID;
/** A "Start your own" profile id, from a fixed seed. */
const FRESH_PROFILE = createProfile(createRandom(20_261_129));

const DATA_STORE_METHODS = ["defineCollection", "listCollections", "put", "read", "remove", "subscribe"];

/** What `listCollections` must report for `news`: written out, not taken from the constant under test. */
const EXPECTED_NEWS: CollectionSchema = {
  name: "news",
  fields: ["title", "summary", "source", "url"],
  systemSource: true,
};
const EXPENSES: CollectionSchema = { name: "expenses", fields: ["amount", "note"], systemSource: false };
const NOTES: CollectionSchema = { name: "notes", fields: ["text", "tags"], systemSource: false };

const STORIES: StoreRecord[] = [
  { id: "b", title: "Second", summary: "Two", source: "news.ycombinator.com", url: "https://example.com/b" },
  { id: "a", title: "First", summary: "One", source: "news.ycombinator.com", url: "https://example.com/a" },
];

function sortById(records: StoreRecord[]): StoreRecord[] {
  return [...records].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
}

/** The single record of a read, failing clearly if there is not exactly one. */
function only(records: StoreRecord[]): StoreRecord {
  const [record] = records;
  if (records.length !== 1 || record === undefined) {
    throw new Error(`expected exactly one record, received ${records.length}`);
  }
  return record;
}

/** Awaits a promise that must reject with a `StoreError` of the given code. */
async function expectStoreError(promise: Promise<unknown>, code: StoreErrorCode): Promise<void> {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(StoreError);
  expect((error as StoreError).code).toBe(code);
}

/** Calls `fn`, which must throw a `StoreError` of the given code synchronously. */
function expectThrowsStoreError(fn: () => unknown, code: StoreErrorCode): void {
  let thrown: unknown;
  try {
    fn();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(StoreError);
  expect((thrown as StoreError).code).toBe(code);
}

/** A tick later than any microtask chain, so an unhandled rejection would have been reported. */
function nextMacrotask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 10));
}

// A different schema for the name `expenses`, each differing in one way.
const CONFLICTING_REDEFINES: ReadonlyArray<{ label: string; schema: CollectionSchema }> = [
  { label: "an extra field", schema: { ...EXPENSES, fields: ["amount", "note", "date"] } },
  { label: "a missing field", schema: { ...EXPENSES, fields: ["amount"] } },
  { label: "the same fields in another order", schema: { ...EXPENSES, fields: ["note", "amount"] } },
  { label: "other fields entirely", schema: { ...EXPENSES, fields: ["total"] } },
];

// Every way an app can try to define over `news`.
const NEWS_REDEFINES: ReadonlyArray<{ label: string; schema: CollectionSchema }> = [
  { label: "the identical news schema", schema: EXPECTED_NEWS },
  { label: "news with other fields, still a system source", schema: { ...EXPECTED_NEWS, fields: ["title"] } },
  { label: "news with the same fields but systemSource false", schema: { ...EXPECTED_NEWS, systemSource: false } },
  { label: "news with other fields and systemSource false", schema: { name: "news", fields: ["headline"], systemSource: false } },
];

// Documented decision: a malformed schema is `invalid_input` (see `CollectionSchemaSchema`).
const MALFORMED_SCHEMAS: ReadonlyArray<{ label: string; schema: unknown }> = [
  { label: "an empty name", schema: { name: "", fields: [], systemSource: false } },
  { label: "an empty field name", schema: { name: "tasks", fields: [""], systemSource: false } },
  { label: "fields that are not an array", schema: { name: "tasks", fields: "title", systemSource: false } },
  { label: "a missing systemSource", schema: { name: "tasks", fields: [] } },
  { label: "an unknown key", schema: { name: "tasks", fields: [], systemSource: false, extra: true } },
  { label: "no object at all", schema: null },
];

// Documented decision: a record needs a string `id` and JSON-only fields (see `StoreRecordSchema`).
const MALFORMED_RECORDS: ReadonlyArray<{ label: string; record: unknown }> = [
  { label: "no id", record: { note: "no id" } },
  { label: "a numeric id", record: { id: 1, note: "numeric id" } },
  { label: "a null id", record: { id: null } },
  { label: "a NaN field", record: { id: "x", amount: Number.NaN } },
  { label: "an undefined field", record: { id: "x", note: undefined } },
  { label: "a Date field", record: { id: "x", at: new Date(0) } },
];

describe.each(STORE_IMPLEMENTATIONS)("$name", (implementation) => {
  let store: DataStore;
  let feed: SystemSourceFeed;

  beforeEach(async () => {
    ({ store, feed } = await implementation.create());
  });

  // -------------------------------------------------------------------------
  // listCollections (Requirement 11.9)
  // -------------------------------------------------------------------------

  describe("listCollections (11.9)", () => {
    it("describes news as a system source with the fields Dev News reads", () => {
      expect(store.listCollections(DEMO)).toStrictEqual([EXPECTED_NEWS]);
      expect(NEWS_COLLECTION).toStrictEqual(EXPECTED_NEWS);
    });

    it("describes a defined collection by name, fields and systemSource false, after news, in definition order", () => {
      store.defineCollection(DEMO, NOTES);
      store.defineCollection(DEMO, EXPENSES);

      expect(store.listCollections(DEMO)).toStrictEqual([EXPECTED_NEWS, NOTES, EXPENSES]);
    });

    it("gives each descriptor exactly name, fields and systemSource", () => {
      store.defineCollection(DEMO, EXPENSES);

      for (const descriptor of store.listCollections(DEMO)) {
        expect(Object.keys(descriptor).sort()).toStrictEqual(["fields", "name", "systemSource"]);
      }
    });

    it("lists a collection only in the profile that defined it", () => {
      store.defineCollection(DEMO, EXPENSES);

      expect(store.listCollections(DEMO).map((collection) => collection.name)).toStrictEqual(["news", "expenses"]);
      expect(store.listCollections(FRESH_PROFILE)).toStrictEqual([EXPECTED_NEWS]);
    });

    it("returns copies, so changing a descriptor changes nothing in the store", () => {
      store.defineCollection(DEMO, EXPENSES);

      const listed = store.listCollections(DEMO);
      for (const descriptor of listed) {
        descriptor.name = "changed";
        descriptor.fields.push("changed");
        descriptor.systemSource = !descriptor.systemSource;
      }
      listed.length = 0;

      expect(store.listCollections(DEMO)).toStrictEqual([EXPECTED_NEWS, EXPENSES]);
    });
  });

  // -------------------------------------------------------------------------
  // Profiles (Requirement 11.4)
  // -------------------------------------------------------------------------

  describe("profiles (11.4)", () => {
    it.each([
      { label: "the demo profile", profileId: DEMO },
      { label: "a fresh createProfile() profile", profileId: FRESH_PROFILE },
    ])("$label has no app data and lists only news", async ({ profileId }) => {
      expect(store.listCollections(profileId)).toStrictEqual([EXPECTED_NEWS]);
      expect(await store.read(profileId, "news")).toStrictEqual([]);
      // A collection nobody defined reads as empty rather than failing.
      expect(await store.read(profileId, "expenses")).toStrictEqual([]);
    });

    it("keeps a Start your own profile separate from the demo profile", async () => {
      expect(FRESH_PROFILE).not.toBe(DEMO);
      store.defineCollection(DEMO, EXPENSES);
      await store.put(DEMO, "expenses", { id: "e1", amount: 180, note: "Coffee" });
      await feed.feed(DEMO, "news", STORIES);

      // The demo data does not show up in the new profile, defined or not.
      expect(store.listCollections(FRESH_PROFILE)).toStrictEqual([EXPECTED_NEWS]);
      expect(await store.read(FRESH_PROFILE, "expenses")).toStrictEqual([]);
      expect(await store.read(FRESH_PROFILE, "news")).toStrictEqual([]);

      store.defineCollection(FRESH_PROFILE, EXPENSES);
      expect(await store.read(FRESH_PROFILE, "expenses")).toStrictEqual([]);

      // And writing to the new profile leaves the demo untouched.
      await store.put(FRESH_PROFILE, "expenses", { id: "e2", amount: 5, note: "Mine" });
      expect(await store.read(DEMO, "expenses")).toStrictEqual([{ id: "e1", amount: 180, note: "Coffee" }]);
    });

    it("keeps two profiles created from one generator separate", async () => {
      const random = createRandom(7);
      const first = createProfile(random);
      const second = createProfile(random);
      expect(first).not.toBe(second);

      store.defineCollection(first, NOTES);
      await store.put(first, "notes", { id: "n1", text: "only in the first" });
      await feed.feed(first, "news", STORIES);

      expect(store.listCollections(second)).toStrictEqual([EXPECTED_NEWS]);
      expect(await store.read(second, "notes")).toStrictEqual([]);
      expect(await store.read(second, "news")).toStrictEqual([]);
    });

    it("lets a fresh profile define, write and read like any other", async () => {
      store.defineCollection(FRESH_PROFILE, NOTES);
      await store.put(FRESH_PROFILE, "notes", { id: "n1", text: "hello", tags: [] });

      expect(store.listCollections(FRESH_PROFILE)).toStrictEqual([EXPECTED_NEWS, NOTES]);
      expect(await store.read(FRESH_PROFILE, "notes")).toStrictEqual([{ id: "n1", text: "hello", tags: [] }]);
    });

    it("does not mix up ids that contain ':' (profile a / collection b:c versus profile a:b / collection c)", async () => {
      store.defineCollection("a", { name: "b:c", fields: ["v"], systemSource: false });
      store.defineCollection("a:b", { name: "c", fields: ["v"], systemSource: false });
      const heardFirst = vi.fn();
      const heardSecond = vi.fn();
      store.subscribe("a", "b:c", heardFirst);
      store.subscribe("a:b", "c", heardSecond);

      await store.put("a", "b:c", { id: "1", v: "first" });

      expect(await store.read("a", "b:c")).toStrictEqual([{ id: "1", v: "first" }]);
      expect(await store.read("a:b", "c")).toStrictEqual([]);
      expect(heardFirst).toHaveBeenCalledTimes(1);
      expect(heardSecond).not.toHaveBeenCalled();

      await store.put("a:b", "c", { id: "1", v: "second" });

      expect(await store.read("a", "b:c")).toStrictEqual([{ id: "1", v: "first" }]);
      expect(await store.read("a:b", "c")).toStrictEqual([{ id: "1", v: "second" }]);
      expect(store.listCollections("a").map((collection) => collection.name)).toStrictEqual(["news", "b:c"]);
      expect(store.listCollections("a:b").map((collection) => collection.name)).toStrictEqual(["news", "c"]);
    });

    it("does not mix up profile a with profile a:b for the same collection", async () => {
      store.defineCollection("a", NOTES);
      store.defineCollection("a:b", NOTES);

      await store.put("a", "notes", { id: "1", text: "in a" });

      expect(await store.read("a:b", "notes")).toStrictEqual([]);
      expect(await store.read("a", "notes")).toStrictEqual([{ id: "1", text: "in a" }]);
    });
  });

  // -------------------------------------------------------------------------
  // news (Requirements 11.7, 11.20 to 11.23)
  // -------------------------------------------------------------------------

  describe("news (11.7)", () => {
    it("reads back what the privileged feed filled, and notifies its subscribers", async () => {
      const listener = vi.fn();
      store.subscribe(DEMO, "news", listener);

      await feed.feed(DEMO, "news", structuredClone(STORIES));

      expect(sortById(await store.read(DEMO, "news"))).toStrictEqual(sortById(STORIES));
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenLastCalledWith("news");
    });

    it("replaces an earlier snapshot with the next feed", async () => {
      await feed.feed(DEMO, "news", structuredClone(STORIES));
      const latest: StoreRecord[] = [{ id: "c", title: "Third", summary: "Three", source: "hn", url: "https://example.com/c" }];

      await feed.feed(DEMO, "news", latest);

      expect(await store.read(DEMO, "news")).toStrictEqual(latest);
    });

    it("fills one profile only", async () => {
      await feed.feed(DEMO, "news", structuredClone(STORIES));

      expect(await store.read(FRESH_PROFILE, "news")).toStrictEqual([]);
      expect(sortById(await store.read(DEMO, "news"))).toStrictEqual(sortById(STORIES));
    });

    it("keeps its own copy of what was fed and hands out copies on read", async () => {
      const fed = structuredClone(STORIES);
      await feed.feed(DEMO, "news", fed);

      const first = fed[0];
      if (first === undefined) throw new Error("the fixture has stories");
      first.title = "changed after the feed";
      fed.length = 0;

      const read = await store.read(DEMO, "news");
      expect(sortById(read)).toStrictEqual(sortById(STORIES));
      read.length = 0;
      expect(await store.read(DEMO, "news")).toHaveLength(STORIES.length);
    });

    it("rejects put and remove through the store face, before and after a feed", async () => {
      // A malformed record is still system_source_read_only: the guard on the collection runs first.
      const intruders: unknown[] = [{ id: "x", title: "Mine" }, { id: 1 }];

      for (const intruder of intruders) {
        await expectStoreError(store.put(DEMO, "news", intruder as StoreRecord), "system_source_read_only");
      }
      await expectStoreError(store.remove(DEMO, "news", "a"), "system_source_read_only");
      expect(await store.read(DEMO, "news")).toStrictEqual([]);

      await feed.feed(DEMO, "news", structuredClone(STORIES));
      for (const intruder of intruders) {
        await expectStoreError(store.put(DEMO, "news", intruder as StoreRecord), "system_source_read_only");
      }
      await expectStoreError(store.remove(DEMO, "news", "a"), "system_source_read_only");
      expect(sortById(await store.read(DEMO, "news"))).toStrictEqual(sortById(STORIES));
    });
  });

  // -------------------------------------------------------------------------
  // The app-facing face (Requirements 11.21, 11.22)
  // -------------------------------------------------------------------------

  describe("the DataStore face (11.21, 11.22)", () => {
    it("has no feed", () => {
      expect("feed" in store).toBe(false);
      expect(Reflect.get(store, "feed")).toBeUndefined();
    });

    it("has exactly the six DataStore methods and nothing else", () => {
      expect(Object.keys(store).sort()).toStrictEqual(DATA_STORE_METHODS);
      for (const name of DATA_STORE_METHODS) {
        expect(typeof Reflect.get(store, name)).toBe("function");
      }
    });

    it("keeps feed on a separate face that holds only feed", () => {
      expect(feed).not.toBe(store);
      expect(Object.keys(feed)).toStrictEqual(["feed"]);
      expect(typeof feed.feed).toBe("function");
      for (const name of DATA_STORE_METHODS) {
        expect(name in feed).toBe(false);
      }
    });
  });

  // -------------------------------------------------------------------------
  // subscribe (Requirement 11.15)
  // -------------------------------------------------------------------------

  describe("subscribe (11.15)", () => {
    it("returns an unsubscribe function, and calling it does not throw, even twice", () => {
      store.defineCollection(DEMO, EXPENSES);

      const unsubscribe = store.subscribe(DEMO, "expenses", () => {});

      expect(typeof unsubscribe).toBe("function");
      expect(() => unsubscribe()).not.toThrow();
      expect(() => unsubscribe()).not.toThrow();
    });

    it("accepts a subscription to a collection that is not defined yet, and hears its first put", async () => {
      const listener = vi.fn();
      const unsubscribe = store.subscribe(DEMO, "expenses", listener);
      expect(typeof unsubscribe).toBe("function");

      store.defineCollection(DEMO, EXPENSES);
      await store.put(DEMO, "expenses", { id: "e1", amount: 1 });

      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("notifies with the collection name after each put and each remove that deleted a record, until unsubscribed", async () => {
      store.defineCollection(DEMO, EXPENSES);
      const listener = vi.fn();
      const unsubscribe = store.subscribe(DEMO, "expenses", listener);

      await store.put(DEMO, "expenses", { id: "e1", amount: 1 });
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenLastCalledWith("expenses");

      await store.put(DEMO, "expenses", { id: "e1", amount: 2 });
      expect(listener).toHaveBeenCalledTimes(2);

      await store.remove(DEMO, "expenses", "missing");
      expect(listener).toHaveBeenCalledTimes(2);

      await store.remove(DEMO, "expenses", "e1");
      expect(listener).toHaveBeenCalledTimes(3);
      expect(listener).toHaveBeenLastCalledWith("expenses");

      unsubscribe();
      await store.put(DEMO, "expenses", { id: "e2", amount: 3 });
      await store.remove(DEMO, "expenses", "e2");
      expect(listener).toHaveBeenCalledTimes(3);
    });

    it("unsubscribes only the listener whose function was called", async () => {
      store.defineCollection(DEMO, EXPENSES);
      const leaves = vi.fn();
      const stays = vi.fn();
      const unsubscribeLeaves = store.subscribe(DEMO, "expenses", leaves);
      store.subscribe(DEMO, "expenses", stays);

      unsubscribeLeaves();
      await store.put(DEMO, "expenses", { id: "e1", amount: 1 });

      expect(leaves).not.toHaveBeenCalled();
      expect(stays).toHaveBeenCalledTimes(1);
    });

    it("tells a listener nothing about other collections or other profiles", async () => {
      store.defineCollection(DEMO, EXPENSES);
      store.defineCollection(DEMO, NOTES);
      store.defineCollection(FRESH_PROFILE, EXPENSES);
      const target = vi.fn();
      store.subscribe(DEMO, "expenses", target);

      await store.put(DEMO, "notes", { id: "n1", text: "other collection" });
      await store.put(FRESH_PROFILE, "expenses", { id: "e1", amount: 1 });
      await store.remove(FRESH_PROFILE, "expenses", "e1");
      expect(target).not.toHaveBeenCalled();

      await store.put(DEMO, "expenses", { id: "e1", amount: 1 });
      expect(target).toHaveBeenCalledTimes(1);
    });
  });

  // -------------------------------------------------------------------------
  // defineCollection
  // -------------------------------------------------------------------------

  describe("defineCollection", () => {
    it("is a no-op for an equal schema: the list is unchanged and the records stay", async () => {
      store.defineCollection(DEMO, EXPENSES);
      await store.put(DEMO, "expenses", { id: "e1", amount: 180, note: "Coffee" });
      const before = store.listCollections(DEMO);

      expect(() => store.defineCollection(DEMO, EXPENSES)).not.toThrow();
      // An equal schema in a new object counts as equal.
      expect(() => store.defineCollection(DEMO, { ...EXPENSES, fields: [...EXPENSES.fields] })).not.toThrow();

      expect(store.listCollections(DEMO)).toStrictEqual(before);
      expect(await store.read(DEMO, "expenses")).toStrictEqual([{ id: "e1", amount: 180, note: "Coffee" }]);
    });

    it.each(CONFLICTING_REDEFINES)(
      "throws collection_conflict for $label, keeping the original descriptor and its records",
      async ({ schema }) => {
        store.defineCollection(DEMO, EXPENSES);
        await store.put(DEMO, "expenses", { id: "e1", amount: 180, note: "Coffee" });

        expectThrowsStoreError(() => store.defineCollection(DEMO, schema), "collection_conflict");

        expect(store.listCollections(DEMO)).toStrictEqual([EXPECTED_NEWS, EXPENSES]);
        expect(await store.read(DEMO, "expenses")).toStrictEqual([{ id: "e1", amount: 180, note: "Coffee" }]);
      },
    );

    it("scopes a conflict to its profile: another profile may use the name with other fields", () => {
      store.defineCollection(DEMO, EXPENSES);
      const other: CollectionSchema = { name: "expenses", fields: ["total"], systemSource: false };

      expect(() => store.defineCollection(FRESH_PROFILE, other)).not.toThrow();

      expect(store.listCollections(DEMO)).toStrictEqual([EXPECTED_NEWS, EXPENSES]);
      expect(store.listCollections(FRESH_PROFILE)).toStrictEqual([EXPECTED_NEWS, other]);
    });

    it.each(NEWS_REDEFINES)(
      "throws system_source_read_only for $label, and news stays a fed, read-only system source",
      async ({ schema }) => {
        await feed.feed(DEMO, "news", structuredClone(STORIES));

        expectThrowsStoreError(() => store.defineCollection(DEMO, schema), "system_source_read_only");

        expect(store.listCollections(DEMO)).toStrictEqual([EXPECTED_NEWS]);
        expect(sortById(await store.read(DEMO, "news"))).toStrictEqual(sortById(STORIES));
        await expectStoreError(store.put(DEMO, "news", { id: "x" }), "system_source_read_only");
      },
    );

    it("throws system_source_read_only when an app declares a new system source, which then cannot be fed", async () => {
      const weather: CollectionSchema = { name: "weather", fields: ["temp"], systemSource: true };

      expectThrowsStoreError(() => store.defineCollection(DEMO, weather), "system_source_read_only");

      expect(store.listCollections(DEMO)).toStrictEqual([EXPECTED_NEWS]);
      await expectStoreError(feed.feed(DEMO, "weather", [{ id: "w1", temp: 20 }]), "unknown_collection");
    });

    it.each(MALFORMED_SCHEMAS)("throws invalid_input for $label, and defines nothing", ({ schema }) => {
      expectThrowsStoreError(() => store.defineCollection(DEMO, schema as CollectionSchema), "invalid_input");

      expect(store.listCollections(DEMO)).toStrictEqual([EXPECTED_NEWS]);
    });
  });

  // -------------------------------------------------------------------------
  // put, read and remove
  // -------------------------------------------------------------------------

  describe("put, read and remove", () => {
    it("reads back a record equal to the one written, nested JSON included", async () => {
      store.defineCollection(DEMO, EXPENSES);
      const record: StoreRecord = {
        id: "e1",
        amount: 180,
        note: "Coffee",
        tags: ["drink", "morning"],
        meta: { paid: true, ref: null },
      };

      await store.put(DEMO, "expenses", record);

      expect(await store.read(DEMO, "expenses")).toStrictEqual([record]);
    });

    it("reads every record of a collection, and none from a defined but empty one", async () => {
      store.defineCollection(DEMO, EXPENSES);
      expect(await store.read(DEMO, "expenses")).toStrictEqual([]);

      const records: StoreRecord[] = [
        { id: "e2", amount: 2 },
        { id: "e1", amount: 1 },
        { id: "e3", amount: 3 },
      ];
      for (const record of records) await store.put(DEMO, "expenses", record);

      expect(sortById(await store.read(DEMO, "expenses"))).toStrictEqual(sortById(records));
    });

    it("upserts by id: a second put of an id replaces the record instead of adding one", async () => {
      store.defineCollection(DEMO, EXPENSES);
      await store.put(DEMO, "expenses", { id: "e1", amount: 1, note: "first" });
      await store.put(DEMO, "expenses", { id: "e2", amount: 2 });

      await store.put(DEMO, "expenses", { id: "e1", amount: 10 });

      expect(sortById(await store.read(DEMO, "expenses"))).toStrictEqual([
        { id: "e1", amount: 10 },
        { id: "e2", amount: 2 },
      ]);
    });

    it("removes the record with that id and keeps the others", async () => {
      store.defineCollection(DEMO, EXPENSES);
      await store.put(DEMO, "expenses", { id: "e1", amount: 1 });
      await store.put(DEMO, "expenses", { id: "e2", amount: 2 });

      await store.remove(DEMO, "expenses", "e1");

      expect(await store.read(DEMO, "expenses")).toStrictEqual([{ id: "e2", amount: 2 }]);
    });

    it("resolves a remove of an id that is not there and changes nothing", async () => {
      store.defineCollection(DEMO, EXPENSES);
      await store.put(DEMO, "expenses", { id: "e1", amount: 1 });

      await expect(store.remove(DEMO, "expenses", "missing")).resolves.toBeUndefined();

      expect(await store.read(DEMO, "expenses")).toStrictEqual([{ id: "e1", amount: 1 }]);
    });

    it("removes only from its own profile", async () => {
      store.defineCollection(DEMO, EXPENSES);
      store.defineCollection(FRESH_PROFILE, EXPENSES);
      await store.put(DEMO, "expenses", { id: "e1", amount: 1 });
      await store.put(FRESH_PROFILE, "expenses", { id: "e1", amount: 2 });

      await store.remove(DEMO, "expenses", "e1");

      expect(await store.read(DEMO, "expenses")).toStrictEqual([]);
      expect(await store.read(FRESH_PROFILE, "expenses")).toStrictEqual([{ id: "e1", amount: 2 }]);
    });

    it("never shares record objects with the caller, on write or on read", async () => {
      store.defineCollection(DEMO, NOTES);
      const record = { id: "n1", text: "hello", tags: ["a"] };
      await store.put(DEMO, "notes", record);

      // Changing the original after the put does not change what is stored.
      record.text = "changed after the put";
      record.tags.push("changed after the put");
      const stored = only(await store.read(DEMO, "notes"));
      expect(stored).toStrictEqual({ id: "n1", text: "hello", tags: ["a"] });

      // Changing what a read returned does not change what is stored.
      stored.text = "changed after the read";
      (stored.tags as string[]).push("changed after the read");
      expect(await store.read(DEMO, "notes")).toStrictEqual([{ id: "n1", text: "hello", tags: ["a"] }]);
    });

    it("rejects a put to a collection that was never defined with unknown_collection, and creates nothing", async () => {
      await expectStoreError(store.put(DEMO, "expenses", { id: "e1", amount: 1 }), "unknown_collection");

      expect(await store.read(DEMO, "expenses")).toStrictEqual([]);
      expect(store.listCollections(DEMO)).toStrictEqual([EXPECTED_NEWS]);
    });

    it("rejects a remove on a collection that was never defined with unknown_collection", async () => {
      await expectStoreError(store.remove(DEMO, "expenses", "e1"), "unknown_collection");

      expect(store.listCollections(DEMO)).toStrictEqual([EXPECTED_NEWS]);
    });

    it("treats a collection as undefined in a profile that did not define it", async () => {
      store.defineCollection(DEMO, EXPENSES);

      await expectStoreError(store.put(FRESH_PROFILE, "expenses", { id: "e1", amount: 1 }), "unknown_collection");
      await expectStoreError(store.remove(FRESH_PROFILE, "expenses", "e1"), "unknown_collection");
    });

    it("reports unknown_collection before it looks at the record", async () => {
      await expectStoreError(store.put(DEMO, "expenses", { id: 1 } as unknown as StoreRecord), "unknown_collection");
    });

    it.each(MALFORMED_RECORDS)("rejects a put of a record with $label as invalid_input and stores nothing", async ({ record }) => {
      store.defineCollection(DEMO, EXPENSES);
      await store.put(DEMO, "expenses", { id: "kept", amount: 1 });
      const listener = vi.fn();
      store.subscribe(DEMO, "expenses", listener);

      await expectStoreError(store.put(DEMO, "expenses", record as StoreRecord), "invalid_input");

      expect(await store.read(DEMO, "expenses")).toStrictEqual([{ id: "kept", amount: 1 }]);
      expect(listener).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // Listeners that fail
  // -------------------------------------------------------------------------

  describe("a throwing listener", () => {
    it("does not stop the other listeners or fail a put or a remove", async () => {
      store.defineCollection(DEMO, EXPENSES);
      const before = vi.fn();
      const after = vi.fn();
      store.subscribe(DEMO, "expenses", before);
      store.subscribe(DEMO, "expenses", () => {
        throw new Error("listener failed");
      });
      store.subscribe(DEMO, "expenses", () => {
        // Not an Error object: the isolation must not depend on the thrown value.
        throw "listener failed with a string";
      });
      store.subscribe(DEMO, "expenses", after);

      await expect(store.put(DEMO, "expenses", { id: "e1", amount: 1 })).resolves.toBeUndefined();

      expect(before).toHaveBeenCalledTimes(1);
      expect(after).toHaveBeenCalledTimes(1);
      expect(await store.read(DEMO, "expenses")).toStrictEqual([{ id: "e1", amount: 1 }]);

      await expect(store.remove(DEMO, "expenses", "e1")).resolves.toBeUndefined();

      expect(before).toHaveBeenCalledTimes(2);
      expect(after).toHaveBeenCalledTimes(2);
      expect(await store.read(DEMO, "expenses")).toStrictEqual([]);
    });

    it("does not stop the other listeners or fail a feed", async () => {
      const before = vi.fn();
      const after = vi.fn();
      store.subscribe(DEMO, "news", before);
      store.subscribe(DEMO, "news", () => {
        throw new Error("listener failed");
      });
      store.subscribe(DEMO, "news", after);

      await expect(feed.feed(DEMO, "news", structuredClone(STORIES))).resolves.toBeUndefined();

      expect(before).toHaveBeenCalledTimes(1);
      expect(after).toHaveBeenCalledTimes(1);
      expect(sortById(await store.read(DEMO, "news"))).toStrictEqual(sortById(STORIES));
    });

    it("keeps working for later writes, once it has thrown", async () => {
      store.defineCollection(DEMO, EXPENSES);
      const after = vi.fn();
      store.subscribe(DEMO, "expenses", () => {
        throw new Error("listener failed");
      });
      store.subscribe(DEMO, "expenses", after);

      await store.put(DEMO, "expenses", { id: "e1", amount: 1 });
      await store.put(DEMO, "expenses", { id: "e2", amount: 2 });

      expect(after).toHaveBeenCalledTimes(2);
      expect(await store.read(DEMO, "expenses")).toHaveLength(2);
    });
  });

  describe("a listener that rejects asynchronously", () => {
    it("causes no unhandled rejection, stops no other listener and fails no write", async () => {
      // Vitest also fails the run on an unhandled rejection; this guard names the cause in the test.
      const unhandled: unknown[] = [];
      const onUnhandled = (reason: unknown): void => {
        unhandled.push(reason);
      };
      process.on("unhandledRejection", onUnhandled);

      try {
        store.defineCollection(DEMO, EXPENSES);
        const after = vi.fn();
        store.subscribe(DEMO, "expenses", async () => {
          throw new Error("async listener failed");
        });
        store.subscribe(DEMO, "expenses", () => Promise.reject(new Error("listener returned a rejected promise")));
        store.subscribe(DEMO, "expenses", after);

        await expect(store.put(DEMO, "expenses", { id: "e1", amount: 1 })).resolves.toBeUndefined();
        await expect(store.remove(DEMO, "expenses", "e1")).resolves.toBeUndefined();
        await nextMacrotask();

        expect(unhandled).toStrictEqual([]);
        expect(after).toHaveBeenCalledTimes(2);
        expect(await store.read(DEMO, "expenses")).toStrictEqual([]);
      } finally {
        process.off("unhandledRejection", onUnhandled);
      }
    });
  });
});
