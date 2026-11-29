import { describe, expect, it } from "vitest";
import { IndexedDbStoreAdapter } from "./indexeddb-store";
import { collectionPrefix, recordKey, schemaKey } from "./keys";
import { MemoryBackend } from "./memory-backend";
import {
  StoreError,
  type CollectionSchema,
  type StorageBackend,
  type StoreErrorCode,
  type StoreRecord,
} from "./types";

// Focused unit tests for IndexedDbStoreAdapter over MemoryBackend (Requirements
// 2.2, 11.1, 11.2, 11.3, 11.5, 11.12, 11.20, 11.25). The full cross-implementation
// contract and property tests live in the shared harness (tasks 7.7 to 7.16).

const NEWS: CollectionSchema = { name: "news", fields: ["title", "url"], systemSource: true };
const EXPENSES: CollectionSchema = { name: "expenses", fields: ["amount", "note"], systemSource: false };
const NOTES: CollectionSchema = { name: "notes", fields: ["text"], systemSource: false };

type Method = "get" | "set" | "delete" | "keys";

/**
 * A `MemoryBackend` wrapper that can log successful calls, fail chosen calls,
 * and slow chosen calls down. Not a mock of the store: the adapter still does
 * real work against real (in-memory) storage.
 */
class TestBackend implements StorageBackend {
  readonly inner = new MemoryBackend();
  /** Names of the calls that completed, in completion order. Tests may add their own marks. */
  readonly log: string[] = [];
  /** The keys written by `set`, in completion order. */
  readonly written: string[] = [];
  failWhen: (method: Method, key: string) => boolean = () => false;
  delayMs: (method: Method, key: string) => number = () => 0;
  readonly failure = new Error("disk failure");

  async #call<T>(method: Method, key: string, run: () => Promise<T>): Promise<T> {
    const ms = this.delayMs(method, key);
    if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
    if (this.failWhen(method, key)) throw this.failure;
    const result = await run();
    this.log.push(method);
    if (method === "set") this.written.push(key);
    return result;
  }

  get(key: string): Promise<unknown> {
    return this.#call("get", key, () => this.inner.get(key));
  }
  set(key: string, value: unknown): Promise<void> {
    return this.#call("set", key, () => this.inner.set(key, value));
  }
  delete(key: string): Promise<void> {
    return this.#call("delete", key, () => this.inner.delete(key));
  }
  keys(prefix: string): Promise<string[]> {
    return this.#call("keys", prefix, () => this.inner.keys(prefix));
  }
}

function open(backend: StorageBackend = new MemoryBackend()): Promise<IndexedDbStoreAdapter> {
  return IndexedDbStoreAdapter.open(backend, { systemSources: [NEWS] });
}

/** Awaits a promise that must reject and returns the `StoreError` it rejected with. */
async function rejection(promise: Promise<unknown>): Promise<StoreError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(StoreError);
    return error as StoreError;
  }
  throw new Error("expected the promise to reject with a StoreError");
}

async function rejectionCode(promise: Promise<unknown>): Promise<StoreErrorCode> {
  return (await rejection(promise)).code;
}

function throwCode(fn: () => unknown): StoreErrorCode {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(StoreError);
    return (error as StoreError).code;
  }
  throw new Error("expected the call to throw a StoreError");
}

const byId = (a: StoreRecord, b: StoreRecord): number => a.id.localeCompare(b.id);
const sorted = (records: StoreRecord[]): StoreRecord[] => [...records].sort(byId);

