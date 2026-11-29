import { describe, expect, it, vi } from "vitest";
import { InMemoryStore } from "./memory-store";
import { StoreError, type CollectionSchema, type StoreErrorCode, type StoreRecord } from "./types";

// Unit tests for InMemoryStore (Requirements 11.1 to 11.3, 11.5 to 11.7, 11.9 to 11.14,
// 11.16, 11.17, 11.20, 11.23, 11.24). The cross-implementation contract and property
// tests live in the store contract suite (tasks 7.7 to 7.16).

const news: CollectionSchema = { name: "news", fields: ["title", "url"], systemSource: true };
const expenses: CollectionSchema = { name: "expenses", fields: ["amount", "note"], systemSource: false };
const notes: CollectionSchema = { name: "notes", fields: ["text"], systemSource: false };

function createStore(systemSources: CollectionSchema[] = [news]): InMemoryStore {
  return new InMemoryStore({ systemSources });
}

/** A store with `expenses` defined in the `demo` profile. */
function createStoreWithExpenses(): InMemoryStore {
  const store = createStore();
  store.defineCollection("demo", expenses);
  return store;
}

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

describe("InMemoryStore constructor", () => {
  it("rejects a source that is not a system source with invalid_input", () => {
    expect(codeOfThrow(() => createStore([expenses]))).toBe("invalid_input");
  });

  it("rejects a malformed source with invalid_input", () => {
    const malformed = { name: "", fields: [], systemSource: true } as CollectionSchema;
    expect(codeOfThrow(() => createStore([malformed]))).toBe("invalid_input");
  });

  it("rejects the same source declared twice with invalid_input", () => {
    expect(codeOfThrow(() => createStore([news, news]))).toBe("invalid_input");
  });

  it("keeps its own copy of the sources it was given", () => {
    const source: CollectionSchema = { name: "news", fields: ["title"], systemSource: true };
    const sources = [source];
    const store = createStore(sources);

    source.fields.push("changed");
    sources.length = 0;

    expect(store.listCollections("any")).toEqual([{ name: "news", fields: ["title"], systemSource: true }]);
  });
});

describe("InMemoryStore.listCollections", () => {
  it("lists the system sources in any profile, including one never seen", () => {
    const store = createStore();
    expect(store.listCollections("never-seen")).toEqual([news]);
    expect(store.listCollections("demo")).toEqual([news]);
  });

  it("lists system sources first (declaration order), then app collections in definition order", () => {
    const sources: CollectionSchema[] = [
      { name: "weather", fields: ["temp"], systemSource: true },
      news,
    ];
    const store = createStore(sources);
    store.defineCollection("p", notes);
    store.defineCollection("p", expenses);

    expect(store.listCollections("p").map((c) => c.name)).toEqual(["weather", "news", "notes", "expenses"]);
  });

  it("lists a Profile's own collections only", () => {
    const store = createStore();
    store.defineCollection("a", expenses);

    expect(store.listCollections("a").map((c) => c.name)).toEqual(["news", "expenses"]);
    expect(store.listCollections("b").map((c) => c.name)).toEqual(["news"]);
  });

  it("returns copies that cannot change the store", () => {
    const store = createStoreWithExpenses();

    const listed = store.listCollections("demo");
    listed.pop();
    listed[0]?.fields.push("hacked");
    listed.push({ name: "extra", fields: [], systemSource: false });

    expect(store.listCollections("demo")).toEqual([news, expenses]);
  });
});

