import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NEWS_COLLECTION } from "./bootstrap";
import {
  OP_PAIRS,
  OP_PROFILE_IDS,
  ModelStore,
  applyOps,
  arbCollectionSchema,
  arbFeedRecords,
  arbProfilePair,
  arbRecord,
  arbRecordId,
  arbStoreOps,
  sortById,
} from "./testing/arbitraries";
import { STORE_IMPLEMENTATIONS } from "./testing/implementations";
import { StoreError, type CollectionSchema, type DataStore, type StoreRecord } from "./types";

/**
 * Property 13 for both store implementations (Requirements 11.8, 11.3): what is
 * written in one Profile never shows up when another Profile is read, whatever
 * the ids contain. `arbProfilePair` often yields `a` and `a:b`, the pair a key
 * built as `profile + ":" + collection` would confuse, and record ids and
 * collection names carry `:` too.
 *
 * The cases, each over a fresh store:
 * - writes to one Profile leave the other one's Collection empty;
 * - two Profiles that hold the same ids keep their own values, and a `remove`
 *   in one never touches the other;
 * - a Collection defined in one Profile is not listed in, writable in, or
 *   readable as non-empty from another, and the same name can carry a different
 *   schema in each Profile;
 * - `feed` into one Profile's `news` stays out of the other's;
 * - one Profile's operations notify none of the other's subscribers;
 * - names built to join into the same naive key (`x:y:z:w`) stay apart;
 * - a stress run of mixed operations over Profiles `a`, `a:b` and `b` matches the
 *   reference model of each (Profile, Collection) pair exactly.
 */

/** The listed form of the system source every Profile has. */
const NEWS_DESCRIPTOR: CollectionSchema = {
  name: NEWS_COLLECTION.name,
  fields: [...NEWS_COLLECTION.fields],
  systemSource: NEWS_COLLECTION.systemSource,
};

/** Records with unique ids. */
const arbUniqueRecords: fc.Arbitrary<StoreRecord[]> = fc.uniqueArray(arbRecord, {
  selector: (record) => record.id,
  minLength: 0,
  maxLength: 6,
});

/** A record that says which Profile it was written in, so a leak is visible in a failure. */
function writtenIn(record: StoreRecord, id: string, profileId: string): StoreRecord {
  return { ...record, id, writtenIn: profileId };
}

/** The `StoreError` code a call rejected with, `"resolved"` if it did not reject. */
async function rejectionCode(call: Promise<unknown>): Promise<string> {
  try {
    await call;
    return "resolved";
  } catch (error) {
    return error instanceof StoreError ? error.code : `not a StoreError: ${String(error)}`;
  }
}

// ---------------------------------------------------------------------------
// Records present in one Profile, the other, or both, under the same ids
// ---------------------------------------------------------------------------

type Where = "both" | "p" | "q";
const arbWhere: fc.Arbitrary<Where> = fc.constantFrom("both", "p", "q");

interface Entry {
  readonly id: string;
  /** The record written in the first Profile of the pair. */
  readonly inP: StoreRecord;
  /** The record written in the second Profile of the pair. */
  readonly inQ: StoreRecord;
  readonly where: Where;
  /** Whether the first Profile removes this id at the end. */
  readonly removeFromP: boolean;
}

/** Entries with unique ids, so one id is held by one, the other or both Profiles with different values. */
const arbEntries: fc.Arbitrary<Entry[]> = fc.uniqueArray(
  fc.record({
    id: arbRecordId,
    inP: arbRecord,
    inQ: arbRecord,
    where: arbWhere,
    removeFromP: fc.boolean(),
  }),
  { selector: (entry) => entry.id, minLength: 0, maxLength: 6 },
);

function recordsInP(entries: readonly Entry[], p: string): StoreRecord[] {
  return entries.filter((entry) => entry.where !== "q").map((entry) => writtenIn(entry.inP, entry.id, p));
}

function recordsInQ(entries: readonly Entry[], q: string): StoreRecord[] {
  return entries.filter((entry) => entry.where !== "p").map((entry) => writtenIn(entry.inQ, entry.id, q));
}

