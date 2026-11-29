import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NEWS_COLLECTION } from "../bootstrap";
import { CollectionSchemaSchema, StoreRecordSchema, type StoreRecord } from "../types";
import {
  MAX_STORE_OPS,
  ModelStore,
  OP_COLLECTIONS,
  OP_PAIRS,
  OP_PROFILE_IDS,
  OP_RECORD_IDS,
  applyOps,
  arbCollectionName,
  arbCollectionSchema,
  arbFeedRecords,
  arbProfileId,
  arbProfilePair,
  arbRecord,
  arbRecordId,
  arbStoreOps,
  arbSubscriptionPlan,
  defineOpCollections,
  expectedNotifications,
  pairKey,
  sortById,
  unsubscribePoint,
  type StoreOp,
} from "./arbitraries";
import { STORE_IMPLEMENTATIONS } from "./implementations";

/**
 * Sanity checks for the shared store harness. Tasks 7.8 to 7.16 build their
 * properties on these generators, the reference model and the op runner, so a
 * generator that drifts from the schemas, or a model that disagrees with a store,
 * is caught here instead of showing up as a confusing failure there. They are not
 * the numbered properties: those live in the `*.prop.test.ts` files of 7.8 to 7.15.
 */

/** Fixed seed, so the "does this ever occur" checks always sample the same values. */
const SAMPLE = { numRuns: 500, seed: 20_261_129 } as const;

const SYSTEM_NAMES = ["news"];

// ---------------------------------------------------------------------------
// The implementations
// ---------------------------------------------------------------------------

describe("STORE_IMPLEMENTATIONS", () => {
  it("holds the in-memory store and the IndexedDB adapter over a MemoryBackend", () => {
    const names = STORE_IMPLEMENTATIONS.map((implementation) => implementation.name);
    expect(names).toHaveLength(2);
    expect(names[0]).toBe("InMemoryStore");
    expect(names[1]).toMatch(/^IndexedDbStoreAdapter/);
  });
});

