import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NEWS_COLLECTION } from "./bootstrap";
import { arbCollectionSchema, arbProfilePair, arbProfileId, arbRecord } from "./testing/arbitraries";
import { STORE_IMPLEMENTATIONS } from "./testing/implementations";
import { StoreError, type CollectionSchema, type DataStore } from "./types";

/**
 * Property 15: `defineCollection` / `listCollections` round-trip (task 7.11).
 *
 * Every property runs against both store implementations through
 * `STORE_IMPLEMENTATIONS`, with a fresh store per generated case. The first
 * property is the numbered one; the others pin down what "round-trip" has to
 * mean for the descriptor list: the system source stays listed, an equal
 * re-define adds nothing, a conflicting re-define changes nothing, definition
 * order is kept, profiles do not share schemas, and the store hands out copies.
 */

const RUNS = { numRuns: 100 } as const;

/** The descriptor `listCollections` reports for `news` in every Profile. */
function newsDescriptor(): CollectionSchema {
  return { name: NEWS_COLLECTION.name, fields: [...NEWS_COLLECTION.fields], systemSource: true };
}

/** A mutable deep copy, so a test can change what it hands to `defineCollection`. */
function copyOf(schema: CollectionSchema): CollectionSchema {
  return { name: schema.name, fields: [...schema.fields], systemSource: schema.systemSource };
}

/** What a call threw, or `undefined` when it returned. */
function thrownBy(call: () => void): unknown {
  try {
    call();
  } catch (error) {
    return error;
  }
  return undefined;
}

function sameFields(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((field, index) => field === b[index]);
}

/**
 * An original schema and a second one with the same name and different fields.
 * Two independent schemas are drawn and the second takes the first one's name,
 * so the pair differs in its field list (length, content or order).
 */
const arbSchemaAndConflict: fc.Arbitrary<[CollectionSchema, CollectionSchema]> = fc
  .tuple(arbCollectionSchema, arbCollectionSchema)
  .filter(([original, other]) => !sameFields(original.fields, other.fields))
  .map(([original, other]): [CollectionSchema, CollectionSchema] => [original, { ...other, name: original.name }]);

/** 0 to 6 schemas with distinct names, in definition order. */
const arbDistinctSchemas: fc.Arbitrary<CollectionSchema[]> = fc.uniqueArray(arbCollectionSchema, {
  selector: (schema) => schema.name,
  minLength: 0,
  maxLength: 6,
});

function define(store: DataStore, profileId: string, schemas: readonly CollectionSchema[]): void {
  for (const schema of schemas) store.defineCollection(profileId, copyOf(schema));
}