/** Writes every entry into the Profiles that hold it, id by id, in the order `qFirst` picks. */
async function writeEntries(
  store: DataStore,
  [p, q]: readonly [string, string],
  collection: string,
  entries: readonly Entry[],
  qFirst: boolean,
): Promise<void> {
  for (const entry of entries) {
    const toP = entry.where !== "q" ? [{ profileId: p, record: writtenIn(entry.inP, entry.id, p) }] : [];
    const toQ = entry.where !== "p" ? [{ profileId: q, record: writtenIn(entry.inQ, entry.id, q) }] : [];
    for (const write of qFirst ? [...toQ, ...toP] : [...toP, ...toQ]) {
      await store.put(write.profileId, collection, write.record);
    }
  }
}

// ---------------------------------------------------------------------------
// Names that join into the same naive key
// ---------------------------------------------------------------------------

/** A short text over `a`, `b` and `:`, so segments collide and contain the separator. */
function colonText(minLength: number): fc.Arbitrary<string> {
  return fc.string({ unit: fc.constantFrom("a", "b", ":"), minLength, maxLength: 4 });
}

describe.each(STORE_IMPLEMENTATIONS)("$name", (implementation) => {
  // Feature: clayos-foundation, Property 13: Profiles are isolated
  // **Validates: Requirements 11.8, 11.3**
  it("reads nothing from a Collection of one Profile after records were written in the other", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfilePair,
        arbCollectionSchema,
        arbUniqueRecords,
        arbCollectionSchema,
        async ([p, q], schema, records, other) => {
          const { store } = await implementation.create();
          store.defineCollection(p, schema);
          store.defineCollection(q, schema);

          for (const record of records) await store.put(p, schema.name, record);

          // The writes happened, so the empty reads below are not vacuous.
          expect(sortById(await store.read(p, schema.name))).toStrictEqual(sortById(records));
          expect(await store.read(q, schema.name)).toStrictEqual([]);
          expect(await store.read(q, other.name)).toStrictEqual([]);
          expect(await store.read(q, NEWS_COLLECTION.name)).toStrictEqual([]);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 13: Profiles are isolated
  // **Validates: Requirements 11.8, 11.3**
  it("keeps each Profile's own value when both hold the same record id", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfilePair,
        arbCollectionSchema,
        arbEntries,
        fc.boolean(),
        async ([p, q], schema, entries, qFirst) => {
          const { store } = await implementation.create();
          store.defineCollection(p, schema);
          store.defineCollection(q, schema);

          await writeEntries(store, [p, q], schema.name, entries, qFirst);

          expect(sortById(await store.read(p, schema.name))).toStrictEqual(sortById(recordsInP(entries, p)));
          expect(sortById(await store.read(q, schema.name))).toStrictEqual(sortById(recordsInQ(entries, q)));
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 13: Profiles are isolated
  // **Validates: Requirements 11.8, 11.3**
  it("does not remove another Profile's record when a Profile removes the same id", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfilePair,
        arbCollectionSchema,
        arbEntries,
        fc.boolean(),
        async ([p, q], schema, entries, qFirst) => {
          const { store } = await implementation.create();
          store.defineCollection(p, schema);
          store.defineCollection(q, schema);
          await writeEntries(store, [p, q], schema.name, entries, qFirst);

          // The first Profile removes every id marked, including ids only the other one holds.
          for (const entry of entries) {
            if (entry.removeFromP) await store.remove(p, schema.name, entry.id);
          }

          const keptInP = entries
            .filter((entry) => entry.where !== "q" && !entry.removeFromP)
            .map((entry) => writtenIn(entry.inP, entry.id, p));
          expect(sortById(await store.read(p, schema.name))).toStrictEqual(sortById(keptInP));
          expect(sortById(await store.read(q, schema.name))).toStrictEqual(sortById(recordsInQ(entries, q)));
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 13: Profiles are isolated
  // **Validates: Requirements 11.8, 11.3**
  it("lists a Collection only in the Profile that defined it, even when both use the same name", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfilePair,
        arbCollectionSchema,
        arbCollectionSchema,
        fc.boolean(),
        fc.boolean(),
        async ([p, q], inP, otherSchema, sameName, qDefines) => {
          // With `sameName`, both Profiles use one name for different schemas: no conflict across Profiles.
          const inQ: CollectionSchema = sameName ? { ...otherSchema, name: inP.name } : otherSchema;
          const { store } = await implementation.create();

          store.defineCollection(p, inP);
          if (qDefines) store.defineCollection(q, inQ);

          expect(store.listCollections(p)).toStrictEqual([NEWS_DESCRIPTOR, inP]);
          expect(store.listCollections(q)).toStrictEqual(qDefines ? [NEWS_DESCRIPTOR, inQ] : [NEWS_DESCRIPTOR]);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 13: Profiles are isolated
  // **Validates: Requirements 11.8, 11.3**
  it("rejects put and remove on a Collection another Profile defined, as unknown_collection", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfilePair,
        arbCollectionSchema,
        arbRecord,
        async ([p, q], schema, record) => {
          const { store } = await implementation.create();
          store.defineCollection(p, schema);
          await store.put(p, schema.name, record);

          expect(await rejectionCode(store.put(q, schema.name, record))).toBe("unknown_collection");
          expect(await rejectionCode(store.remove(q, schema.name, record.id))).toBe("unknown_collection");

          // The rejected calls changed nothing in either Profile.
          expect(await store.read(q, schema.name)).toStrictEqual([]);
          expect(await store.read(p, schema.name)).toStrictEqual([record]);
          expect(store.listCollections(q)).toStrictEqual([NEWS_DESCRIPTOR]);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 13: Profiles are isolated
  // **Validates: Requirements 11.8, 11.3**
  it("keeps records fed into one Profile's news out of the other Profile's news", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfilePair,
        arbFeedRecords,
        arbFeedRecords,
        arbFeedRecords,
        async ([p, q], firstFeed, secondFeed, laterFeed) => {
          const { store, feed } = await implementation.create();
          const news = NEWS_COLLECTION.name;

          await feed.feed(p, news, firstFeed);
          expect(sortById(await store.read(p, news))).toStrictEqual(sortById(firstFeed));
          expect(await store.read(q, news)).toStrictEqual([]);

          await feed.feed(q, news, secondFeed);
          expect(sortById(await store.read(p, news))).toStrictEqual(sortById(firstFeed));
          expect(sortById(await store.read(q, news))).toStrictEqual(sortById(secondFeed));

          // Replacing one Profile's snapshot leaves the other one's alone.
          await feed.feed(p, news, laterFeed);
          expect(sortById(await store.read(p, news))).toStrictEqual(sortById(laterFeed));
          expect(sortById(await store.read(q, news))).toStrictEqual(sortById(secondFeed));
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 13: Profiles are isolated
  // **Validates: Requirements 11.8, 11.3**
  it("notifies the subscribers of a Profile only about that Profile's operations", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfilePair,
        arbCollectionSchema,
        arbUniqueRecords,
        arbUniqueRecords,
        arbFeedRecords,
        arbFeedRecords,
        async ([p, q], schema, recordsP, recordsQ, feedP, feedQ) => {
          const { store, feed } = await implementation.create();
          store.defineCollection(p, schema);
          store.defineCollection(q, schema);

          const calls = { pApp: 0, qApp: 0, pNews: 0, qNews: 0 };
          store.subscribe(p, schema.name, () => {
            calls.pApp += 1;
          });
          store.subscribe(q, schema.name, () => {
            calls.qApp += 1;
          });
          store.subscribe(p, NEWS_COLLECTION.name, () => {
            calls.pNews += 1;
          });
          store.subscribe(q, NEWS_COLLECTION.name, () => {
            calls.qNews += 1;
          });

          /** Puts every record, then removes every one: two notifications per record. */
          async function churn(profileId: string, records: readonly StoreRecord[]): Promise<void> {
            for (const record of records) await store.put(profileId, schema.name, record);
            for (const record of records) await store.remove(profileId, schema.name, record.id);
          }

          await churn(p, recordsP);
          expect(calls).toStrictEqual({ pApp: 2 * recordsP.length, qApp: 0, pNews: 0, qNews: 0 });

          await churn(q, recordsQ);
          expect(calls).toStrictEqual({ pApp: 2 * recordsP.length, qApp: 2 * recordsQ.length, pNews: 0, qNews: 0 });

          await feed.feed(p, NEWS_COLLECTION.name, feedP);
          expect(calls).toStrictEqual({ pApp: 2 * recordsP.length, qApp: 2 * recordsQ.length, pNews: 1, qNews: 0 });

          await feed.feed(q, NEWS_COLLECTION.name, feedQ);
          expect(calls).toStrictEqual({ pApp: 2 * recordsP.length, qApp: 2 * recordsQ.length, pNews: 1, qNews: 1 });
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 13: Profiles are isolated
  // **Validates: Requirements 11.8, 11.3**
  it("keeps apart Profiles, Collections and ids that join into the same key when written with ':'", async () => {
    await fc.assert(
      fc.asyncProperty(
        colonText(1),
        colonText(1),
        colonText(1),
        colonText(0),
        async (x, y, z, w) => {
          // The slots `x` / `y:z` / `w`, `x` / `y` / `z:w` and `x:y` / `z` / `w` all join into the key `x:y:z:w`.
          const profileX = x;
          const profileXY = `${x}:${y}`;
          const collectionYZ = `${y}:${z}`;
          const collectionY = y;
          const collectionZ = z;
          const slots = [
            { profileId: profileX, collection: collectionYZ, record: { id: w, slot: "x/y:z/w" } },
            { profileId: profileX, collection: collectionY, record: { id: `${z}:${w}`, slot: "x/y/z:w" } },
            { profileId: profileXY, collection: collectionZ, record: { id: w, slot: "x:y/z/w" } },
          ];

          const { store } = await implementation.create();
          // Every Collection exists in both Profiles, so an empty read is a real answer.
          for (const profileId of [profileX, profileXY]) {
            for (const collection of [collectionYZ, collectionY, collectionZ]) {
              store.defineCollection(profileId, { name: collection, fields: ["slot"], systemSource: false });
            }
          }
          for (const slot of slots) await store.put(slot.profileId, slot.collection, slot.record);

          for (const profileId of [profileX, profileXY]) {
            for (const collection of [collectionYZ, collectionY, collectionZ]) {
              const expected = slots
                .filter((slot) => slot.profileId === profileId && slot.collection === collection)
                .map((slot) => slot.record);
              expect(sortById(await store.read(profileId, collection))).toStrictEqual(sortById(expected));
            }
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 13: Profiles are isolated
  // **Validates: Requirements 11.8, 11.3**
  it("matches a per-Profile reference model after mixed operations over Profiles a, a:b and b", async () => {
    await fc.assert(
      fc.asyncProperty(arbStoreOps, async (ops) => {
        const { store } = await implementation.create();
        const model = new ModelStore().applyAll(ops);

        const report = await applyOps(store, ops);
        expect(report.failed).toBe(0);

        for (const pair of OP_PAIRS) {
          expect(sortById(await store.read(pair.profileId, pair.collection))).toStrictEqual(
            sortById(model.read(pair.profileId, pair.collection)),
          );
        }

        // A Profile lists `news` and the Collections the operations touched in that Profile, nothing else.
        for (const profileId of OP_PROFILE_IDS) {
          const touched = new Set(ops.filter((op) => op.profileId === profileId).map((op) => op.collection));
          const listed = store.listCollections(profileId).map((schema) => schema.name);
          expect([...listed].sort()).toStrictEqual([NEWS_COLLECTION.name, ...touched].sort());
        }
      }),
      { numRuns: 100 },
    );
  });
});