describe("IndexedDbStoreAdapter: records", () => {
  it("round-trips a record and upserts by id", async () => {
    const store = await open();
    store.defineCollection("p", EXPENSES);

    await store.put("p", "expenses", { id: "e1", amount: 180, note: "coffee", tags: ["a"] });
    expect(await store.read("p", "expenses")).toEqual([{ id: "e1", amount: 180, note: "coffee", tags: ["a"] }]);

    await store.put("p", "expenses", { id: "e1", amount: 200, note: "coffee" });
    expect(await store.read("p", "expenses")).toEqual([{ id: "e1", amount: 200, note: "coffee" }]);
  });

  it("reads an unknown collection as an empty list", async () => {
    const store = await open();
    expect(await store.read("p", "ghost")).toEqual([]);
  });

  it("copies records on write and on read", async () => {
    const store = await open();
    store.defineCollection("p", EXPENSES);
    const record = { id: "e1", tags: ["a"] };
    const pending = store.put("p", "expenses", record);
    record.tags.push("changed after put"); // the caller mutates its own object right away
    await pending;

    const first = await store.read("p", "expenses");
    (first[0]?.tags as string[]).push("changed after read");

    expect(await store.read("p", "expenses")).toEqual([{ id: "e1", tags: ["a"] }]);
  });

  it("removes a record by id, and removing a missing id is a no-op", async () => {
    const store = await open();
    store.defineCollection("p", EXPENSES);
    await store.put("p", "expenses", { id: "e1" });
    await store.put("p", "expenses", { id: "e2" });

    await store.remove("p", "expenses", "e1");
    await store.remove("p", "expenses", "e1");
    await store.remove("p", "expenses", "never-written");

    expect(await store.read("p", "expenses")).toEqual([{ id: "e2" }]);
  });

  it("keeps profiles and collections apart, including ids that contain ':'", async () => {
    const store = await open();
    for (const profile of ["a", "a:b", "ab"]) {
      store.defineCollection(profile, EXPENSES);
      store.defineCollection(profile, NOTES);
    }
    await store.put("a", "expenses", { id: "x:y", from: "a" });
    await store.put("a:b", "expenses", { id: "x:y", from: "a:b" });
    await store.put("ab", "expenses", { id: "x", from: "ab" });
    await store.put("a", "notes", { id: "x:y", from: "a/notes" });

    expect(await store.read("a", "expenses")).toEqual([{ id: "x:y", from: "a" }]);
    expect(await store.read("a:b", "expenses")).toEqual([{ id: "x:y", from: "a:b" }]);
    expect(await store.read("ab", "expenses")).toEqual([{ id: "x", from: "ab" }]);
    expect(await store.read("a", "notes")).toEqual([{ id: "x:y", from: "a/notes" }]);
  });
});

