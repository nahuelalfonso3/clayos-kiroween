import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  arbCollectionName,
  arbCollectionSchema,
  arbFeedRecords,
  arbProfileId,
  arbProfilePair,
  arbRecord,
  sortById,
} from "./testing/arbitraries";
import { STORE_IMPLEMENTATIONS } from "./testing/implementations";
import { StoreError, type DataStore, type StoreErrorCode, type StoreListener, type StoreRecord } from "./types";

/**
 * Property 19: feed replaces records and notifies subscribers.
 *
 * Every test runs against both store implementations (`STORE_IMPLEMENTATIONS`),
 * with a fresh store per generated case. `news` is the declared system source,
 * `feed` is the privileged `SystemSourceFeed` face and `store` is the app-facing
 * `DataStore` face that reads and subscribes.
 *
 * What is checked, for any profile id and any records with unique ids:
 * - After `feed(profileId, "news", records)`, `read` returns exactly the fed
 *   records (compared with `sortById`, so record order does not matter).
 * - A later feed REPLACES the earlier one: records only in the old feed are gone,
 *   ids in both take the new content, and an empty feed clears `news`.
 * - Every listener of that `(profile, news)` pair is called exactly once per feed
 *   call (an empty or unchanged snapshot included), in registration order, with
 *   the collection name.
 * - No other pair is notified (another profile's `news`, including a profile id
 *   that is a `:`-prefix of this one, or another collection in the same profile)
 *   and their data is untouched.
 * - Fed records are copies: changing the input list or its records, before or
 *   after the feed settles, or changing what `read` returned, changes nothing
 *   stored.
 * - Duplicate ids in one feed keep the last occurrence, one record per id.
 * - A feed into a collection that is not a declared system source rejects
 *   `unknown_collection`; an invalid record rejects `invalid_input`. Either one
 *   changes nothing and notifies nobody.
 * - A listener that throws, or returns a rejected promise, stops neither the
 *   feed nor the other listeners.
 * - Apps cannot feed: the `store` face has no `feed`.
 */

const NEWS = "news";

/** At least 100 runs per property, as the spec requires. */
const NUM_RUNS = 100;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** What a subscribed listener has seen. */
interface Probe {
  /** The collection name each call received, in call order. */
  readonly received: readonly string[];
  count(): number;
}

/** Subscribes a counting listener to one pair. `onCall` runs on every call. */
function probe(store: DataStore, profileId: string, collection: string, onCall: () => void = () => {}): Probe {
  const received: string[] = [];
  store.subscribe(profileId, collection, (name) => {
    received.push(name);
    onCall();
  });
  return { received, count: () => received.length };
}

/** Asserts that a store call rejects with a `StoreError` carrying `code`. */
async function expectRejection(call: () => Promise<unknown>, code: StoreErrorCode): Promise<void> {
  const rejected = call();
  await expect(rejected).rejects.toBeInstanceOf(StoreError);
  await expect(rejected).rejects.toMatchObject({ code });
}

/**
 * Changes a value in place, all the way down: every primitive becomes a string,
 * every array and object gets one more entry. Nothing it reaches can still equal
 * what it was.
 */
function scribble(value: object): void {
  const container = value as Record<string, unknown>;
  for (const key of Object.keys(container)) {
    const child = container[key];
    if (typeof child === "object" && child !== null) scribble(child);
    else container[key] = "scribbled";
  }
  if (Array.isArray(value)) value.push("scribbled");
  else container.scribbled = true;
}

/** The records a feed must leave behind: one per id, the last occurrence's content. */
function lastWins(records: readonly StoreRecord[]): StoreRecord[] {
  const byId = new Map<string, StoreRecord>();
  for (const record of records) byId.set(record.id, record);
  return [...byId.values()];
}

/** The ids of a list, as a set. */
function idsOf(records: readonly StoreRecord[]): Set<string> {
  return new Set(records.map((record) => record.id));
}

/**
 * A second feed that overlaps the first on purpose: some of the first feed's ids
 * come back with new content (`keep[i]` picks record `i`, `rewrites[i]` supplies
 * the content), next to `extras` that are new. Ids stay unique.
 */
function deriveSecondFeed(
  first: readonly StoreRecord[],
  extras: readonly StoreRecord[],
  keep: readonly boolean[],
  rewrites: readonly StoreRecord[],
): StoreRecord[] {
  const overlap = first.flatMap((record, index): StoreRecord[] => {
    if (keep[index] !== true) return [];
    const rewritten: StoreRecord = { ...rewrites[index], id: record.id };
    return [rewritten];
  });
  const taken = idsOf(overlap);
  return [...extras.filter((record) => !taken.has(record.id)), ...overlap];
}

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