describe("InMemoryStore.defineCollection", () => {
  it("lists a descriptor equal to the schema after a define", () => {
    const store = createStore();
    store.defineCollection("demo", expenses);
    expect(store.listCollections("demo")).toContainEqual(expenses);
  });

  it("copies the schema it is given", () => {
    const store = createStore();
    const schema: CollectionSchema = { name: "log", fields: ["a"], systemSource: false };
    store.defineCollection("demo", schema);

    schema.fields.push("b");

    expect(store.listCollections("demo")).toContainEqual({ name: "log", fields: ["a"], systemSource: false });
  });

  it("is a no-op for an equal schema and keeps the records", async () => {
    const store = createStoreWithExpenses();
    await store.put("demo", "expenses", { id: "1", amount: 5 });

    store.defineCollection("demo", { ...expenses, fields: [...expenses.fields] });

    expect(store.listCollections("demo")).toHaveLength(2);
    expect(await store.read("demo", "expenses")).toEqual([{ id: "1", amount: 5 }]);
  });

  it("throws collection_conflict for a different schema and keeps the first one", () => {
    const store = createStoreWithExpenses();
    const different = { ...expenses, fields: ["amount"] };

    expect(codeOfThrow(() => store.defineCollection("demo", different))).toBe("collection_conflict");
    expect(store.listCollections("demo")).toContainEqual(expenses);
  });

  it("lets two Profiles define the same name with different schemas", () => {
    const store = createStore();
    store.defineCollection("a", expenses);
    expect(() => store.defineCollection("b", { ...expenses, fields: ["other"] })).not.toThrow();
  });

  it("throws system_source_read_only for a system-source name, whatever the schema", () => {
    const store = createStore();
    expect(codeOfThrow(() => store.defineCollection("demo", { ...news }))).toBe("system_source_read_only");
    expect(codeOfThrow(() => store.defineCollection("demo", { ...news, systemSource: false }))).toBe(
      "system_source_read_only",
    );
    expect(codeOfThrow(() => store.defineCollection("demo", { name: "news", fields: [], systemSource: false }))).toBe(
      "system_source_read_only",
    );
  });

  it("throws system_source_read_only for a new schema that claims systemSource: true", () => {
    const store = createStore();
    const claim: CollectionSchema = { name: "feeds", fields: [], systemSource: true };

    expect(codeOfThrow(() => store.defineCollection("demo", claim))).toBe("system_source_read_only");
    expect(store.listCollections("demo")).toEqual([news]);
  });

  it("throws invalid_input for a malformed schema", () => {
    const store = createStore();
    const extraKey = { name: "x", fields: [], systemSource: false, cursor: "pointer" } as CollectionSchema;
    expect(codeOfThrow(() => store.defineCollection("demo", extraKey))).toBe("invalid_input");
  });
});

describe("InMemoryStore put and read", () => {
  it("reads back a record equal to the one written", async () => {
    const store = createStoreWithExpenses();
    const record: StoreRecord = { id: "e1", amount: 180, note: "Coffee", tags: ["a", { deep: [1, null] }] };

    await store.put("demo", "expenses", record);

    expect(await store.read("demo", "expenses")).toEqual([record]);
  });

  it("upserts by id: the second write replaces the first and keeps its place", async () => {
    const store = createStoreWithExpenses();
    await store.put("demo", "expenses", { id: "a", amount: 1 });
    await store.put("demo", "expenses", { id: "b", amount: 2 });
    await store.put("demo", "expenses", { id: "a", amount: 3 });

    expect(await store.read("demo", "expenses")).toEqual([
      { id: "a", amount: 3 },
      { id: "b", amount: 2 },
    ]);
  });

  it("copies records on write", async () => {
    const store = createStoreWithExpenses();
    const record = { id: "e1", nested: { list: [1, 2] } };
    await store.put("demo", "expenses", record);

    record.nested.list.push(3);
    record.id = "changed";

    expect(await store.read("demo", "expenses")).toEqual([{ id: "e1", nested: { list: [1, 2] } }]);
  });

  it("copies records on read", async () => {
    const store = createStoreWithExpenses();
    await store.put("demo", "expenses", { id: "e1", nested: { list: [1] } });

    const first = await store.read("demo", "expenses");
    (first[0] as unknown as { nested: { list: number[] } }).nested.list.push(2);
    first.pop();

    expect(await store.read("demo", "expenses")).toEqual([{ id: "e1", nested: { list: [1] } }]);
  });

  it("reads an unknown collection, or an unknown Profile, as an empty list", async () => {
    const store = createStoreWithExpenses();
    expect(await store.read("demo", "ghost")).toEqual([]);
    expect(await store.read("nobody", "expenses")).toEqual([]);
  });

  it("reads a defined collection with no records as an empty list", async () => {
    const store = createStoreWithExpenses();
    expect(await store.read("demo", "expenses")).toEqual([]);
  });

  it("rejects unknown_collection for a collection that was never defined", async () => {
    const store = createStoreWithExpenses();
    await expectStoreError(store.put("demo", "ghost", { id: "1" }), "unknown_collection");
    // Defined in another Profile only.
    await expectStoreError(store.put("other", "expenses", { id: "1" }), "unknown_collection");
  });

  it("rejects system_source_read_only for a put to news, even with an invalid record", async () => {
    const store = createStore();
    await expectStoreError(store.put("demo", "news", { id: "1", title: "t" }), "system_source_read_only");
    await expectStoreError(store.put("demo", "news", { nope: true } as unknown as StoreRecord), "system_source_read_only");
    expect(await store.read("demo", "news")).toEqual([]);
  });

  it("rejects invalid_input for a malformed record and changes nothing", async () => {
    const store = createStoreWithExpenses();
    const bad: unknown[] = [null, { amount: 1 }, { id: 7 }, { id: "x", when: new Date(0) }, { id: "x", n: Number.NaN }];

    for (const record of bad) {
      await expectStoreError(store.put("demo", "expenses", record as StoreRecord), "invalid_input");
    }
    expect(await store.read("demo", "expenses")).toEqual([]);
  });

  it("returns a promise even when it fails, never a synchronous throw", async () => {
    const store = createStore();
    let promise: Promise<void> | undefined;
    expect(() => {
      promise = store.put("demo", "ghost", { id: "1" });
    }).not.toThrow();
    await expectStoreError(promise as Promise<void>, "unknown_collection");
  });
});

