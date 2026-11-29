import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  arbCollectionSchema,
  arbFeedRecords,
  arbProfileId,
  arbRecord,
  sortById,
} from "./testing/arbitraries";
import { STORE_IMPLEMENTATIONS } from "./testing/implementations";
import type { StoreRecord } from "./types";

/**
 * Property 11 for both store implementations (Requirement 11.25): what a caller
 * writes with `put` is what a later `read` of the same Profile and Collection
 * returns, and the store never shares an object with the caller.
 *
 * Every generated case builds a fresh store, so no case sees another's state.
 */

const MARKER = "scribbled";

/** The record in `records` with this id, or `undefined`. */
function findById(records: readonly StoreRecord[], id: string): StoreRecord | undefined {
  return records.find((record) => record.id === id);
}

/**
 * Changes a JSON value in place, at every depth: each primitive field is
 * overwritten, each object gets an extra key and each array an extra element.
 * Used to check that an object a store handed out, or took in, is not shared.
 */
function scribble(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) scribble(item);
    value.push(MARKER);
    return;
  }
  if (typeof value === "object" && value !== null) {
    const object = value as Record<string, unknown>;
    for (const key of Object.keys(object)) {
      if (typeof object[key] === "object" && object[key] !== null) scribble(object[key]);
      else object[key] = MARKER;
    }
    object[`${MARKER}-key`] = MARKER;
  }
}

describe.each(STORE_IMPLEMENTATIONS)("$name", (implementation) => {
  // Feature: clayos-foundation, Property 11: Store write/read round-trip
  // **Validates: Requirements 11.5, 11.1, 11.7, 11.25**
  it("returns a record equal to the one written, on a read of the same Profile and Collection", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfileId, arbCollectionSchema, arbRecord, async (profileId, schema, record) => {
        const { store } = await implementation.create();
        store.defineCollection(profileId, schema);

        await store.put(profileId, schema.name, record);
        const records = await store.read(profileId, schema.name);

        expect(records).toHaveLength(1);
        expect(findById(records, record.id)).toStrictEqual(record);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 11: Store write/read round-trip
  // **Validates: Requirements 11.5, 11.1, 11.7, 11.25**
  it("replaces the record with the same id on a second put and keeps every other record", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfileId,
        arbCollectionSchema,
        arbRecord,
        arbRecord,
        fc.uniqueArray(arbRecord, { selector: (record) => record.id, maxLength: 4 }),
        async (profileId, schema, first, second, others) => {
          const siblings = others.filter((record) => record.id !== first.id);
          const replacement: StoreRecord = { ...second, id: first.id };
          const { store } = await implementation.create();
          store.defineCollection(profileId, schema);

          for (const sibling of siblings) await store.put(profileId, schema.name, sibling);
          await store.put(profileId, schema.name, first);
          await store.put(profileId, schema.name, replacement);
          const records = await store.read(profileId, schema.name);

          expect(records.filter((record) => record.id === first.id)).toStrictEqual([replacement]);
          expect(sortById(records)).toStrictEqual(sortById([...siblings, replacement]));
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 11: Store write/read round-trip
  // **Validates: Requirements 11.5, 11.1, 11.7, 11.25**
  it("returns copies: changing a record or the list a read returned does not change a later read", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfileId, arbCollectionSchema, arbRecord, async (profileId, schema, record) => {
        const { store } = await implementation.create();
        store.defineCollection(profileId, schema);
        await store.put(profileId, schema.name, record);

        const returned = await store.read(profileId, schema.name);
        for (const item of returned) scribble(item);
        returned.push({ id: `${MARKER}-record` });
        // The change really happened, so the check below is not vacuous.
        expect(findById(returned, record.id)).not.toStrictEqual(record);
        returned.length = 0;

        const again = await store.read(profileId, schema.name);
        expect(again).toStrictEqual([record]);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 11: Store write/read round-trip
  // **Validates: Requirements 11.5, 11.1, 11.7, 11.25**
  it("stores a copy: changing the written record afterwards, at any depth, does not change the stored one", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfileId,
        arbCollectionSchema,
        arbRecord,
        fc.boolean(),
        async (profileId, schema, record, changeBeforeSettled) => {
          // Change a clone, never the generated value: fast-check reuses it when it shrinks.
          const written = structuredClone(record);
          const { store } = await implementation.create();
          store.defineCollection(profileId, schema);

          const pending = store.put(profileId, schema.name, written);
          if (changeBeforeSettled) scribble(written);
          await pending;
          if (!changeBeforeSettled) scribble(written);

          expect(await store.read(profileId, schema.name)).toStrictEqual([record]);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 11: Store write/read round-trip
  // **Validates: Requirements 11.5, 11.1, 11.7, 11.25**
  it("returns every record fed into the news system source on a read through the store face", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfileId, arbFeedRecords, async (profileId, records) => {
        const { store, feed } = await implementation.create();

        await feed.feed(profileId, "news", records);
        const read = await store.read(profileId, "news");

        expect(read).toHaveLength(records.length);
        for (const record of records) expect(findById(read, record.id)).toStrictEqual(record);
      }),
      { numRuns: 100 },
    );
  });
});