describe("IndexedDbStoreAdapter: collections and the guard rules", () => {
  it("lists system sources first, then app collections, as copies", async () => {
    const store = await open();
    store.defineCollection("p", NOTES);
    store.defineCollection("p", EXPENSES);

    const listed = store.listCollections("p");
    expect(listed).toEqual([NEWS, NOTES, EXPENSES]);
    expect(store.listCollections("fresh-profile")).toEqual([NEWS]);

    listed[0]?.fields.push("mutated");
    listed.pop();
    expect(store.listCollections("p")).toEqual([NEWS, NOTES, EXPENSES]);
  });

  it("treats an equal define as a no-op and a different one as collection_conflict", async () => {
    const store = await open();
    store.defineCollection("p", EXPENSES);
    store.defineCollection("p", { ...EXPENSES, fields: [...EXPENSES.fields] });

    expect(store.listCollections("p")).toEqual([NEWS, EXPENSES]);
    expect(throwCode(() => store.defineCollection("p", { ...EXPENSES, fields: ["amount"] }))).toBe("collection_conflict");
    expect(store.listCollections("p")).toEqual([NEWS, EXPENSES]);
  });

  it("rejects a define over a system source, or claiming to be one, with system_source_read_only", async () => {
    const store = await open();
    expect(throwCode(() => store.defineCollection("p", { ...NEWS, systemSource: false }))).toBe("system_source_read_only");
    expect(throwCode(() => store.defineCollection("p", NEWS))).toBe("system_source_read_only");
    expect(throwCode(() => store.defineCollection("p", { name: "mine", fields: [], systemSource: true }))).toBe(
      "system_source_read_only",
    );
    expect(store.listCollections("p")).toEqual([NEWS]);
  });

  it("rejects a malformed schema with invalid_input", async () => {
    const store = await open();
    expect(throwCode(() => store.defineCollection("p", { name: "", fields: [], systemSource: false }))).toBe("invalid_input");
  });

  it("reports the same codes as the in-memory store for put and remove", async () => {
    const store = await open();
    store.defineCollection("p", EXPENSES);

    expect(await rejectionCode(store.put("p", "news", { id: "n1" }))).toBe("system_source_read_only");
    expect(await rejectionCode(store.put("p", "news", { nonsense: true } as unknown as StoreRecord))).toBe(
      "system_source_read_only",
    );
    expect(await rejectionCode(store.remove("p", "news", "n1"))).toBe("system_source_read_only");
    expect(await rejectionCode(store.put("p", "ghost", { id: "1" }))).toBe("unknown_collection");
    expect(await rejectionCode(store.remove("p", "ghost", "1"))).toBe("unknown_collection");
    expect(await rejectionCode(store.put("p", "expenses", { id: 1 } as unknown as StoreRecord))).toBe("invalid_input");
    expect(await rejectionCode(store.put("p", "expenses", { id: "e", when: undefined } as unknown as StoreRecord))).toBe(
      "invalid_input",
    );
    expect(await store.read("p", "expenses")).toEqual([]);
  });

  it("checks the guards at call time, not when the queued work starts", async () => {
    const store = await open();
    const early = store.put("p", "expenses", { id: "e1" }); // collection not defined yet
    store.defineCollection("p", EXPENSES);

    expect(await rejectionCode(early)).toBe("unknown_collection");
    expect(await store.read("p", "expenses")).toEqual([]);
  });

  it("validates the declared system sources when it opens", async () => {
    const notASystemSource = { name: "news", fields: [], systemSource: false };
    expect(await rejectionCode(IndexedDbStoreAdapter.open(new MemoryBackend(), { systemSources: [notASystemSource] }))).toBe(
      "invalid_input",
    );
    expect(await rejectionCode(IndexedDbStoreAdapter.open(new MemoryBackend(), { systemSources: [NEWS, NEWS] }))).toBe(
      "invalid_input",
    );
  });
});

describe("IndexedDbStoreAdapter: feed", () => {
  it("replaces the collection's records, de-duplicating by id with the last one winning", async () => {
    const store = await open();
    await store.feed("p", "news", [{ id: "1", title: "old" }, { id: "2", title: "old" }]);
    await store.feed("p", "news", [{ id: "2", title: "first" }, { id: "3", title: "x" }, { id: "2", title: "last" }]);

    expect(sorted(await store.read("p", "news"))).toEqual([
      { id: "2", title: "last" },
      { id: "3", title: "x" },
    ]);
    await store.feed("p", "news", []);
    expect(await store.read("p", "news")).toEqual([]);
  });

  it("fills one profile only, and apps still cannot write to the source afterwards", async () => {
    const store = await open();
    await store.feed("p", "news", [{ id: "1", title: "t" }]);

    expect(await store.read("other", "news")).toEqual([]);
    expect(await rejectionCode(store.put("p", "news", { id: "2" }))).toBe("system_source_read_only");
    expect(await store.read("p", "news")).toEqual([{ id: "1", title: "t" }]);
  });

  it("rejects a collection that is not a declared system source with unknown_collection", async () => {
    const store = await open();
    store.defineCollection("p", EXPENSES);

    expect(await rejectionCode(store.feed("p", "expenses", []))).toBe("unknown_collection");
    expect(await rejectionCode(store.feed("p", "ghost", []))).toBe("unknown_collection");
  });

  it("rejects a malformed record with invalid_input and changes nothing", async () => {
    const store = await open();
    await store.feed("p", "news", [{ id: "1", title: "kept" }]);

    const bad = [{ id: "2" }, { id: 3 }] as unknown as StoreRecord[];
    expect(await rejectionCode(store.feed("p", "news", bad))).toBe("invalid_input");
    expect(await store.read("p", "news")).toEqual([{ id: "1", title: "kept" }]);
  });
});