describe.each(STORE_IMPLEMENTATIONS)("$name", (implementation) => {
  // Feature: clayos-foundation, Property 15: defineCollection / listCollections round-trip
  // **Validates: Requirements 11.10, 11.11, 11.25**
  it("lists a descriptor equal to the schema after defineCollection, next to the news system source", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfileId, arbCollectionSchema, async (profileId, schema) => {
        const { store } = await implementation.create();

        store.defineCollection(profileId, copyOf(schema));

        const listed = store.listCollections(profileId);
        const found = listed.filter((descriptor) => descriptor.name === schema.name);
        expect(found).toHaveLength(1);
        expect(found[0]).toStrictEqual(schema);
        expect(found[0]?.systemSource).toBe(false);
        expect(found[0]?.fields).toStrictEqual(schema.fields);

        // `news` is listed too, as a system source, ahead of the app collection.
        expect(listed).toStrictEqual([newsDescriptor(), schema]);
      }),
      RUNS,
    );
  });

  // Feature: clayos-foundation, Property 15: defineCollection / listCollections round-trip
  // **Validates: Requirements 11.10, 11.11, 11.25**
  it("lists exactly one descriptor after the same schema is defined again", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfileId, arbCollectionSchema, fc.integer({ min: 1, max: 3 }), async (profileId, schema, extra) => {
        const { store } = await implementation.create();

        store.defineCollection(profileId, copyOf(schema));
        const afterFirst = store.listCollections(profileId);

        for (let time = 0; time < extra; time += 1) {
          expect(thrownBy(() => store.defineCollection(profileId, copyOf(schema)))).toBeUndefined();
        }

        const listed = store.listCollections(profileId);
        expect(listed).toStrictEqual(afterFirst);
        expect(listed.filter((descriptor) => descriptor.name === schema.name)).toStrictEqual([schema]);
      }),
      RUNS,
    );
  });

  // Feature: clayos-foundation, Property 15: defineCollection / listCollections round-trip
  // **Validates: Requirements 11.10, 11.11, 11.25**
  it("rejects a different schema for the same name with collection_conflict and keeps the original listed", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfileId, arbSchemaAndConflict, async (profileId, [original, conflicting]) => {
        const { store } = await implementation.create();
        store.defineCollection(profileId, copyOf(original));

        const error = thrownBy(() => store.defineCollection(profileId, copyOf(conflicting)));

        expect(error).toBeInstanceOf(StoreError);
        expect((error as StoreError).code).toBe("collection_conflict");
        expect(store.listCollections(profileId)).toStrictEqual([newsDescriptor(), original]);
      }),
      RUNS,
    );
  });

  // Feature: clayos-foundation, Property 15: defineCollection / listCollections round-trip
  // **Validates: Requirements 11.10, 11.11, 11.25**
  it("lists every distinct schema of a Profile in definition order, after the system sources", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfileId, arbDistinctSchemas, async (profileId, schemas) => {
        const { store } = await implementation.create();

        define(store, profileId, schemas);

        const expected = [newsDescriptor(), ...schemas];
        expect(store.listCollections(profileId)).toStrictEqual(expected);

        // Defining them all again changes neither the content nor the order.
        define(store, profileId, schemas);
        expect(store.listCollections(profileId)).toStrictEqual(expected);
      }),
      RUNS,
    );
  });

  // Feature: clayos-foundation, Property 15: defineCollection / listCollections round-trip
  // **Validates: Requirements 11.10, 11.11, 11.25**
  it("keeps the schemas of one Profile out of another Profile's list", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfilePair, arbSchemaAndConflict, async ([p, q], [schema, sameNameOtherSchema]) => {
        const { store } = await implementation.create();

        store.defineCollection(p, copyOf(schema));

        expect(store.listCollections(p)).toStrictEqual([newsDescriptor(), schema]);
        expect(store.listCollections(q)).toStrictEqual([newsDescriptor()]);

        // The same name can then mean something else in the other Profile, without a conflict.
        expect(thrownBy(() => store.defineCollection(q, copyOf(sameNameOtherSchema)))).toBeUndefined();
        expect(store.listCollections(q)).toStrictEqual([newsDescriptor(), sameNameOtherSchema]);
        expect(store.listCollections(p)).toStrictEqual([newsDescriptor(), schema]);
      }),
      RUNS,
    );
  });

  // Feature: clayos-foundation, Property 15: defineCollection / listCollections round-trip
  // **Validates: Requirements 11.10, 11.11, 11.25**
  it("lists copies: changing the defined schema or a returned descriptor does not change the next list", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfileId, arbCollectionSchema, arbRecord, async (profileId, schema, record) => {
        const { store } = await implementation.create();
        const expected = [newsDescriptor(), structuredClone(schema)];

        // Change the object that was passed to defineCollection, after the call.
        const input = copyOf(schema);
        store.defineCollection(profileId, input);
        input.fields.push("added-after-define");
        input.fields.reverse();
        input.name = `${input.name}-renamed`;
        input.systemSource = true;
        expect(store.listCollections(profileId)).toStrictEqual(expected);

        // Change everything about what listCollections returned, the array included.
        const returned = store.listCollections(profileId);
        for (const descriptor of returned) {
          descriptor.fields.push("added-to-returned");
          descriptor.fields.reverse();
          descriptor.name = `${descriptor.name}-renamed`;
          descriptor.systemSource = !descriptor.systemSource;
        }
        returned.reverse();
        returned.length = 0;
        expect(store.listCollections(profileId)).toStrictEqual(expected);

        // The store still holds the original schema: its name still works.
        await store.put(profileId, schema.name, record);
        expect(await store.read(profileId, schema.name)).toStrictEqual([record]);
      }),
      RUNS,
    );
  });

  // Feature: clayos-foundation, Property 15: defineCollection / listCollections round-trip
  // **Validates: Requirements 11.10, 11.11, 11.25**
  it("makes the defined collection usable: a record put into it reads back", async () => {
    await fc.assert(
      fc.asyncProperty(arbProfileId, arbCollectionSchema, arbRecord, async (profileId, schema, record) => {
        const { store } = await implementation.create();
        store.defineCollection(profileId, copyOf(schema));

        expect(await store.read(profileId, schema.name)).toStrictEqual([]);
        await store.put(profileId, schema.name, record);

        expect(await store.read(profileId, schema.name)).toStrictEqual([record]);
        expect(store.listCollections(profileId)).toStrictEqual([newsDescriptor(), schema]);
      }),
      RUNS,
    );
  });
});