describe.each(STORE_IMPLEMENTATIONS)("$name", (implementation) => {
  it("creates fresh stores that share nothing and declare news in every Profile", async () => {
    const first = await implementation.create();
    const second = await implementation.create();

    first.store.defineCollection("p", { name: "notes", fields: ["value"], systemSource: false });
    await first.store.put("p", "notes", { id: "x" });
    await first.feed.feed("p", "news", [{ id: "n1", title: "A story" }]);

    expect(first.store.listCollections("p").map((collection) => collection.name)).toStrictEqual(["news", "notes"]);
    expect(await first.store.read("p", "notes")).toStrictEqual([{ id: "x" }]);
    expect(await first.store.read("p", "news")).toStrictEqual([{ id: "n1", title: "A story" }]);

    expect(second.store.listCollections("p")).toStrictEqual([
      { name: "news", fields: [...NEWS_COLLECTION.fields], systemSource: true },
    ]);
    expect(await second.store.read("p", "notes")).toStrictEqual([]);
    expect(await second.store.read("p", "news")).toStrictEqual([]);
  });

  it("gives the app face no feed and keeps feed on its own face", async () => {
    const { store, feed } = await implementation.create();
    expect("feed" in store).toBe(false);
    expect(typeof feed.feed).toBe("function");
  });

  it("accepts every generated collection schema, record and feed", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbCollectionSchema,
        arbProfileId,
        fc.array(arbRecord, { maxLength: 5 }),
        arbFeedRecords,
        async (schema, profileId, records, fed) => {
          const { store, feed } = await implementation.create();
          store.defineCollection(profileId, schema);
          for (const record of records) await store.put(profileId, schema.name, record);
          await feed.feed(profileId, "news", fed);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("resolves a remove of a missing id and notifies no one", async () => {
    // The model below relies on this: a remove that deletes nothing is not a notification.
    const { store } = await implementation.create();
    store.defineCollection("p", { name: "notes", fields: [], systemSource: false });
    let calls = 0;
    store.subscribe("p", "notes", () => {
      calls += 1;
    });

    await expect(store.remove("p", "notes", "missing")).resolves.toBeUndefined();
    expect(calls).toBe(0);

    await store.put("p", "notes", { id: "missing" });
    await store.remove("p", "notes", "missing");
    expect(calls).toBe(2);
  });

  it("agrees with the reference model on state and notification counts for any op sequence", async () => {
    await fc.assert(
      fc.asyncProperty(arbStoreOps, async (ops) => {
        const { store } = await implementation.create();
        const counts = new Map<string, number>();
        for (const pair of OP_PAIRS) {
          store.subscribe(pair.profileId, pair.collection, () => {
            counts.set(pairKey(pair), (counts.get(pairKey(pair)) ?? 0) + 1);
          });
        }

        const report = await applyOps(store, ops);
        expect(report.failed).toBe(0);
        expect(report.succeeded).toBe(ops.length);

        const model = new ModelStore().applyAll(ops);
        const expected = expectedNotifications(ops);
        for (const pair of OP_PAIRS) {
          const actual = await store.read(pair.profileId, pair.collection);
          expect(sortById(actual)).toStrictEqual(sortById(model.read(pair.profileId, pair.collection)));
          expect(counts.get(pairKey(pair)) ?? 0).toBe(expected.get(pairKey(pair)) ?? 0);
          expect(model.notificationCount(pair)).toBe(expected.get(pairKey(pair)) ?? 0);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("agrees with the model on a subscription plan, its listeners and its unsubscribe point", async () => {
    await fc.assert(
      fc.asyncProperty(arbSubscriptionPlan, arbStoreOps, async (plan, ops) => {
        const { store } = await implementation.create();
        const calls = Array.from({ length: plan.listeners }, () => 0);
        const unsubscribes = calls.map((_, index) =>
          store.subscribe(plan.pair.profileId, plan.pair.collection, () => {
            calls[index] = (calls[index] ?? 0) + 1;
          }),
        );

        const point = unsubscribePoint(plan, ops.length);
        expect(point).toBeGreaterThanOrEqual(0);
        expect(point).toBeLessThanOrEqual(ops.length);

        await applyOps(store, ops, {
          onProgress: (completed) => {
            if (completed === point) for (const unsubscribe of unsubscribes) unsubscribe();
          },
        });

        const expected = expectedNotifications(ops.slice(0, point)).get(pairKey(plan.pair)) ?? 0;
        expect(calls).toStrictEqual(calls.map(() => expected));
      }),
      { numRuns: 100 },
    );
  });
});

// ---------------------------------------------------------------------------
// Value arbitraries
// ---------------------------------------------------------------------------

describe("arbRecord", () => {
  it("produces records that validate, equal their JSON copy and are plain objects", () => {
    fc.assert(
      fc.property(arbRecord, (record) => {
        const parsed = StoreRecordSchema.safeParse(record);
        expect(parsed.success).toBe(true);
        expect(parsed.data).toStrictEqual(record);
        expect(JSON.parse(JSON.stringify(record))).toStrictEqual(record);
        expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
        expect(record.id.isWellFormed()).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("produces ids that are empty, contain a colon, or contain a percent sign, sometimes", () => {
    const ids = fc.sample(arbRecordId, SAMPLE);
    expect(ids.some((id) => id === "")).toBe(true);
    expect(ids.some((id) => id.includes(":"))).toBe(true);
    expect(ids.some((id) => id.includes("%"))).toBe(true);
    expect(ids.every((id) => id.isWellFormed())).toBe(true);
  });
});

describe("arbFeedRecords", () => {
  it("produces valid records with unique ids", () => {
    fc.assert(
      fc.property(arbFeedRecords, (records) => {
        expect(new Set(records.map((record) => record.id)).size).toBe(records.length);
        for (const record of records) expect(StoreRecordSchema.safeParse(record).success).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});

describe("arbProfilePair", () => {
  it("always produces two distinct, non-empty profile ids", () => {
    fc.assert(
      fc.property(arbProfilePair, ([first, second]) => {
        expect(first).not.toBe(second);
        expect(first.length).toBeGreaterThan(0);
        expect(second.length).toBeGreaterThan(0);
      }),
      { numRuns: 200 },
    );
  });

  it("produces ids with colons, and pairs where one id is a colon prefix of the other, sometimes", () => {
    const pairs = fc.sample(arbProfilePair, SAMPLE);
    expect(pairs.some(([first, second]) => first.includes(":") || second.includes(":"))).toBe(true);
    expect(
      pairs.some(([first, second]) => second.startsWith(`${first}:`) || first.startsWith(`${second}:`)),
    ).toBe(true);
    // Both orders occur, so a test cannot rely on the longer id being second.
    expect(pairs.some(([first, second]) => second.startsWith(`${first}:`))).toBe(true);
    expect(pairs.some(([first, second]) => first.startsWith(`${second}:`))).toBe(true);
  });
});

describe("arbCollectionName and arbCollectionSchema", () => {
  it("never produce the news system source or an empty name", () => {
    fc.assert(
      fc.property(arbCollectionName, (name) => {
        expect(name.length).toBeGreaterThan(0);
        expect(SYSTEM_NAMES).not.toContain(name);
      }),
      { numRuns: 200 },
    );
  });

  it("produces names with colons and names near news, sometimes", () => {
    const names = fc.sample(arbCollectionName, SAMPLE);
    expect(names.some((name) => name.includes(":"))).toBe(true);
    expect(names.some((name) => name.toLowerCase().startsWith("new"))).toBe(true);
  });

  it("produces non-system schemas with unique non-empty fields that validate", () => {
    fc.assert(
      fc.property(arbCollectionSchema, (schema) => {
        expect(CollectionSchemaSchema.safeParse(schema).success).toBe(true);
        expect(schema.systemSource).toBe(false);
        expect(SYSTEM_NAMES).not.toContain(schema.name);
        expect(new Set(schema.fields).size).toBe(schema.fields.length);
        expect(JSON.parse(JSON.stringify(schema))).toStrictEqual(schema);
      }),
      { numRuns: 200 },
    );
  });
});

// ---------------------------------------------------------------------------
// Operation sequences, subscription plans and the model
// ---------------------------------------------------------------------------

describe("arbStoreOps", () => {
  it("targets only the fixed non-system pools, with valid records", () => {
    fc.assert(
      fc.property(arbStoreOps, (ops) => {
        expect(ops.length).toBeLessThanOrEqual(MAX_STORE_OPS);
        for (const op of ops) {
          expect(OP_PROFILE_IDS as readonly string[]).toContain(op.profileId);
          expect(OP_COLLECTIONS as readonly string[]).toContain(op.collection);
          expect(SYSTEM_NAMES).not.toContain(op.collection);
          if (op.kind === "put") {
            expect(StoreRecordSchema.safeParse(op.record).success).toBe(true);
            expect(OP_RECORD_IDS as readonly string[]).toContain(op.record.id);
          } else {
            expect(OP_RECORD_IDS as readonly string[]).toContain(op.id);
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it("makes some removes hit a stored record and some miss", () => {
    let hits = 0;
    let misses = 0;
    for (const ops of fc.sample(arbStoreOps, SAMPLE)) {
      const model = new ModelStore();
      for (const op of ops) {
        const notified = model.apply(op);
        if (op.kind === "remove") {
          if (notified) hits += 1;
          else misses += 1;
        }
      }
    }
    expect(hits).toBeGreaterThan(0);
    expect(misses).toBeGreaterThan(0);
  });

  it("makes several operations land on one pair, so notifications can be counted", () => {
    const busy = fc.sample(arbStoreOps, SAMPLE).filter((ops) => {
      const counts = expectedNotifications(ops);
      return [...counts.values()].some((count) => count >= 2);
    });
    expect(busy.length).toBeGreaterThan(0);
  });

  it("defines each touched collection once per Profile, and defining again is harmless", async () => {
    const { store } = await STORE_IMPLEMENTATIONS[0]!.create();
    const ops: StoreOp[] = [
      { kind: "put", profileId: "a", collection: "notes", record: { id: "1" } },
      { kind: "remove", profileId: "a:b", collection: "log", id: "1" },
    ];
    defineOpCollections(store, ops);
    defineOpCollections(store, ops);
    expect(store.listCollections("a").map((collection) => collection.name)).toStrictEqual(["news", "notes"]);
    expect(store.listCollections("a:b").map((collection) => collection.name)).toStrictEqual(["news", "log"]);
    expect(store.listCollections("b").map((collection) => collection.name)).toStrictEqual(["news"]);
  });
});

describe("applyOps", () => {
  it("records a failing operation instead of throwing, and keeps going", async () => {
    const { store } = await STORE_IMPLEMENTATIONS[0]!.create();
    const bad = { id: 1 } as unknown as StoreRecord;
    const ops: StoreOp[] = [
      { kind: "put", profileId: "a", collection: "notes", record: { id: "ok" } },
      { kind: "put", profileId: "a", collection: "notes", record: bad },
      { kind: "remove", profileId: "a", collection: "notes", id: "ok" },
    ];
    const progress: number[] = [];

    const report = await applyOps(store, ops, { onProgress: (completed) => progress.push(completed) });

    expect(report.succeeded).toBe(2);
    expect(report.failed).toBe(1);
    expect(report.results.map((result) => result.ok)).toStrictEqual([true, false, true]);
    expect(report.results[1]?.error).toBeInstanceOf(Error);
    expect(progress).toStrictEqual([0, 1, 2, 3]);
  });
});

describe("arbSubscriptionPlan", () => {
  it("picks a pair from the op pools, 1 to 3 listeners and an unsubscribe point in range", () => {
    const keys = OP_PAIRS.map(pairKey);
    fc.assert(
      fc.property(arbSubscriptionPlan, (plan) => {
        expect(keys).toContain(pairKey(plan.pair));
        expect(plan.listeners).toBeGreaterThanOrEqual(1);
        expect(plan.listeners).toBeLessThanOrEqual(3);
        if (plan.unsubscribeAfter !== undefined) {
          expect(plan.unsubscribeAfter).toBeGreaterThanOrEqual(0);
          expect(plan.unsubscribeAfter).toBeLessThanOrEqual(MAX_STORE_OPS);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("sometimes has an unsubscribe point and sometimes does not", () => {
    const plans = fc.sample(arbSubscriptionPlan, SAMPLE);
    expect(plans.some((plan) => plan.unsubscribeAfter === undefined)).toBe(true);
    expect(plans.some((plan) => plan.unsubscribeAfter !== undefined)).toBe(true);
  });

  it("often hits the chosen pair, and sometimes has operations on it after the unsubscribe point", () => {
    const cases = fc.sample(fc.tuple(arbSubscriptionPlan, arbStoreOps), SAMPLE);
    const key = (plan: { pair: { profileId: string; collection: string } }) => pairKey(plan.pair);
    const hit = cases.filter(([plan, ops]) => (expectedNotifications(ops).get(key(plan)) ?? 0) > 0);
    const cutOff = cases.filter(([plan, ops]) => {
      const before = expectedNotifications(ops.slice(0, unsubscribePoint(plan, ops.length))).get(key(plan)) ?? 0;
      return before < (expectedNotifications(ops).get(key(plan)) ?? 0);
    });
    expect(hit.length).toBeGreaterThan(cases.length / 3);
    expect(cutOff.length).toBeGreaterThan(0);
  });

  it("clamps the unsubscribe point into the op sequence", () => {
    const pair = OP_PAIRS[0]!;
    expect(unsubscribePoint({ pair, listeners: 1 }, 7)).toBe(7);
    expect(unsubscribePoint({ pair, listeners: 1, unsubscribeAfter: 3 }, 7)).toBe(3);
    expect(unsubscribePoint({ pair, listeners: 1, unsubscribeAfter: 20 }, 7)).toBe(7);
    expect(unsubscribePoint({ pair, listeners: 1, unsubscribeAfter: 0 }, 0)).toBe(0);
  });
});

describe("ModelStore", () => {
  it("upserts on put, deletes on remove, and notifies only when something changed", () => {
    const model = new ModelStore();
    const pair = { profileId: "a", collection: "notes" };

    expect(model.apply({ kind: "put", ...pair, record: { id: "1", value: "x" } })).toBe(true);
    expect(model.apply({ kind: "put", ...pair, record: { id: "1", value: "y" } })).toBe(true);
    expect(model.read("a", "notes")).toStrictEqual([{ id: "1", value: "y" }]);
    expect(model.apply({ kind: "remove", ...pair, id: "missing" })).toBe(false);
    expect(model.apply({ kind: "remove", ...pair, id: "1" })).toBe(true);
    expect(model.read("a", "notes")).toStrictEqual([]);
    expect(model.notificationCount(pair)).toBe(3);
  });

  it("keeps a:b / c and a / b:c apart", () => {
    const model = new ModelStore().applyAll([
      { kind: "put", profileId: "a:b", collection: "c", record: { id: "1" } },
      { kind: "put", profileId: "a", collection: "b:c", record: { id: "2" } },
    ]);
    expect(model.read("a:b", "c")).toStrictEqual([{ id: "1" }]);
    expect(model.read("a", "b:c")).toStrictEqual([{ id: "2" }]);
    expect(model.notifications.size).toBe(2);
  });

  it("does not share record objects with the caller", () => {
    const record = { id: "1", tags: ["x"] };
    const model = new ModelStore().applyAll([{ kind: "put", profileId: "a", collection: "notes", record }]);
    record.tags.push("changed");
    const [read] = model.read("a", "notes");
    expect(read).toStrictEqual({ id: "1", tags: ["x"] });
  });
});