describe("IndexedDbStoreAdapter: notifications", () => {
  it("notifies after put, remove and feed on that pair only", async () => {
    const store = await open();
    store.defineCollection("p", EXPENSES);
    store.defineCollection("p", NOTES);
    store.defineCollection("q", EXPENSES);
    const seen: string[] = [];
    store.subscribe("p", "expenses", (collection) => seen.push(`p/${collection}`));

    await store.put("p", "notes", { id: "1" });
    await store.put("q", "expenses", { id: "1" });
    expect(seen).toEqual([]);

    await store.put("p", "expenses", { id: "1" });
    await store.remove("p", "expenses", "1");
    expect(seen).toEqual(["p/expenses", "p/expenses"]);

    store.subscribe("p", "news", (collection) => seen.push(`p/${collection}`));
    await store.feed("p", "news", [{ id: "1" }]);
    expect(seen).toEqual(["p/expenses", "p/expenses", "p/news"]);
  });

  it("does not notify for a remove of a missing id or a rejected write", async () => {
    const store = await open();
    store.defineCollection("p", EXPENSES);
    let calls = 0;
    store.subscribe("p", "expenses", () => calls++);

    await store.remove("p", "expenses", "missing");
    await rejectionCode(store.put("p", "expenses", { id: 1 } as unknown as StoreRecord));

    expect(calls).toBe(0);
  });

  it("stops notifying after unsubscribe", async () => {
    const store = await open();
    store.defineCollection("p", EXPENSES);
    let calls = 0;
    const unsubscribe = store.subscribe("p", "expenses", () => calls++);

    await store.put("p", "expenses", { id: "1" });
    unsubscribe();
    await store.put("p", "expenses", { id: "2" });

    expect(calls).toBe(1);
  });

  it("runs listeners after the write is committed and before the promise resolves", async () => {
    const backend = new TestBackend();
    const store = await open(backend);
    store.defineCollection("p", EXPENSES);
    await store.read("p", "expenses"); // let the schema write finish
    backend.log.length = 0;
    store.subscribe("p", "expenses", () => backend.log.push("notified"));

    await store.put("p", "expenses", { id: "1" });
    backend.log.push("resolved");

    expect(backend.log).toEqual(["set", "notified", "resolved"]);
  });

  it("keeps a throwing listener from failing the write or silencing the others", async () => {
    const store = await open();
    store.defineCollection("p", EXPENSES);
    let reached = false;
    store.subscribe("p", "expenses", () => {
      throw new Error("listener bug");
    });
    store.subscribe("p", "expenses", () => {
      reached = true;
    });

    await store.put("p", "expenses", { id: "1" });

    expect(reached).toBe(true);
    expect(await store.read("p", "expenses")).toEqual([{ id: "1" }]);
  });
});