/**
 * One to three feed lists, one per consecutive `feed` call. Sometimes the last
 * list is a copy of the one before it, so an unchanged snapshot is fed too.
 */
const arbFeedSequence: fc.Arbitrary<StoreRecord[][]> = fc
  .tuple(fc.array(arbFeedRecords, { minLength: 1, maxLength: 3 }), fc.boolean())
  .map(([feeds, repeatLast]) => {
    const previous = feeds[feeds.length - 2];
    if (!repeatLast || previous === undefined) return feeds;
    return [...feeds.slice(0, -1), structuredClone(previous)];
  });

/**
 * A list that is NOT unique by id: records from `fc.array(arbRecord)`, with up to
 * four extra records inserted that reuse the id of a record already in the list,
 * each with its own content, so repeated ids are certain whenever the list has
 * records and extras.
 */
const arbListWithDuplicates: fc.Arbitrary<StoreRecord[]> = fc
  .tuple(
    fc.array(arbRecord, { maxLength: 8 }),
    fc.array(fc.tuple(fc.nat(), fc.nat(), arbRecord), { maxLength: 4 }),
  )
  .map(([base, repeats]) => {
    const list = [...base];
    for (const [from, at, content] of repeats) {
      const source = list[from % Math.max(list.length, 1)];
      if (source === undefined) continue;
      const repeated: StoreRecord = { ...content, id: source.id };
      list.splice(at % (list.length + 1), 0, repeated);
    }
    return list;
  });

/**
 * A record the stores must refuse: no `id`, an `id` that is not a string, or a
 * field that is not JSON. Cast, because the type system rightly forbids them.
 */
const arbInvalidRecord: fc.Arbitrary<StoreRecord> = fc
  .oneof(
    fc.dictionary(fc.constantFrom("title", "summary", "url"), fc.string(), { maxKeys: 3 }),
    fc.record({
      id: fc.oneof(
        fc.integer(),
        fc.boolean(),
        fc.constant(null),
        fc.constant(undefined),
        fc.array(fc.string(), { maxLength: 2 }),
      ),
      title: fc.string(),
    }),
    fc.record({
      id: fc.string(),
      value: fc.constantFrom(undefined, Number.NaN, Number.POSITIVE_INFINITY),
    }),
  )
  .map((record) => record as unknown as StoreRecord);

/** What a listener does when it is called. */
type ListenerKind = "counts" | "throws" | "rejects";

/** A listener of the given kind. Each one reports its call first, then misbehaves or not. */
function listenerOf(kind: ListenerKind, onCall: () => void): StoreListener {
  if (kind === "throws") {
    return () => {
      onCall();
      throw new Error("listener failed");
    };
  }
  if (kind === "rejects") {
    return async () => {
      onCall();
      throw new Error("listener failed");
    };
  }
  return () => {
    onCall();
  };
}

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

