import fc from "fast-check";
import { BLOCK_TYPES, KIT_TYPES } from "../kit-types";
import type { AppGenome, Block } from "../schema";

/**
 * fast-check arbitraries for the app genome (format 1).
 *
 * Every value these produce is valid under `AppGenomeSchema` and survives
 * `JSON.parse(JSON.stringify(value))` unchanged, so property tests can use them
 * for both the round trip (Property 1) and the "valid input" side of the
 * rejection properties (2, 3, 4, 5).
 *
 * Three details keep that promise:
 *
 * - `reads`, `writes` and `end` use Zod's `exactOptional()`, so a generated
 *   genome leaves those keys out when absent. It never sets them to `undefined`.
 * - `props` values are JSON, with `-0` normalized to `0` (JSON writes `-0` as
 *   `0`) and `__proto__` keys removed (Zod drops them silently, so they would not
 *   come back after parsing).
 * - `born` comes from a bounded, valid date and is written with `toISOString()`,
 *   which is what `z.iso.datetime()` accepts. No clock is read.
 * - Objects are ordinary objects (`noNullPrototype`), like the ones `JSON.parse`
 *   returns, so a strict deep-equality check against a round-tripped copy holds.
 *
 * This is test support: nothing outside `*.test.ts` files imports it.
 */

/** Earliest and latest `born`. Explicit bounds keep every year at four digits. */
const BORN_MIN = new Date("2020-01-01T00:00:00.000Z");
const BORN_MAX = new Date("2035-12-31T23:59:59.999Z");

/** A JSON value, spelled out so it matches the type the schema infers for `props` values. */
type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/**
 * Rebuilds a JSON value so it equals its own `JSON.parse(JSON.stringify(...))`
 * copy and keeps every key through the schema's `z.record`.
 *
 * fast-check types object values as possibly `undefined`; it never generates
 * one, and `JSON` has no `undefined`, so such an entry is skipped.
 */
function toPortableJson(value: fc.JsonValue): Json {
  if (Array.isArray(value)) return value.map(toPortableJson);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).flatMap(([key, child]) =>
        key === "__proto__" || child === undefined ? [] : [[key, toPortableJson(child)] as const],
      ),
    );
  }
  if (typeof value === "number" && Object.is(value, -0)) return 0;
  return value;
}

/** A JSON value small enough to keep 12 blocks cheap to generate. */
const arbJsonValue: fc.Arbitrary<Json> = fc.jsonValue({ maxDepth: 2 }).map(toPortableJson);

/** A props key. Any string works except `__proto__`, which Zod drops. */
const arbPropKey: fc.Arbitrary<string> = fc.string().filter((key) => key !== "__proto__");

/** A block's `props`: a free-form record of JSON values. */
export const arbProps: fc.Arbitrary<Record<string, Json>> = fc.dictionary(
  arbPropKey,
  arbJsonValue,
  { maxKeys: 4, noNullPrototype: true },
);

/** A collection name for `reads` / `writes`. The schema requires it to be non-empty. */
const arbCollectionName: fc.Arbitrary<string> = fc.string({ minLength: 1 });

/**
 * The fields every block has. `reads` and `writes` are each present or absent,
 * never `undefined`.
 */
const arbBlockFields = fc.record(
  {
    id: fc.string(),
    props: arbProps,
    reads: arbCollectionName,
    writes: arbCollectionName,
  },
  { requiredKeys: ["id", "props"], noNullPrototype: true },
);

/** A block of one of the eight kit types. It never carries `piece`. */
export const arbKitBlock: fc.Arbitrary<Block> = fc
  .tuple(fc.constantFrom(...KIT_TYPES), arbBlockFields)
  .map(([type, fields]) => ({ ...fields, type }));

/** A `custom` block. It always carries a non-empty `piece` reference. */
export const arbCustomBlock: fc.Arbitrary<Block> = fc
  .tuple(fc.string({ minLength: 1 }), arbBlockFields)
  .map(([piece, fields]) => ({ ...fields, type: "custom" as const, piece }));

/**
 * A block of any of the nine allowed types. Custom blocks make up a quarter of
 * the draws, so they show up in most genomes without crowding out the eight kit
 * types.
 */
export const arbBlock: fc.Arbitrary<Block> = fc.oneof(
  { weight: 3, arbitrary: arbKitBlock },
  { weight: 1, arbitrary: arbCustomBlock },
);

/** A valid `end` condition. */
const arbEnd = fc.record(
  { when: fc.string(), message: fc.string() },
  { noNullPrototype: true },
);

/** A valid app genome: 1 to 12 blocks, 0 to 2 parents, `end` and the bindings sometimes absent. */
export const arbAppGenome: fc.Arbitrary<AppGenome> = fc.record(
  {
    format: fc.constant(1 as const),
    id: fc.string(),
    species: fc.string(),
    gen: fc.integer({ min: 1, max: 1000 }),
    parents: fc.array(fc.string(), { minLength: 0, maxLength: 2 }),
    born: fc
      .date({ min: BORN_MIN, max: BORN_MAX, noInvalidDate: true })
      .map((date) => date.toISOString()),
    request: fc.string(),
    purpose: fc.string(),
    environments: fc.array(
      fc.oneof(fc.constantFrom("any", "morning", "study", "night"), fc.string()),
      { maxLength: 4 },
    ),
    blocks: fc.array(arbBlock, { minLength: 1, maxLength: 12 }),
    end: arbEnd,
    locked: fc.array(fc.string(), { maxLength: 4 }),
    hypothesis: fc.oneof(fc.string(), fc.constant(null)),
  },
  {
    requiredKeys: [
      "format",
      "id",
      "species",
      "gen",
      "parents",
      "born",
      "request",
      "purpose",
      "environments",
      "blocks",
      "locked",
      "hypothesis",
    ],
    noNullPrototype: true,
  },
);

/**
 * Any string that is not one of the nine allowed block types: `fc.string()` minus
 * the eight kit types and `custom`.
 */
export const arbNonKitType: fc.Arbitrary<string> = fc
  .string()
  .filter((type) => !(BLOCK_TYPES as readonly string[]).includes(type));