describe("IndexedDbStoreAdapter: persistence and hydration", () => {
  it("persists the schema under the reserved key, and records under record keys", async () => {
    const backend = new MemoryBackend();
    const store = await open(backend);
    store.defineCollection("p", EXPENSES);
    await store.put("p", "expenses", { id: "e1", amount: 1 });

    expect(await backend.get(schemaKey("p", "expenses"))).toEqual(EXPENSES);
    expect(await backend.get(recordKey("p", "expenses", "e1"))).toEqual({ id: "e1", amount: 1 });
  });

  it("never persists the declared system sources", async () => {
    const backend = new MemoryBackend();
    const store = await open(backend);
    await store.feed("p", "news", [{ id: "1" }]);

    expect(await backend.get(schemaKey("p", "news"))).toBeUndefined();
    expect(await backend.keys("#schema:")).toEqual([]);
  });

  it("hydrates collections and records when reopened on the same backend", async () => {
    const backend = new MemoryBackend();
    const first = await open(backend);
    first.defineCollection("p", EXPENSES);
    first.defineCollection("p", NOTES);
    first.defineCollection("a:b", EXPENSES);
    await first.put("p", "expenses", { id: "e1", amount: 5 });
    await first.put("a:b", "expenses", { id: "e2", amount: 7 });
    await first.feed("p", "news", [{ id: "n1", title: "t" }]);
    await first.read("p", "expenses"); // everything queued is done

    const second = await open(backend);

    expect(second.listCollections("p")[0]).toEqual(NEWS);
    expect([...second.listCollections("p")].slice(1).sort((a, b) => a.name.localeCompare(b.name))).toEqual([EXPENSES, NOTES]);
    expect(second.listCollections("a:b")).toEqual([NEWS, EXPENSES]);
    expect(second.listCollections("empty")).toEqual([NEWS]);
    expect(await second.read("p", "expenses")).toEqual([{ id: "e1", amount: 5 }]);
    expect(await second.read("a:b", "expenses")).toEqual([{ id: "e2", amount: 7 }]);
    expect(await second.read("p", "news")).toEqual([{ id: "n1", title: "t" }]);

    // The hydrated schemas enforce the rules: an equal define is a no-op, a different one conflicts.
    second.defineCollection("p", EXPENSES);
    expect(throwCode(() => second.defineCollection("p", { ...EXPENSES, fields: ["x"] }))).toBe("collection_conflict");
    await second.put("p", "notes", { id: "n" });
  });

  it("does not hydrate a profile's collection into another profile", async () => {
    const backend = new MemoryBackend();
    const first = await open(backend);
    first.defineCollection("a", EXPENSES);
    await first.read("a", "expenses");

    const second = await open(backend);

    expect(second.listCollections("ab")).toEqual([NEWS]);
    expect(await rejectionCode(second.put("ab", "expenses", { id: "1" }))).toBe("unknown_collection");
  });

  it("ignores a persisted app schema that shares the name of a declared system source", async () => {
    const backend = new MemoryBackend();
    await backend.set(schemaKey("p", "news"), { name: "news", fields: ["x"], systemSource: false });

    const store = await open(backend);

    expect(store.listCollections("p")).toEqual([NEWS]);
    expect(await rejectionCode(store.put("p", "news", { id: "1" }))).toBe("system_source_read_only");
  });

  it("fails to open with storage_failed on a corrupt persisted schema", async () => {
    const corrupt: unknown[] = [
      { name: "x", fields: "not-a-list", systemSource: false },
      { name: "x", fields: [], systemSource: true },
      { name: "other-name", fields: [], systemSource: false },
      "not even an object",
    ];
    for (const value of corrupt) {
      const backend = new MemoryBackend();
      await backend.set(schemaKey("p", "x"), value);
      expect(await rejectionCode(open(backend))).toBe("storage_failed");
    }
  });
});

describe("IndexedDbStoreAdapter: backend failures", () => {
  it("wraps a failing put as storage_failed with the backend error as cause, and does not notify", async () => {
    const backend = new TestBackend();
    const store = await open(backend);
    store.defineCollection("p", EXPENSES);
    await store.read("p", "expenses");
    let calls = 0;
    store.subscribe("p", "expenses", () => calls++);
    backend.failWhen = (method) => method === "set";

    const error = await rejection(store.put("p", "expenses", { id: "e1" }));

    expect(error.code).toBe("storage_failed");
    expect(error.cause).toBe(backend.failure);
    expect(calls).toBe(0);
    // The adapter recovers: the next operation works once the backend does.
    backend.failWhen = () => false;
    await store.put("p", "expenses", { id: "e2" });
    expect(await store.read("p", "expenses")).toEqual([{ id: "e2" }]);
  });

  it("wraps failing remove, read and feed as storage_failed", async () => {
    const backend = new TestBackend();
    const store = await open(backend);
    store.defineCollection("p", EXPENSES);
    await store.put("p", "expenses", { id: "e1" });

    backend.failWhen = (method) => method === "get";
    expect(await rejectionCode(store.remove("p", "expenses", "e1"))).toBe("storage_failed");
    expect(await rejectionCode(store.read("p", "expenses"))).toBe("storage_failed");

    backend.failWhen = (method) => method === "keys";
    expect(await rejectionCode(store.read("p", "expenses"))).toBe("storage_failed");
    expect(await rejectionCode(store.feed("p", "news", [{ id: "1" }]))).toBe("storage_failed");

    backend.failWhen = () => false;
    expect(await store.read("p", "expenses")).toEqual([{ id: "e1" }]);
  });

  it("keeps old and fed records together when feed fails while pruning, never fewer", async () => {
    const backend = new TestBackend();
    const store = await open(backend);
    await store.feed("p", "news", [{ id: "old" }]);
    backend.failWhen = (method) => method === "delete";

    expect(await rejectionCode(store.feed("p", "news", [{ id: "new" }]))).toBe("storage_failed");

    backend.failWhen = () => false;
    expect(sorted(await store.read("p", "news"))).toEqual([{ id: "new" }, { id: "old" }]);
  });

  it("wraps a failing backend as storage_failed when opening", async () => {
    const backend = new TestBackend();
    backend.failWhen = (method) => method === "keys";
    const error = await rejection(open(backend));

    expect(error.code).toBe("storage_failed");
    expect(error.cause).toBe(backend.failure);
  });

  it("wraps a backend that throws synchronously instead of returning a promise", async () => {
    const backend: StorageBackend = {
      get: () => {
        throw new Error("sync failure");
      },
      set: () => {
        throw new Error("sync failure");
      },
      delete: () => {
        throw new Error("sync failure");
      },
      keys: () => Promise.resolve([]),
    };
    const store = await open(backend);
    store.defineCollection("p", EXPENSES);

    expect(await rejectionCode(store.put("p", "expenses", { id: "1" }))).toBe("storage_failed"); // the define's write fails first
    expect(await rejectionCode(store.remove("p", "expenses", "1"))).toBe("unknown_collection"); // define rolled back
  });
});