describe.each(STORE_IMPLEMENTATIONS)("$name", (implementation) => {
  // Feature: clayos-foundation, Property 19: Feed replaces records and notifies subscribers
  // **Validates: Requirements 11.20, 11.23, 11.25**
  it("returns exactly the fed records and notifies every listener of the pair once per feed, in registration order", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfileId,
        arbFeedSequence,
        fc.integer({ min: 1, max: 3 }),
        async (profileId, feeds, listenerCount) => {
          const { store, feed } = await implementation.create();
          const order: number[] = [];
          const probes = Array.from({ length: listenerCount }, (_, index) =>
            probe(store, profileId, NEWS, () => {
              order.push(index);
            }),
          );
          const registrationOrder = Array.from({ length: listenerCount }, (_, index) => index);

          for (const [feedIndex, records] of feeds.entries()) {
            await feed.feed(profileId, NEWS, records);

            expect(sortById(await store.read(profileId, NEWS))).toStrictEqual(sortById(records));
            for (const listener of probes) {
              expect(listener.count()).toBe(feedIndex + 1);
              expect(listener.received).toStrictEqual(Array<string>(feedIndex + 1).fill(NEWS));
            }
            // This feed called every listener once, in the order they subscribed.
            expect(order.slice(feedIndex * listenerCount)).toStrictEqual(registrationOrder);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: clayos-foundation, Property 19: Feed replaces records and notifies subscribers
  // **Validates: Requirements 11.20, 11.23, 11.25**
  it("replaces the earlier feed: old-only records go, shared ids take the new content", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfileId,
        arbFeedRecords,
        arbFeedRecords,
        fc.array(fc.boolean(), { maxLength: 8 }),
        fc.array(arbRecord, { maxLength: 8 }),
        async (profileId, first, extras, keep, rewrites) => {
          const second = deriveSecondFeed(first, extras, keep, rewrites);
          const { store, feed } = await implementation.create();
          const listener = probe(store, profileId, NEWS);

          await feed.feed(profileId, NEWS, first);
          expect(sortById(await store.read(profileId, NEWS))).toStrictEqual(sortById(first));

          await feed.feed(profileId, NEWS, second);
          const after = await store.read(profileId, NEWS);

          expect(sortById(after)).toStrictEqual(sortById(second));
          const secondIds = idsOf(second);
          for (const old of first) {
            if (!secondIds.has(old.id)) expect(after.some((record) => record.id === old.id)).toBe(false);
          }
          expect(listener.count()).toBe(2);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: clayos-foundation, Property 19: Feed replaces records and notifies subscribers
  // **Validates: Requirements 11.20, 11.23, 11.25**
  it("clears news on an empty feed and still notifies", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfileId, arbFeedRecords, async (profileId, first) => {
        const { store, feed } = await implementation.create();
        const listener = probe(store, profileId, NEWS);

        await feed.feed(profileId, NEWS, first);
        await feed.feed(profileId, NEWS, []);

        expect(await store.read(profileId, NEWS)).toStrictEqual([]);
        expect(listener.count()).toBe(2);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: clayos-foundation, Property 19: Feed replaces records and notifies subscribers
  // **Validates: Requirements 11.20, 11.23, 11.25**
  it("notifies no listener of another pair and leaves the other pairs' data untouched", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfilePair,
        arbFeedSequence,
        arbFeedRecords,
        arbCollectionSchema,
        arbRecord,
        async ([fedProfile, otherProfile], feeds, otherNews, schema, appRecord) => {
          const { store, feed } = await implementation.create();
          // Data that must survive: an app record in the fed profile, and the other profile's `news`.
          store.defineCollection(fedProfile, schema);
          await store.put(fedProfile, schema.name, appRecord);
          await feed.feed(otherProfile, NEWS, otherNews);

          const target = probe(store, fedProfile, NEWS);
          const bystanders = [
            probe(store, otherProfile, NEWS),
            probe(store, fedProfile, schema.name),
            probe(store, otherProfile, schema.name),
          ];

          for (const records of feeds) await feed.feed(fedProfile, NEWS, records);

          expect(target.count()).toBe(feeds.length);
          for (const bystander of bystanders) expect(bystander.count()).toBe(0);

          expect(sortById(await store.read(fedProfile, NEWS))).toStrictEqual(
            sortById(feeds[feeds.length - 1] ?? []),
          );
          expect(sortById(await store.read(otherProfile, NEWS))).toStrictEqual(sortById(otherNews));
          expect(await store.read(fedProfile, schema.name)).toStrictEqual([appRecord]);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: clayos-foundation, Property 19: Feed replaces records and notifies subscribers
  // **Validates: Requirements 11.20, 11.23, 11.25**
  it("stores copies: changing the input or what read returned changes nothing stored", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfileId,
        arbFeedRecords,
        fc.boolean(),
        async (profileId, records, changeBeforeSettled) => {
          const { store, feed } = await implementation.create();
          const input = structuredClone(records);
          const changeInput = (): void => {
            scribble(input);
            input.length = 0;
          };

          // Either right after the call, before it settles, or after it settled.
          const pending = feed.feed(profileId, NEWS, input);
          if (changeBeforeSettled) changeInput();
          await pending;
          if (!changeBeforeSettled) changeInput();

          const returned = await store.read(profileId, NEWS);
          expect(sortById(returned)).toStrictEqual(sortById(records));

          scribble(returned);
          returned.length = 0;
          expect(sortById(await store.read(profileId, NEWS))).toStrictEqual(sortById(records));
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: clayos-foundation, Property 19: Feed replaces records and notifies subscribers
  // **Validates: Requirements 11.20, 11.23, 11.25**
  it("keeps the last occurrence and one record per id when a feed repeats an id", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfileId, arbListWithDuplicates, async (profileId, records) => {
        const { store, feed } = await implementation.create();
        const listener = probe(store, profileId, NEWS);

        await feed.feed(profileId, NEWS, records);

        const read = await store.read(profileId, NEWS);
        const expected = lastWins(records);
        expect(sortById(read)).toStrictEqual(sortById(expected));
        expect(read).toHaveLength(idsOf(records).size);
        expect(listener.count()).toBe(1);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: clayos-foundation, Property 19: Feed replaces records and notifies subscribers
  // **Validates: Requirements 11.20, 11.23, 11.25**
  it("rejects a feed into a collection that is not a declared system source and changes nothing", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfileId,
        fc.tuple(arbCollectionSchema, arbCollectionName).filter(([schema, name]) => schema.name !== name),
        arbFeedRecords,
        arbFeedRecords,
        arbRecord,
        async (profileId, [schema, undefinedName], seed, records, appRecord) => {
          const { store, feed } = await implementation.create();
          store.defineCollection(profileId, schema);
          await store.put(profileId, schema.name, appRecord);
          await feed.feed(profileId, NEWS, seed);

          const probes = [
            probe(store, profileId, NEWS),
            probe(store, profileId, schema.name),
            probe(store, profileId, undefinedName),
          ];
          const collectionsBefore = store.listCollections(profileId);

          // An ordinary app collection, and a name nobody defined.
          await expectRejection(() => feed.feed(profileId, schema.name, records), "unknown_collection");
          await expectRejection(() => feed.feed(profileId, undefinedName, records), "unknown_collection");

          expect(await store.read(profileId, schema.name)).toStrictEqual([appRecord]);
          expect(await store.read(profileId, undefinedName)).toStrictEqual([]);
          expect(sortById(await store.read(profileId, NEWS))).toStrictEqual(sortById(seed));
          expect(store.listCollections(profileId)).toStrictEqual(collectionsBefore);
          for (const listener of probes) expect(listener.count()).toBe(0);

          // The refused name was not created as a side effect.
          await expectRejection(() => store.put(profileId, undefinedName, appRecord), "unknown_collection");
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: clayos-foundation, Property 19: Feed replaces records and notifies subscribers
  // **Validates: Requirements 11.20, 11.23, 11.25**
  it("rejects a feed with an invalid record as invalid_input, keeps the previous snapshot and notifies nobody", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfileId,
        arbFeedRecords,
        arbFeedRecords,
        arbInvalidRecord,
        fc.nat(),
        async (profileId, previous, good, invalid, position) => {
          const { store, feed } = await implementation.create();
          await feed.feed(profileId, NEWS, previous);
          const listener = probe(store, profileId, NEWS);

          // Valid records on both sides of the bad one, so a store that writes as it goes is caught.
          const list = [...good];
          list.splice(position % (list.length + 1), 0, invalid);

          await expectRejection(() => feed.feed(profileId, NEWS, list), "invalid_input");

          expect(sortById(await store.read(profileId, NEWS))).toStrictEqual(sortById(previous));
          expect(listener.count()).toBe(0);

          // The failed feed leaves the store usable: a valid one goes through and notifies once.
          await feed.feed(profileId, NEWS, good);
          expect(sortById(await store.read(profileId, NEWS))).toStrictEqual(sortById(good));
          expect(listener.count()).toBe(1);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: clayos-foundation, Property 19: Feed replaces records and notifies subscribers
  // **Validates: Requirements 11.20, 11.23, 11.25**
  it("succeeds and still calls the other listeners when a listener throws or rejects", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfileId,
        fc.array(fc.constantFrom<ListenerKind>("counts", "throws", "rejects"), { minLength: 1, maxLength: 5 }),
        arbFeedSequence,
        async (profileId, kinds, feeds) => {
          const { store, feed } = await implementation.create();
          const order: number[] = [];
          for (const [index, kind] of kinds.entries()) {
            store.subscribe(
              profileId,
              NEWS,
              listenerOf(kind, () => {
                order.push(index);
              }),
            );
          }
          const registrationOrder = kinds.map((_, index) => index);

          for (const [feedIndex, records] of feeds.entries()) {
            await expect(feed.feed(profileId, NEWS, records)).resolves.toBeUndefined();

            expect(sortById(await store.read(profileId, NEWS))).toStrictEqual(sortById(records));
            // Every listener ran, the failing ones included, in the order they subscribed.
            expect(order.slice(feedIndex * kinds.length)).toStrictEqual(registrationOrder);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: clayos-foundation, Property 19: Feed replaces records and notifies subscribers
  // **Validates: Requirements 11.20, 11.23, 11.25**
  it("gives apps no way to feed: the app-facing store has no feed", async () => {
    const { store } = await implementation.create();
    expect("feed" in store).toBe(false);
  });
});
