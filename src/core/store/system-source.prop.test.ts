import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NEWS_COLLECTION } from "./bootstrap";
import {
  arbCollectionSchema,
  arbFeedRecords,
  arbProfileId,
  arbProfilePair,
  arbRecord,
  sortById,
} from "./testing/arbitraries";
import { STORE_IMPLEMENTATIONS } from "./testing/implementations";
import { StoreError, type CollectionSchema, type DataStore, type StoreRecord } from "./types";

/**
 * Property 12: system-source collections reject app mutations.
 *
 * Every test runs against both store implementations (`STORE_IMPLEMENTATIONS`),
 * through the app-facing `DataStore` face only. The privileged `feed` face is
 * used to fill `news`, never to attack it.
 *
 * What is checked, for any profile id and record:
 * - With `news` empty, and again after a `feed`, every `put`, `remove` and
 *   `defineCollection` that targets `news` fails with `StoreError` code
 *   `system_source_read_only`. `put` and `remove` reject; `defineCollection` is
 *   synchronous and throws.
 * - The collection is unchanged afterwards: `read` of `news` returns what it
 *   returned before (compared by id, so record order does not matter) and
 *   `listCollections` still reports the declared `news` schema.
 * - A rejected mutation notifies no subscriber of `news`. Only `feed` does.
 * - Feeding one profile's `news` leaves another profile's `news` empty and
 *   read-only.
 * - An app cannot declare its own system source: `defineCollection` with
 *   `systemSource: true` over any other name throws `system_source_read_only`
 *   and creates nothing.
 */

const NEWS = "news";

/** At least 100 runs per property, as the spec requires. */
const NUM_RUNS = 100;

/** Asserts that a store call rejects with a `StoreError` coded `system_source_read_only`. */
async function expectReadOnlyRejection(call: () => Promise<unknown>): Promise<void> {
  const rejected = call();
  await expect(rejected).rejects.toBeInstanceOf(StoreError);
  await expect(rejected).rejects.toMatchObject({ code: "system_source_read_only" });
}

/** Asserts that `defineCollection` throws a `StoreError` coded `system_source_read_only`. */
function expectDefineRejected(store: DataStore, profileId: string, schema: CollectionSchema): void {
  let thrown: unknown;
  let didThrow = false;
  try {
    store.defineCollection(profileId, schema);
  } catch (error) {
    thrown = error;
    didThrow = true;
  }
  expect(didThrow).toBe(true);
  expect(thrown).toBeInstanceOf(StoreError);
  expect(thrown).toMatchObject({ code: "system_source_read_only" });
}

/** Subscribes a counting listener. Only a notification raises the count. */
function countNotifications(store: DataStore, profileId: string, collection: string): () => number {
  let calls = 0;
  store.subscribe(profileId, collection, () => {
    calls += 1;
  });
  return () => calls;
}

/**
 * Schemas an app might send to take over `news`: the declared one, the declared
 * one with the flag flipped, and others with empty and with arbitrary fields,
 * each with the flag both ways.
 */
function newsSchemaAttempts(otherFields: readonly string[]): CollectionSchema[] {
  const declaredFields = [...NEWS_COLLECTION.fields];
  return [
    { ...NEWS_COLLECTION, fields: declaredFields },
    { name: NEWS, fields: declaredFields, systemSource: false },
    { name: NEWS, fields: [], systemSource: true },
    { name: NEWS, fields: [], systemSource: false },
    { name: NEWS, fields: [...otherFields], systemSource: true },
    { name: NEWS, fields: [...otherFields], systemSource: false },
  ];
}

/** The same record with different content: one field is added, or flipped if already there. */
function tamper(record: StoreRecord): StoreRecord {
  return { ...record, tampered: record.tampered !== true };
}

/** Tries every kind of app mutation on `news` and expects each to be refused. */
async function attemptEveryMutation(
  store: DataStore,
  profileId: string,
  attempts: {
    readonly puts: readonly StoreRecord[];
    readonly removes: readonly string[];
    readonly defines: readonly CollectionSchema[];
  },
): Promise<void> {
  for (const record of attempts.puts) {
    await expectReadOnlyRejection(() => store.put(profileId, NEWS, record));
  }
  for (const id of attempts.removes) {
    await expectReadOnlyRejection(() => store.remove(profileId, NEWS, id));
  }
  for (const schema of attempts.defines) {
    expectDefineRejected(store, profileId, schema);
  }
}