describe("IndexedDbStoreAdapter: a failed schema write", () => {
  it("never becomes an unhandled rejection", async () => {
    const backend = new TestBackend();
    backend.failWhen = (method, key) => method === "set" && key === schemaKey("p", "expenses");
    const store = await open(backend);
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): number => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      store.defineCollection("p", EXPENSES); // fire and forget, as an app would
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }

    expect(unhandled).toEqual([]);
  });

  it("is listed right away, then rolled back, and surfaced once by the next awaited operation", async () => {
    const backend = new TestBackend();
    backend.failWhen = (method, key) => method === "set" && key === schemaKey("p", "expenses");
    const store = await open(backend);

    store.defineCollection("p", EXPENSES);
    expect(store.listCollections("p")).toEqual([NEWS, EXPENSES]); // synchronous, before the write ran

    const error = await rejection(store.put("p", "expenses", { id: "e1" }));
    expect(error.code).toBe("storage_failed");
    expect(error.cause).toBe(backend.failure);

    // Memory and disk agree again: the collection is gone, and the failure is reported only once.
    expect(store.listCollections("p")).toEqual([NEWS]);
    expect(await store.read("p", "expenses")).toEqual([]);
    expect(await rejectionCode(store.put("p", "expenses", { id: "e1" }))).toBe("unknown_collection");
    expect(await backend.inner.keys("")).toEqual([]);
  });

  it("is surfaced by read too, and a later define of the same schema works once the backend recovers", async () => {
    const backend = new TestBackend();
    backend.failWhen = (method) => method === "set";
    const store = await open(backend);

    store.defineCollection("p", EXPENSES);
    expect(await rejectionCode(store.read("p", "expenses"))).toBe("storage_failed");

    backend.failWhen = () => false;
    store.defineCollection("p", EXPENSES);
    await store.put("p", "expenses", { id: "e1" });
    expect(await store.read("p", "expenses")).toEqual([{ id: "e1" }]);
    expect(await backend.inner.get(schemaKey("p", "expenses"))).toEqual(EXPENSES);
  });

  it("writes nothing for operations queued behind it", async () => {
    const backend = new TestBackend();
    backend.failWhen = (method, key) => method === "set" && key === schemaKey("p", "expenses");
    const store = await open(backend);

    store.defineCollection("p", EXPENSES);
    const results = await Promise.allSettled([
      store.put("p", "expenses", { id: "e1" }),
      store.put("p", "expenses", { id: "e2" }),
    ]);

    const codes = results.map((result) => (result.status === "rejected" ? (result.reason as StoreError).code : "ok"));
    expect(codes).toEqual(["storage_failed", "unknown_collection"]);
    expect(await backend.inner.keys(collectionPrefix("p", "expenses"))).toEqual([]);
  });

  it("does not consume the failure for a call that a guard rejects at call time", async () => {
    const backend = new TestBackend();
    backend.failWhen = (method, key) => method === "set" && key === schemaKey("p", "expenses");
    const store = await open(backend);

    store.defineCollection("p", EXPENSES);
    expect(await rejectionCode(store.put("p", "news", { id: "1" }))).toBe("system_source_read_only");
    expect(await rejectionCode(store.read("p", "expenses"))).toBe("storage_failed");
  });

  it("writes the schema before the first record of that collection", async () => {
    const backend = new TestBackend();
    const store = await open(backend);

    store.defineCollection("p", EXPENSES);
    await store.put("p", "expenses", { id: "e1" });

    expect(backend.written).toEqual([schemaKey("p", "expenses"), recordKey("p", "expenses", "e1")]);
  });
});