describe("InMemoryStore.remove", () => {
  it("deletes the record with that id and keeps the others", async () => {
    const store = createStoreWithExpenses();
    await store.put("demo", "expenses", { id: "a" });
    await store.put("demo", "expenses", { id: "b" });

    await store.remove("demo", "expenses", "a");

    expect(await store.read("demo", "expenses")).toEqual([{ id: "b" }]);
  });

  it("resolves for a missing id with no change and no notification", async () => {
    const store = createStoreWithExpenses();
    await store.put("demo", "expenses", { id: "a" });
    const listener = vi.fn();
    store.subscribe("demo", "expenses", listener);

    await expect(store.remove("demo", "expenses", "missing")).resolves.toBeUndefined();

    expect(listener).not.toHaveBeenCalled();
    expect(await store.read("demo", "expenses")).toEqual([{ id: "a" }]);
  });

  it("resolves for a defined collection that holds no records yet", async () => {
    const store = createStoreWithExpenses();
    const listener = vi.fn();
    store.subscribe("demo", "expenses", listener);

    await expect(store.remove("demo", "expenses", "a")).resolves.toBeUndefined();

    expect(listener).not.toHaveBeenCalled();
  });

  it("rejects system_source_read_only for news and leaves it unchanged", async () => {
    const store = createStore();
    await store.feed("demo", "news", [{ id: "n1", title: "t" }]);

    await expectStoreError(store.remove("demo", "news", "n1"), "system_source_read_only");

    expect(await store.read("demo", "news")).toEqual([{ id: "n1", title: "t" }]);
  });

  it("rejects unknown_collection for a collection that was never defined", async () => {
    const store = createStore();
    await expectStoreError(store.remove("demo", "ghost", "1"), "unknown_collection");
  });
});

describe("InMemoryStore profile isolation", () => {
  it("keeps records and collections of different Profiles apart", async () => {
    const store = createStore();
    store.defineCollection("a", expenses);
    store.defineCollection("b", expenses);
    await store.put("a", "expenses", { id: "1", amount: 1 });

    expect(await store.read("b", "expenses")).toEqual([]);
    expect(await store.read("a", "expenses")).toEqual([{ id: "1", amount: 1 }]);
  });

  it("does not confuse ids that contain ':'", async () => {
    const store = createStore();
    store.defineCollection("a:b", expenses);
    store.defineCollection("a", { name: "b:expenses", fields: [], systemSource: false });
    await store.put("a:b", "expenses", { id: "1" });
    await store.put("a", "b:expenses", { id: "2" });

    expect(await store.read("a:b", "expenses")).toEqual([{ id: "1" }]);
    expect(await store.read("a", "b:expenses")).toEqual([{ id: "2" }]);
    expect(await store.read("a", "expenses")).toEqual([]);
  });
});