describe.each(STORE_IMPLEMENTATIONS)("$name", (implementation) => {
  // Feature: clayos-foundation, Property 12: System-source collections reject app mutations
  // **Validates: Requirements 11.6, 11.13, 11.24**
  it("rejects every put, remove and defineCollection on an empty news and leaves it empty", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfileId, arbRecord, arbCollectionSchema, async (profileId, record, other) => {
        const { store } = await implementation.create();
        const notifications = countNotifications(store, profileId, NEWS);
        const collectionsBefore = store.listCollections(profileId);
        expect(collectionsBefore).toContainEqual(NEWS_COLLECTION);
        expect(await store.read(profileId, NEWS)).toStrictEqual([]);

        await attemptEveryMutation(store, profileId, {
          puts: [record],
          removes: [record.id],
          defines: newsSchemaAttempts(other.fields),
        });

        expect(await store.read(profileId, NEWS)).toStrictEqual([]);
        expect(store.listCollections(profileId)).toStrictEqual(collectionsBefore);
        expect(notifications()).toBe(0);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: clayos-foundation, Property 12: System-source collections reject app mutations
  // **Validates: Requirements 11.6, 11.13, 11.24**
  it("rejects every put, remove and defineCollection on news after a feed and leaves the fed records unchanged", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfileId,
        arbFeedRecords,
        arbRecord,
        arbCollectionSchema,
        async (profileId, fed, record, other) => {
          const { store, feed } = await implementation.create();
          const notifications = countNotifications(store, profileId, NEWS);

          await feed.feed(profileId, NEWS, fed);
          const notificationsAfterFeed = notifications();
          expect(notificationsAfterFeed).toBe(1);

          const before = sortById(await store.read(profileId, NEWS));
          expect(before).toStrictEqual(sortById(fed));
          const collectionsBefore = store.listCollections(profileId);

          await attemptEveryMutation(store, profileId, {
            // An unrelated record, each fed record again as it is, and each fed id with other content.
            puts: [record, ...fed, ...fed.map(tamper)],
            removes: [record.id, ...fed.map((fedRecord) => fedRecord.id)],
            defines: newsSchemaAttempts(other.fields),
          });

          expect(sortById(await store.read(profileId, NEWS))).toStrictEqual(before);
          expect(store.listCollections(profileId)).toStrictEqual(collectionsBefore);
          // Only the feed notified. No rejected mutation did.
          expect(notifications()).toBe(notificationsAfterFeed);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: clayos-foundation, Property 12: System-source collections reject app mutations
  // **Validates: Requirements 11.6, 11.13, 11.24**
  it("keeps another profile's news empty and read-only when one profile's news is fed", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfilePair, arbFeedRecords, arbRecord, async ([fedProfile, otherProfile], fed, record) => {
        const { store, feed } = await implementation.create();
        const otherNotifications = countNotifications(store, otherProfile, NEWS);

        await feed.feed(fedProfile, NEWS, fed);

        expect(await store.read(otherProfile, NEWS)).toStrictEqual([]);
        // `news` is declared in every Profile, so the other one refuses writes too.
        await expectReadOnlyRejection(() => store.put(otherProfile, NEWS, record));
        await expectReadOnlyRejection(() => store.remove(otherProfile, NEWS, record.id));

        expect(await store.read(otherProfile, NEWS)).toStrictEqual([]);
        expect(sortById(await store.read(fedProfile, NEWS))).toStrictEqual(sortById(fed));
        expect(otherNotifications()).toBe(0);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: clayos-foundation, Property 12: System-source collections reject app mutations
  // **Validates: Requirements 11.6, 11.13, 11.24**
  it("rejects an app declaring its own system source and does not create the collection", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfileId, arbCollectionSchema, arbRecord, async (profileId, schema, record) => {
        const { store, feed } = await implementation.create();
        const collectionsBefore = store.listCollections(profileId);

        expectDefineRejected(store, profileId, { ...schema, systemSource: true });

        expect(store.listCollections(profileId)).toStrictEqual(collectionsBefore);
        // Created neither as an app collection nor as a system source: it is still unknown.
        await expect(store.put(profileId, schema.name, record)).rejects.toMatchObject({ code: "unknown_collection" });
        await expect(store.remove(profileId, schema.name, record.id)).rejects.toMatchObject({
          code: "unknown_collection",
        });
        expect(await store.read(profileId, schema.name)).toStrictEqual([]);
        await expect(feed.feed(profileId, schema.name, [record])).rejects.toMatchObject({
          code: "unknown_collection",
        });

        // The refused attempt leaves the name free for an ordinary collection.
        store.defineCollection(profileId, schema);
        expect(store.listCollections(profileId)).toContainEqual(schema);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
