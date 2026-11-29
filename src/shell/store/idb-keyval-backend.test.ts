import "fake-indexeddb/auto";
import { createStore, set as setRaw } from "idb-keyval";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createIndexedDbStore, NEWS_COLLECTION } from "../../core/store/bootstrap";
import { IndexedDbStoreAdapter } from "../../core/store/indexeddb-store";
import { ALL_SCHEMAS_PREFIX, collectionPrefix, recordKey, schemaKey } from "../../core/store/keys";
import { StoreError, type CollectionSchema, type StorageBackend, type StoreRecord } from "../../core/store/types";
import { createIdbKeyvalBackend } from "./idb-keyval-backend";

// Unit tests for the idb-keyval `StorageBackend`, over `fake-indexeddb`, and for
// the store surviving a reopen through it (Requirements 2.2, 11.2).
//
// Every test uses its own database name, so no test sees another test's data.
// `fake-indexeddb/auto` installs the `indexedDB` global for this file only:
// Vitest gives each test file its own module graph and worker context.

const STORE_NAME = "records";

let databaseCount = 0;

/** A database name nobody else has used in this file. Counter-based, so runs are repeatable. */
function freshDb(): string {
  databaseCount += 1;
  return `clayos-test-${databaseCount}`;
}

function newBackend(dbName: string, storeName: string = STORE_NAME): StorageBackend {
  return createIdbKeyvalBackend(dbName, storeName);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// StorageBackend behavior
// ---------------------------------------------------------------------------

describe("createIdbKeyvalBackend", () => {
  it("implements StorageBackend", () => {
    const backend: StorageBackend = newBackend(freshDb());
    expect(typeof backend.get).toBe("function");
    expect(typeof backend.set).toBe("function");
    expect(typeof backend.delete).toBe("function");
    expect(typeof backend.keys).toBe("function");
  });

  describe("get and set", () => {
    const VALUES: Array<[string, unknown]> = [
      ["a string", "Café ñandú"],
      ["an empty string", ""],
      ["a number", 42],
      ["zero", 0],
      ["false", false],
      ["null", null],
      ["a flat object", { id: "r1", amount: 180, note: "Coffee" }],
      ["a nested JSON object", { id: "r2", meta: { tags: ["a", "b"], deep: { n: [1, { ok: true }], none: null } } }],
      ["an array", [1, "two", { three: 3 }, [4]]],
      ["an empty array", []],
    ];

    it.each(VALUES)("round-trips %s", async (_label, value) => {
      const backend = newBackend(freshDb());
      await backend.set("k", value);
      expect(await backend.get("k")).toEqual(value);
    });

    it("resolves undefined for a missing key", async () => {
      const backend = newBackend(freshDb());
      expect(await backend.get("nope")).toBeUndefined();

      await backend.set("other", 1);
      expect(await backend.get("nope")).toBeUndefined();
    });

    it("overwrites the value of an existing key, without adding a key", async () => {
      const backend = newBackend(freshDb());
      await backend.set("k", { id: "r1", amount: 1 });
      await backend.set("k", { id: "r1", amount: 2 });

      expect(await backend.get("k")).toEqual({ id: "r1", amount: 2 });
      expect(await backend.keys("")).toEqual(["k"]);
    });

    it("keeps every value when many sets run at the same time", async () => {
      const backend = newBackend(freshDb());
      const ids = Array.from({ length: 25 }, (_, index) => `k${String(index).padStart(2, "0")}`);

      await Promise.all(ids.map((id) => backend.set(id, { id })));

      expect(await backend.keys("")).toEqual(ids);
      expect(await backend.get("k07")).toEqual({ id: "k07" });
    });

    it("stores a copy: changing the original after set does not change the stored value", async () => {
      const backend = newBackend(freshDb());
      const value = { id: "r1", tags: ["a"] };
      await backend.set("k", value);

      value.tags.push("b");

      expect(await backend.get("k")).toEqual({ id: "r1", tags: ["a"] });
    });

    it("returns a copy: changing a result of get does not change the stored value", async () => {
      const backend = newBackend(freshDb());
      await backend.set("k", { id: "r1", tags: ["a"] });

      const first = (await backend.get("k")) as { tags: string[] };
      first.tags.push("b");
      const second = await backend.get("k");

      expect(second).toEqual({ id: "r1", tags: ["a"] });
      expect(second).not.toBe(first);
    });

    it("rejects a value that cannot be cloned and keeps the previous value", async () => {
      const backend = newBackend(freshDb());
      await backend.set("k", "old");

      await expect(backend.set("k", () => 1)).rejects.toThrow();

      expect(await backend.get("k")).toBe("old");
      // The backend is still usable after the failure.
      await backend.set("k", "new");
      expect(await backend.get("k")).toBe("new");
    });

    it("stores nothing when a value for a new key cannot be cloned", async () => {
      const backend = newBackend(freshDb());

      await expect(backend.set("k", { id: "r1", run: () => 1 })).rejects.toThrow();

      expect(await backend.get("k")).toBeUndefined();
      expect(await backend.keys("")).toEqual([]);
    });
  });

  describe("delete", () => {
    it("removes the key and its value", async () => {
      const backend = newBackend(freshDb());
      await backend.set("k", 1);
      await backend.set("other", 2);

      await backend.delete("k");

      expect(await backend.get("k")).toBeUndefined();
      expect(await backend.keys("")).toEqual(["other"]);
      expect(await backend.get("other")).toBe(2);
    });

    it("is a no-op for a key that is missing or already deleted", async () => {
      const backend = newBackend(freshDb());
      await backend.set("k", 1);

      await backend.delete("k");
      await expect(backend.delete("k")).resolves.toBeUndefined();
      await expect(backend.delete("never-set")).resolves.toBeUndefined();

      expect(await backend.keys("")).toEqual([]);
    });

    it("lets a deleted key be set again", async () => {
      const backend = newBackend(freshDb());
      await backend.set("k", "first");
      await backend.delete("k");
      await backend.set("k", "second");

      expect(await backend.get("k")).toBe("second");
    });
  });

  describe("keys(prefix)", () => {
    it("returns only the keys with that prefix", async () => {
      const backend = newBackend(freshDb());
      for (const key of ["b:2", "a:3", "a:1", "ab:1", "a:2"]) await backend.set(key, true);

      expect(await backend.keys("a:")).toEqual(["a:1", "a:2", "a:3"]);
      expect(await backend.keys("b")).toEqual(["b:2"]);
      expect(await backend.keys("ab:1")).toEqual(["ab:1"]);
    });

    it("returns the keys in ascending code-unit order, whatever the order they were written in", async () => {
      const backend = newBackend(freshDb());
      for (const key of ["b", "é", "a:2", "B", "a", "a:10", "Z", "a:1"]) await backend.set(key, 0);

      expect(await backend.keys("")).toEqual(["B", "Z", "a", "a:1", "a:10", "a:2", "b", "é"]);
    });

    it("returns every key for the empty prefix", async () => {
      const backend = newBackend(freshDb());
      expect(await backend.keys("")).toEqual([]);

      for (const key of ["b", "a", "c"]) await backend.set(key, 0);

      expect(await backend.keys("")).toEqual(["a", "b", "c"]);
    });

    it("returns an empty list when no key has the prefix", async () => {
      const backend = newBackend(freshDb());
      await backend.set("a:1", 1);

      expect(await backend.keys("zzz")).toEqual([]);
      expect(await backend.keys("a:1:longer-than-the-key")).toEqual([]);
    });

    it("reflects overwrites and deletes without duplicates", async () => {
      const backend = newBackend(freshDb());
      await backend.set("a:1", 1);
      await backend.set("a:1", 2);
      await backend.set("a:2", 3);
      await backend.delete("a:2");

      expect(await backend.keys("a:")).toEqual(["a:1"]);
    });

    it("returns only string keys, even when the object store holds other kinds of key", async () => {
      const dbName = freshDb();
      const backend = newBackend(dbName);
      await backend.set("a:1", "string key");
      await backend.set("b:1", "string key");

      // Written around the backend, with idb-keyval on the same database and object store.
      const raw = createStore(dbName, STORE_NAME);
      await setRaw(1, "number key", raw);
      await setRaw(new Date(0), "date key", raw);
      await setRaw(["a:", 1], "array key", raw);
      await setRaw(new Uint8Array([1, 2]).buffer, "binary key", raw);

      expect(await backend.keys("")).toEqual(["a:1", "b:1"]);
      expect(await backend.keys("a")).toEqual(["a:1"]);
    });

    describe("the prefix is literal", () => {
      // None of these characters is special in a prefix: no regular expression, no glob, no SQL LIKE.
      const SPECIAL = [":", "%", "#", "!", ".", "*", "?", "$", "^", "(", "[", "{", "+", "|", "\\", " ", "-", "_"];

      it.each(SPECIAL)("matches %j only as itself", async (character) => {
        const backend = newBackend(freshDb());
        for (const special of SPECIAL) await backend.set(`a${special}1`, special);
        await backend.set("ab1", "plain");
        await backend.set("a1", "plain");

        expect(await backend.keys(`a${character}`)).toEqual([`a${character}1`]);
      });

      it("matches a prefix that looks like a pattern only as text", async () => {
        const backend = newBackend(freshDb());
        for (const key of ["a:1", "ab", "abc", ".*", "%", "[a-z]"]) await backend.set(key, 0);

        expect(await backend.keys("a.*")).toEqual([]);
        expect(await backend.keys(".*")).toEqual([".*"]);
        expect(await backend.keys("%")).toEqual(["%"]);
        expect(await backend.keys("[a-z]")).toEqual(["[a-z]"]);
        expect(await backend.keys("a?")).toEqual([]);
      });
    });

    describe("with the store keys", () => {
      it("does not mix the schema namespace with record keys", async () => {
        const backend = newBackend(freshDb());
        await backend.set(schemaKey("p", "c"), { name: "c" });
        await backend.set(schemaKey("q", "c"), { name: "c" });
        await backend.set(recordKey("p", "c", "1"), { id: "1" });
        await backend.set(recordKey("p", "c", "2"), { id: "2" });
        await backend.set(recordKey("schema", "c", "1"), { id: "1" });
        await backend.set(recordKey("#schema", "c", "1"), { id: "1" });

        expect(await backend.keys(ALL_SCHEMAS_PREFIX)).toEqual([schemaKey("p", "c"), schemaKey("q", "c")]);
        expect(await backend.keys(collectionPrefix("p", "c"))).toEqual([recordKey("p", "c", "1"), recordKey("p", "c", "2")]);
        expect(await backend.keys(collectionPrefix("schema", "c"))).toEqual([recordKey("schema", "c", "1")]);
        expect(await backend.keys("")).toHaveLength(6);
      });

      it("does not mix the keys of one profile, or of one collection, with another's", async () => {
        const backend = newBackend(freshDb());
        await backend.set(recordKey("a", "x", "1"), 1);
        await backend.set(recordKey("a", "xy", "1"), 2);
        await backend.set(recordKey("a:b", "x", "1"), 3);
        await backend.set(recordKey("ab", "x", "1"), 4);

        expect(await backend.keys(collectionPrefix("a", "x"))).toEqual([recordKey("a", "x", "1")]);
        expect(await backend.keys(collectionPrefix("a:b", "x"))).toEqual([recordKey("a:b", "x", "1")]);
        expect(await backend.keys(collectionPrefix("ab", "x"))).toEqual([recordKey("ab", "x", "1")]);
      });
    });
  });

  describe("databases", () => {
    it("lets two backends on the same database and object store see the same data", async () => {
      const dbName = freshDb();
      const writer = newBackend(dbName);
      const reader = newBackend(dbName);

      await writer.set("k", { id: "r1" });
      expect(await reader.get("k")).toEqual({ id: "r1" });
      expect(await reader.keys("")).toEqual(["k"]);

      await reader.delete("k");
      expect(await writer.get("k")).toBeUndefined();
    });

    it("keeps backends on different database names apart", async () => {
      const first = newBackend(freshDb());
      const second = newBackend(freshDb());

      await first.set("k", "first");
      await second.set("other", "second");

      expect(await first.get("other")).toBeUndefined();
      expect(await second.get("k")).toBeUndefined();
      expect(await first.keys("")).toEqual(["k"]);
      expect(await second.keys("")).toEqual(["other"]);
    });

    it("keeps its data when a new backend is created on the same database later", async () => {
      const dbName = freshDb();
      await newBackend(dbName).set("k", { id: "r1", tags: ["a"] });

      const reopened = newBackend(dbName);

      expect(await reopened.get("k")).toEqual({ id: "r1", tags: ["a"] });
    });

    it("rejects every operation when an existing database was created with another object store name", async () => {
      const dbName = freshDb();
      await newBackend(dbName, "one").set("k", 1);

      const other = newBackend(dbName, "two");

      await expect(other.get("k")).rejects.toThrow();
      await expect(other.set("k", 2)).rejects.toThrow();
      await expect(other.delete("k")).rejects.toThrow();
      await expect(other.keys("")).rejects.toThrow();
      expect(await newBackend(dbName, "one").get("k")).toBe(1);
    });
  });

  describe("opening the database", () => {
    it("does not open the database until the first operation, and then opens it once", async () => {
      const dbName = freshDb();
      const open = vi.spyOn(indexedDB, "open");

      const backend = newBackend(dbName);
      expect(open).not.toHaveBeenCalled();

      await backend.get("k");
      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith(dbName);

      await backend.set("k", 1);
      await backend.keys("");
      await backend.delete("k");
      expect(open).toHaveBeenCalledTimes(1);
    });

    it("opens nothing for a backend that is never used", async () => {
      const open = vi.spyOn(indexedDB, "open");

      newBackend(freshDb());
      newBackend(freshDb());
      await Promise.resolve();

      expect(open).not.toHaveBeenCalled();
    });
  });

  describe("when indexedDB is absent", () => {
    const OPERATIONS: Array<[string, (backend: StorageBackend) => Promise<unknown>]> = [
      ["get", (backend) => backend.get("k")],
      ["set", (backend) => backend.set("k", 1)],
      ["delete", (backend) => backend.delete("k")],
      ["keys", (backend) => backend.keys("")],
    ];

    it("can be imported and created without touching it", async () => {
      vi.stubGlobal("indexedDB", undefined);
      vi.resetModules();

      const fresh = await import("./idb-keyval-backend");

      expect(() => fresh.createIdbKeyvalBackend(freshDb(), STORE_NAME)).not.toThrow();
    });

    it.each(OPERATIONS)("%s rejects instead of throwing synchronously", async (_name, run) => {
      const backend = newBackend(freshDb());
      vi.stubGlobal("indexedDB", undefined);

      let pending!: Promise<unknown>;
      expect(() => {
        pending = run(backend);
      }).not.toThrow();

      await expect(pending).rejects.toThrow();
    });
  });
});

// ---------------------------------------------------------------------------
// The store over the backend: what survives reopening it
// ---------------------------------------------------------------------------

describe("IndexedDbStoreAdapter over the idb-keyval backend", () => {
  const EXPENSES: CollectionSchema = { name: "expenses", fields: ["amount", "note", "tags"], systemSource: false };
  const NOTES: CollectionSchema = { name: "notes", fields: ["text"], systemSource: false };

  /** A fresh copy each time: the declaration `bootstrap.ts` hands to every store. */
  function openAdapter(dbName: string, storeName: string = STORE_NAME): Promise<IndexedDbStoreAdapter> {
    return IndexedDbStoreAdapter.open(newBackend(dbName, storeName), {
      systemSources: [structuredClone(NEWS_COLLECTION)],
    });
  }

  /** Records come back in key order, so tests compare them in id order. */
  function byId(records: StoreRecord[]): StoreRecord[] {
    return [...records].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  const RECORDS: StoreRecord[] = [
    { id: "r1", amount: 180, note: "Coffee", tags: ["food"] },
    { id: "r2", amount: 2400, note: "Train", meta: { zone: { from: 1, to: 3 }, receipt: null } },
    { id: "id:with#odd%chars", amount: 5, note: "Odd id" },
  ];

  it("restores a defined collection, its records and their latest edits after reopening", async () => {
    const dbName = freshDb();
    const first = await openAdapter(dbName);
    first.defineCollection("p", EXPENSES);
    for (const record of RECORDS) await first.put("p", "expenses", record);
    await first.put("p", "expenses", { id: "r1", amount: 200, note: "Coffee x2" });

    const second = await openAdapter(dbName);

    expect(second.listCollections("p")).toEqual([NEWS_COLLECTION, EXPENSES]);
    expect(byId(await second.read("p", "expenses"))).toEqual(
      byId([{ id: "r1", amount: 200, note: "Coffee x2" }, RECORDS[1] as StoreRecord, RECORDS[2] as StoreRecord]),
    );
  });

  it("restores a collection that has no records yet", async () => {
    const dbName = freshDb();
    const first = await openAdapter(dbName);
    first.defineCollection("p", NOTES);
    await first.read("p", "notes"); // waits for the queued schema write

    const second = await openAdapter(dbName);

    expect(second.listCollections("p")).toEqual([NEWS_COLLECTION, NOTES]);
    expect(await second.read("p", "notes")).toEqual([]);
  });

  it("restores the schemas of every profile and collection, each one in its own profile", async () => {
    const dbName = freshDb();
    const first = await openAdapter(dbName);
    first.defineCollection("p", EXPENSES);
    first.defineCollection("p", NOTES);
    first.defineCollection("q", { name: "notes", fields: ["body"], systemSource: false });
    await first.read("p", "notes");
    await first.read("q", "notes");

    const second = await openAdapter(dbName);

    expect(second.listCollections("p")).toEqual([NEWS_COLLECTION, EXPENSES, NOTES]);
    expect(second.listCollections("q")).toEqual([NEWS_COLLECTION, { name: "notes", fields: ["body"], systemSource: false }]);
    expect(second.listCollections("empty-profile")).toEqual([NEWS_COLLECTION]);
  });

  it("keeps the records of different profiles apart after reopening", async () => {
    const dbName = freshDb();
    const first = await openAdapter(dbName);
    first.defineCollection("p", NOTES);
    first.defineCollection("q", NOTES);
    await first.put("p", "notes", { id: "n1", text: "from p" });
    await first.put("q", "notes", { id: "n1", text: "from q" });
    await first.put("q", "notes", { id: "n2", text: "only q" });

    const second = await openAdapter(dbName);

    expect(await second.read("p", "notes")).toEqual([{ id: "n1", text: "from p" }]);
    expect(byId(await second.read("q", "notes"))).toEqual([
      { id: "n1", text: "from q" },
      { id: "n2", text: "only q" },
    ]);
  });

  it("keeps a removed record removed after reopening", async () => {
    const dbName = freshDb();
    const first = await openAdapter(dbName);
    first.defineCollection("p", NOTES);
    await first.put("p", "notes", { id: "n1", text: "stays" });
    await first.put("p", "notes", { id: "n2", text: "goes" });
    await first.remove("p", "notes", "n2");

    const second = await openAdapter(dbName);

    expect(await second.read("p", "notes")).toEqual([{ id: "n1", text: "stays" }]);
  });

  it("keeps the records of a system source after reopening, and does not persist its schema", async () => {
    const dbName = freshDb();
    const stories: StoreRecord[] = [
      { id: "n1", title: "Show HN: A tiny database", summary: "", source: "news.ycombinator.com", url: "https://example.com/a" },
      { id: "n2", title: "A note on clocks", summary: "", source: "news.ycombinator.com", url: "https://example.com/b" },
    ];
    const first = await openAdapter(dbName);
    await first.feed("p", "news", stories);

    const second = await openAdapter(dbName);

    expect(byId(await second.read("p", "news"))).toEqual(stories);
    expect(second.listCollections("p")).toEqual([NEWS_COLLECTION]);
    expect(await newBackend(dbName).keys(ALL_SCHEMAS_PREFIX)).toEqual([]);
  });

  it("keeps a later feed instead of the earlier one after reopening", async () => {
    const dbName = freshDb();
    const first = await openAdapter(dbName);
    await first.feed("p", "news", [
      { id: "n1", title: "Old one" },
      { id: "n2", title: "Old two" },
    ]);
    await first.feed("p", "news", [
      { id: "n2", title: "New two" },
      { id: "n3", title: "New three" },
    ]);

    const second = await openAdapter(dbName);

    expect(byId(await second.read("p", "news"))).toEqual([
      { id: "n2", title: "New two" },
      { id: "n3", title: "New three" },
    ]);
  });

  it("keeps working after reopening, and the next reopening sees both sessions", async () => {
    const dbName = freshDb();
    const first = await openAdapter(dbName);
    first.defineCollection("p", EXPENSES);
    await first.put("p", "expenses", { id: "r1", amount: 1 });

    const second = await openAdapter(dbName);
    second.defineCollection("p", NOTES);
    await second.put("p", "expenses", { id: "r2", amount: 2 });
    await second.put("p", "notes", { id: "n1", text: "second session" });

    const third = await openAdapter(dbName);

    expect(third.listCollections("p")).toEqual([NEWS_COLLECTION, EXPENSES, NOTES]);
    expect(byId(await third.read("p", "expenses"))).toEqual([
      { id: "r1", amount: 1 },
      { id: "r2", amount: 2 },
    ]);
    expect(await third.read("p", "notes")).toEqual([{ id: "n1", text: "second session" }]);
  });

  it("does not show one database's collections or records to another database", async () => {
    const first = await openAdapter(freshDb());
    first.defineCollection("p", NOTES);
    await first.put("p", "notes", { id: "n1", text: "mine" });

    const other = await openAdapter(freshDb());

    expect(other.listCollections("p")).toEqual([NEWS_COLLECTION]);
    expect(await other.read("p", "notes")).toEqual([]);
  });

  it("restores through createIndexedDbStore, the way the shell opens the store", async () => {
    const dbName = freshDb();
    const first = await createIndexedDbStore(newBackend(dbName));
    first.store.defineCollection("p", EXPENSES);
    await first.store.put("p", "expenses", { id: "r1", amount: 180, note: "Coffee" });
    await first.feed.feed("p", "news", [{ id: "n1", title: "A story", url: "https://example.com/a" }]);

    const second = await createIndexedDbStore(newBackend(dbName));

    expect(second.store.listCollections("p")).toEqual([NEWS_COLLECTION, EXPENSES]);
    expect(await second.store.read("p", "expenses")).toEqual([{ id: "r1", amount: 180, note: "Coffee" }]);
    expect(await second.store.read("p", "news")).toEqual([{ id: "n1", title: "A story", url: "https://example.com/a" }]);
  });

  it("fails to open with storage_failed when the database was created with another object store name", async () => {
    const dbName = freshDb();
    await newBackend(dbName, "one").set("k", 1);

    const failure = await openAdapter(dbName, "two").then(
      () => undefined,
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(StoreError);
    expect((failure as StoreError).code).toBe("storage_failed");
  });
});
