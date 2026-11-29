import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NEWS_COLLECTION } from "./bootstrap";
import {
  ModelStore,
  OP_PAIRS,
  applyOps,
  arbCollectionName,
  arbCollectionSchema,
  arbFeedRecords,
  arbProfileId,
  arbProfilePair,
  arbRecord,
  arbRecordId,
  arbStoreOps,
  defineOpCollections,
  sortById,
} from "./testing/arbitraries";
import { STORE_IMPLEMENTATIONS } from "./testing/implementations";
import { StoreError, type StoreRecord } from "./types";

// Feature: clayos-foundation, Property 16: Remove then read returns no record
//
// For any Profile, non-system Collection and record written to it, after
// `remove(profileId, collection, record.id)` a read of that Collection in that
// Profile returns no record with that id. Both store implementations face the
// same checks.
//
// **Validates: Requirements 11.12, 11.14, 11.25**

const RUNS = { numRuns: 100 } as const;
const MAX_RECORDS = 8;

/** 1 to 8 records with unique ids, and a non-empty subset of them to remove. */
const arbRecordsAndRemoved: fc.Arbitrary<{ records: StoreRecord[]; removed: StoreRecord[] }> = fc
  .uniqueArray(arbRecord, { selector: (record) => record.id, minLength: 1, maxLength: MAX_RECORDS })
  .chain((records) =>
    fc.subarray(records, { minLength: 1 }).map((removed) => ({ records, removed })),
  );

/** An id that no record in `records` has: `candidate`, padded until it is free. */
function absentId(records: readonly StoreRecord[], candidate: string): string {
  const taken = new Set(records.map((record) => record.id));
  let id = candidate;
  while (taken.has(id)) id += "~";
  return id;
}

/** What `promise` rejected with, or `undefined` when it resolved. */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return undefined;
}