describe("IndexedDbStoreAdapter: ordering of concurrent operations", () => {
  it("applies concurrent puts to one id in call order even when the first backend write is slower", async () => {
    const backend = new TestBackend();
    const store = await open(backend);
    store.defineCollection("p", EXPENSES);
    await store.read("p", "expenses");
    let firstSet = true;
    backend.delayMs = (method) => {
      if (method !== "set" || !firstSet) return 0;
      firstSet = false;
      return 15;
    };

    await Promise.all([
      store.put("p", "expenses", { id: "e1", amount: 1 }),
      store.put("p", "expenses", { id: "e1", amount: 2 }),
      store.put("p", "expenses", { id: "e1", amount: 3 }),
    ]);

    expect(await store.read("p", "expenses")).toEqual([{ id: "e1", amount: 3 }]);
  });

  it("keeps every record of many concurrent puts to different ids", async () => {
    const store = await open();
    store.defineCollection("p", EXPENSES);
    const ids = Array.from({ length: 25 }, (_, index) => `e${String(index).padStart(2, "0")}`);

    await Promise.all(ids.map((id) => store.put("p", "expenses", { id })));

    expect((await store.read("p", "expenses")).map((record) => record.id).sort()).toEqual(ids);
  });

  it("lets a read issued right after a put, without awaiting it, see that put", async () => {
    const store = await open();
    store.defineCollection("p", EXPENSES);

    void store.put("p", "expenses", { id: "e1" });
    const seen = await store.read("p", "expenses");

    expect(seen).toEqual([{ id: "e1" }]);
  });

  it("never shows half of a feed to a concurrent read", async () => {
    const store = await open();
    await store.feed("p", "news", [{ id: "a" }, { id: "b" }]);

    const next = store.feed("p", "news", [{ id: "c" }, { id: "d" }, { id: "e" }]);
    const during = await store.read("p", "news");
    await next;

    // Issued after the feed, so it is queued behind it and sees the whole new snapshot.
    expect(sorted(during)).toEqual([{ id: "c" }, { id: "d" }, { id: "e" }]);
  });

  it("applies a put and a remove of the same id in call order", async () => {
    const store = await open();
    store.defineCollection("p", EXPENSES);

    await Promise.all([
      store.put("p", "expenses", { id: "e1" }),
      store.remove("p", "expenses", "e1"),
      store.put("p", "expenses", { id: "e2" }),
    ]);

    expect(await store.read("p", "expenses")).toEqual([{ id: "e2" }]);
  });

  it("keeps working after one operation fails", async () => {
    const backend = new TestBackend();
    const store = await open(backend);
    store.defineCollection("p", EXPENSES);
    await store.read("p", "expenses");
    backend.failWhen = (method, key) => method === "set" && key === recordKey("p", "expenses", "bad");

    const results = await Promise.allSettled([
      store.put("p", "expenses", { id: "good1" }),
      store.put("p", "expenses", { id: "bad" }),
      store.put("p", "expenses", { id: "good2" }),
    ]);

    expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
    expect((await store.read("p", "expenses")).map((record) => record.id).sort()).toEqual(["good1", "good2"]);
  });
});