describe("InMemoryStore.feed", () => {
  it("fills a system source and reads it back, in any Profile", async () => {
    const store = createStore();
    const records: StoreRecord[] = [
      { id: "n1", title: "One", url: "https://example.com/1" },
      { id: "n2", title: "Two", url: "https://example.com/2" },
    ];

    await store.feed("demo", "news", records);

    expect(await store.read("demo", "news")).toEqual(records);
    expect(await store.read("other", "news")).toEqual([]);
  });

  it("replaces the previous snapshot instead of appending", async () => {
    const store = createStore();
    await store.feed("demo", "news", [{ id: "old1" }, { id: "old2" }]);

    await store.feed("demo", "news", [{ id: "new1" }]);

    expect(await store.read("demo", "news")).toEqual([{ id: "new1" }]);
  });

  it("clears the collection when fed an empty list, and still notifies", async () => {
    const store = createStore();
    await store.feed("demo", "news", [{ id: "n1" }]);
    const listener = vi.fn();
    store.subscribe("demo", "news", listener);

    await store.feed("demo", "news", []);

    expect(await store.read("demo", "news")).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("de-duplicates by id: first position, last value", async () => {
    const store = createStore();
    await store.feed("demo", "news", [
      { id: "a", title: "first" },
      { id: "b", title: "b" },
      { id: "a", title: "last" },
    ]);

    expect(await store.read("demo", "news")).toEqual([
      { id: "a", title: "last" },
      { id: "b", title: "b" },
    ]);
  });

  it("copies the fed records", async () => {
    const store = createStore();
    const records = [{ id: "n1", tags: ["x"] }];
    await store.feed("demo", "news", records);

    records[0]?.tags.push("y");

    expect(await store.read("demo", "news")).toEqual([{ id: "n1", tags: ["x"] }]);
  });

  it("rejects unknown_collection for an undefined collection and for an app collection", async () => {
    const store = createStoreWithExpenses();
    await expectStoreError(store.feed("demo", "ghost", []), "unknown_collection");
    await expectStoreError(store.feed("demo", "expenses", [{ id: "1" }]), "unknown_collection");
    expect(await store.read("demo", "expenses")).toEqual([]);
  });

  it("rejects invalid_input for a bad record, changes nothing and notifies nobody", async () => {
    const store = createStore();
    await store.feed("demo", "news", [{ id: "keep" }]);
    const listener = vi.fn();
    store.subscribe("demo", "news", listener);

    await expectStoreError(store.feed("demo", "news", [{ id: "ok" }, { title: "no id" } as unknown as StoreRecord]), "invalid_input");

    expect(await store.read("demo", "news")).toEqual([{ id: "keep" }]);
    expect(listener).not.toHaveBeenCalled();
  });

  it("keeps rejecting an app put to news after a feed, and leaves news unchanged", async () => {
    const store = createStore();
    await store.feed("demo", "news", [{ id: "n1", title: "t" }]);

    await expectStoreError(store.put("demo", "news", { id: "n2", title: "x" }), "system_source_read_only");
    await expectStoreError(store.remove("demo", "news", "n1"), "system_source_read_only");

    expect(await store.read("demo", "news")).toEqual([{ id: "n1", title: "t" }]);
  });

  it("notifies that collection's subscribers in that Profile only", async () => {
    const store = createStore([news, { name: "weather", fields: [], systemSource: true }]);
    store.defineCollection("demo", expenses);
    const target = vi.fn();
    const otherProfile = vi.fn();
    const otherCollection = vi.fn();
    const appCollection = vi.fn();
    store.subscribe("demo", "news", target);
    store.subscribe("other", "news", otherProfile);
    store.subscribe("demo", "weather", otherCollection);
    store.subscribe("demo", "expenses", appCollection);

    await store.feed("demo", "news", [{ id: "n1" }]);

    expect(target).toHaveBeenCalledExactlyOnceWith("news");
    expect(otherProfile).not.toHaveBeenCalled();
    expect(otherCollection).not.toHaveBeenCalled();
    expect(appCollection).not.toHaveBeenCalled();
  });
});

describe("InMemoryStore notifications", () => {
  it("notifies after a put and after a remove, with the collection name", async () => {
    const store = createStoreWithExpenses();
    const listener = vi.fn();
    store.subscribe("demo", "expenses", listener);

    await store.put("demo", "expenses", { id: "a" });
    await store.remove("demo", "expenses", "a");

    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenNthCalledWith(1, "expenses");
    expect(listener).toHaveBeenNthCalledWith(2, "expenses");
  });

  it("notifies on every put, an overwrite of the same id included", async () => {
    const store = createStoreWithExpenses();
    const listener = vi.fn();
    store.subscribe("demo", "expenses", listener);

    await store.put("demo", "expenses", { id: "a", amount: 1 });
    await store.put("demo", "expenses", { id: "a", amount: 2 });

    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("runs listeners after the change is committed and before the promise resolves", async () => {
    const store = createStoreWithExpenses();
    let seen: Promise<StoreRecord[]> | undefined;
    store.subscribe("demo", "expenses", () => {
      seen = store.read("demo", "expenses");
    });

    const pending = store.put("demo", "expenses", { id: "a", amount: 1 });
    // The listener has already run, before anyone awaited the returned promise.
    expect(seen).toBeDefined();
    await pending;

    expect(await seen).toEqual([{ id: "a", amount: 1 }]);
  });

  it("runs listeners after a remove has been committed", async () => {
    const store = createStoreWithExpenses();
    await store.put("demo", "expenses", { id: "a" });
    let seen: Promise<StoreRecord[]> | undefined;
    store.subscribe("demo", "expenses", () => {
      seen = store.read("demo", "expenses");
    });

    const pending = store.remove("demo", "expenses", "a");
    expect(seen).toBeDefined();
    await pending;

    expect(await seen).toEqual([]);
  });

  it("notifies only the exact (profile, collection) pair", async () => {
    const store = createStore();
    store.defineCollection("a", expenses);
    store.defineCollection("a", notes);
    store.defineCollection("b", expenses);
    const target = vi.fn();
    const otherCollection = vi.fn();
    const otherProfile = vi.fn();
    store.subscribe("a", "expenses", target);
    store.subscribe("a", "notes", otherCollection);
    store.subscribe("b", "expenses", otherProfile);

    await store.put("a", "expenses", { id: "1" });
    await store.remove("a", "expenses", "1");

    expect(target).toHaveBeenCalledTimes(2);
    expect(otherCollection).not.toHaveBeenCalled();
    expect(otherProfile).not.toHaveBeenCalled();
  });

  it("does not notify for a rejected operation", async () => {
    const store = createStoreWithExpenses();
    const listeners = [vi.fn(), vi.fn(), vi.fn()];
    store.subscribe("demo", "expenses", listeners[0] as () => void);
    store.subscribe("demo", "news", listeners[1] as () => void);
    store.subscribe("demo", "ghost", listeners[2] as () => void);

    await store.put("demo", "expenses", { nope: 1 } as unknown as StoreRecord).catch(() => {});
    await store.put("demo", "news", { id: "1" }).catch(() => {});
    await store.remove("demo", "news", "1").catch(() => {});
    await store.put("demo", "ghost", { id: "1" }).catch(() => {});

    for (const listener of listeners) expect(listener).not.toHaveBeenCalled();
  });

  it("returns an unsubscribe function that stops later notifications", async () => {
    const store = createStoreWithExpenses();
    const listener = vi.fn();
    const unsubscribe = store.subscribe("demo", "expenses", listener);
    expect(typeof unsubscribe).toBe("function");

    await store.put("demo", "expenses", { id: "a" });
    unsubscribe();
    await store.put("demo", "expenses", { id: "b" });
    await store.remove("demo", "expenses", "a");

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("accepts a subscription to a collection that is not defined yet", async () => {
    const store = createStore();
    const listener = vi.fn();
    store.subscribe("demo", "expenses", listener);

    store.defineCollection("demo", expenses);
    await store.put("demo", "expenses", { id: "a" });

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("isolates a throwing listener: the others run and the write succeeds", async () => {
    const store = createStoreWithExpenses();
    const before = vi.fn();
    const after = vi.fn();
    store.subscribe("demo", "expenses", before);
    store.subscribe("demo", "expenses", () => {
      throw new Error("boom");
    });
    store.subscribe("demo", "expenses", after);

    await expect(store.put("demo", "expenses", { id: "a" })).resolves.toBeUndefined();

    expect(before).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
    expect(await store.read("demo", "expenses")).toEqual([{ id: "a" }]);
  });
});