describe.each(STORE_IMPLEMENTATIONS)("$name", (implementation) => {
  it("returns no record with the removed id and keeps every other record unchanged", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfileId,
        arbCollectionSchema,
        arbRecordsAndRemoved,
        async (profileId, schema, { records, removed }) => {
          const { store } = await implementation.create();
          store.defineCollection(profileId, schema);
          for (const record of records) await store.put(profileId, schema.name, record);

          for (const record of removed) {
            await store.remove(profileId, schema.name, record.id);
            const afterRemove = await store.read(profileId, schema.name);
            expect(afterRemove.some((stored) => stored.id === record.id)).toBe(false);
          }

          const removedIds = new Set(removed.map((record) => record.id));
          const kept = records.filter((record) => !removedIds.has(record.id));
          const finalRead = await store.read(profileId, schema.name);
          expect(sortById(finalRead)).toStrictEqual(sortById(kept));
        },
      ),
      RUNS,
    );
  });

  it("treats removing the same id again as a no-op that resolves and notifies no one", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfileId,
        arbCollectionSchema,
        arbRecordsAndRemoved,
        async (profileId, schema, { records, removed }) => {
          const { store } = await implementation.create();
          store.defineCollection(profileId, schema);
          for (const record of records) await store.put(profileId, schema.name, record);
          for (const record of removed) await store.remove(profileId, schema.name, record.id);

          const before = await store.read(profileId, schema.name);
          let notifications = 0;
          store.subscribe(profileId, schema.name, () => {
            notifications += 1;
          });

          for (const record of removed) {
            await expect(store.remove(profileId, schema.name, record.id)).resolves.toBeUndefined();
          }

          const after = await store.read(profileId, schema.name);
          expect(sortById(after)).toStrictEqual(sortById(before));
          expect(notifications).toBe(0);
        },
      ),
      RUNS,
    );
  });

  it("resolves and changes nothing when the id was never written", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfileId,
        arbCollectionSchema,
        arbRecordsAndRemoved,
        arbRecordId,
        async (profileId, schema, { records }, candidate) => {
          const { store } = await implementation.create();
          store.defineCollection(profileId, schema);
          for (const record of records) await store.put(profileId, schema.name, record);

          let notifications = 0;
          store.subscribe(profileId, schema.name, () => {
            notifications += 1;
          });

          const missing = absentId(records, candidate);
          await expect(store.remove(profileId, schema.name, missing)).resolves.toBeUndefined();

          const after = await store.read(profileId, schema.name);
          expect(sortById(after)).toStrictEqual(sortById(records));
          expect(notifications).toBe(0);
        },
      ),
      RUNS,
    );
  });

  it("brings a removed record back when it is put again", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfileId,
        arbCollectionSchema,
        arbRecordsAndRemoved,
        async (profileId, schema, { records, removed }) => {
          const { store } = await implementation.create();
          store.defineCollection(profileId, schema);
          for (const record of records) await store.put(profileId, schema.name, record);
          for (const record of removed) await store.remove(profileId, schema.name, record.id);

          for (const record of removed) await store.put(profileId, schema.name, record);

          const finalRead = await store.read(profileId, schema.name);
          expect(sortById(finalRead)).toStrictEqual(sortById(records));
        },
      ),
      RUNS,
    );
  });

  it("does not touch another Profile that holds the same records", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfilePair,
        arbCollectionSchema,
        arbRecordsAndRemoved,
        async ([p, q], schema, { records, removed }) => {
          const { store } = await implementation.create();
          for (const profileId of [p, q]) {
            store.defineCollection(profileId, schema);
            for (const record of records) await store.put(profileId, schema.name, record);
          }

          for (const record of removed) await store.remove(p, schema.name, record.id);

          const removedIds = new Set(removed.map((record) => record.id));
          const inP = await store.read(p, schema.name);
          expect(inP.some((stored) => removedIds.has(stored.id))).toBe(false);
          expect(sortById(await store.read(q, schema.name))).toStrictEqual(sortById(records));
        },
      ),
      RUNS,
    );
  });

  it("rejects remove on an undefined collection with unknown_collection", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfileId, arbCollectionName, arbRecordId, async (profileId, collection, id) => {
        const { store } = await implementation.create();

        const error = await rejection(store.remove(profileId, collection, id));

        expect(error).toBeInstanceOf(StoreError);
        expect((error as StoreError).code).toBe("unknown_collection");
      }),
      RUNS,
    );
  });

  it("rejects remove on a system source with system_source_read_only and keeps its records", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfileId, arbFeedRecords, arbRecordId, async (profileId, fed, candidate) => {
        const { store, feed } = await implementation.create();
        await feed.feed(profileId, NEWS_COLLECTION.name, fed);
        const ids = [...fed.map((record) => record.id), absentId(fed, candidate)];

        for (const id of ids) {
          const error = await rejection(store.remove(profileId, NEWS_COLLECTION.name, id));
          expect(error).toBeInstanceOf(StoreError);
          expect((error as StoreError).code).toBe("system_source_read_only");
        }

        const after = await store.read(profileId, NEWS_COLLECTION.name);
        expect(sortById(after)).toStrictEqual(sortById(fed));
      }),
      RUNS,
    );
  });

  it("matches the reference model after any interleaving of puts and removes", async () => {
    await fc.assert(
      fc.asyncProperty(arbStoreOps, async (ops) => {
        const { store } = await implementation.create();

        const report = await applyOps(store, ops);
        expect(report.failed).toBe(0);

        const model = new ModelStore().applyAll(ops);
        for (const pair of OP_PAIRS) {
          const actual = await store.read(pair.profileId, pair.collection);
          expect(sortById(actual)).toStrictEqual(sortById(model.read(pair.profileId, pair.collection)));
        }
      }),
      RUNS,
    );
  });

  it("returns no record with the id right after every remove in a random sequence", async () => {
    await fc.assert(
      fc.asyncProperty(arbStoreOps, async (ops) => {
        const { store } = await implementation.create();
        defineOpCollections(store, ops);
        const model = new ModelStore();

        for (const op of ops) {
          model.apply(op);
          if (op.kind === "put") {
            await store.put(op.profileId, op.collection, op.record);
            continue;
          }
          await store.remove(op.profileId, op.collection, op.id);
          const after = await store.read(op.profileId, op.collection);
          expect(after.some((stored) => stored.id === op.id)).toBe(false);
          expect(sortById(after)).toStrictEqual(sortById(model.read(op.profileId, op.collection)));
        }
      }),
      RUNS,
    );
  });
});
