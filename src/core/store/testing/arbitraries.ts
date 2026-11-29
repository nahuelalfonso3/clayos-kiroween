import fc from "fast-check";
import { SYSTEM_SOURCES } from "../bootstrap";
import type { CollectionSchema, DataStore, StoreRecord } from "../types";

/**
 * fast-check arbitraries, a reference model and an op runner for the store
 * properties 11 to 19 (tasks 7.8 to 7.16). They run next to `STORE_IMPLEMENTATIONS`
 * from `implementations.ts`.
 *
 * Everything here is valid input for the real stores: records pass
 * `StoreRecordSchema`, schemas pass `CollectionSchemaSchema`, and nothing
 * targets a system source unless a test builds that on purpose. No clock and no
 * randomness outside fast-check's own seeded generator is used.
 *
 * ## Value arbitraries
 * - `arbRecordId`: a record id. May be empty and may contain `:`, `%`, `#`,
 *   `%u0041`-like text and unicode, because those are the characters a key
 *   encoding gets wrong.
 * - `arbRecord`: a `StoreRecord` with an `arbRecordId` id and 0 to 4 other fields.
 *   Field values are JSON. The result survives `JSON.parse(JSON.stringify(x))`
 *   unchanged and is a plain object, so `toStrictEqual` works against a copy
 *   (`noNullPrototype`, `-0` normalized to `0`, no `__proto__` key, no `id` field
 *   besides the id).
 * - `arbProfileId`: a non-empty profile id. May contain `:`.
 * - `arbProfilePair`: `[a, b]`, two DISTINCT profile ids. Often one is the other
 *   plus `:suffix` (`a` and `a:b`, in either order), the pair a naive
 *   `profile + ":" + collection` key would confuse. Combine it with `arbRecord`
 *   and `arbCollectionName` in the test (Property 13).
 * - `arbCollectionName`: a non-empty collection name. May contain `:`. Never the
 *   name of a system source (`news`), though names such as `News` and `news:x`
 *   do occur.
 * - `arbCollectionSchema`: a `CollectionSchema` with an `arbCollectionName` name,
 *   0 to 6 unique non-empty field names and `systemSource: false` (Property 15).
 * - `arbFeedRecords`: 0 to 8 records with unique ids, for `feed` (Property 19).
 *
 * ## Operation sequences (Properties 16 to 18)
 * Operations draw from three small FIXED pools, so they collide on purpose and
 * so `arbSubscriptionPlan` can pick a pair the operations actually touch:
 * - `OP_PROFILE_IDS`: `a`, `a:b`, `b`
 * - `OP_COLLECTIONS`: `notes`, `notes:x`, `log`
 * - `OP_RECORD_IDS`: `a`, `b`, `a:b`, the empty string
 * - `OP_PAIRS`: the nine `(profile, collection)` pairs of the first two pools.
 *   Subscribe a listener to every pair to assert that a pair that got no
 *   operation was never notified.
 *
 * - `Pair`: `{ profileId, collection }`. `pairKey(pair)` is a string key for a
 *   `Map` that cannot collide, whatever the ids contain.
 * - `StoreOp`: `{ kind: "put", profileId, collection, record }` or
 *   `{ kind: "remove", profileId, collection, id }`.
 * - `arbStoreOps`: 0 to `MAX_STORE_OPS` operations on non-system collections.
 *   Some removes target a record an earlier `put` wrote (so a remove really
 *   deletes), others a missing id.
 * - `opCollectionSchema(collection)`: the one fixed schema every op collection
 *   is defined with.
 * - `defineOpCollections(store, ops)`: defines every collection the operations
 *   touch, in each Profile they touch. Idempotent.
 * - `applyOps(store, ops, options?)`: calls `defineOpCollections`, then runs the
 *   operations one after the other through the app-facing `DataStore`. A `put`
 *   or `remove` that throws or rejects is recorded in the report, never rethrown.
 *   `options.onProgress(done)` runs with `0` before the first operation and with
 *   `index + 1` after each operation settled. Returns
 *   `{ results, succeeded, failed }`.
 *
 * ## The reference model
 * The contract the real stores must meet, written as a few lines over plain
 * `Map`s:
 * - a `put` stores the record (an upsert by `id`) and notifies once;
 * - a `remove` of a stored id deletes it and notifies once;
 * - a `remove` of a MISSING id resolves and notifies NO ONE (nothing changed).
 *
 * - `ModelStore`: `apply(op)` (returns whether the op is expected to notify),
 *   `applyAll(ops)`, `read(profileId, collection)` (copies, in insertion order,
 *   so compare with `sortById`) and `notificationCount(pair)`.
 * - `expectedNotifications(ops)`: a `ReadonlyMap` from `pairKey(pair)` to the
 *   number of notifications that pair's listeners should have got. A pair with
 *   no notification is absent, so read it as `counts.get(pairKey(pair)) ?? 0`.
 * - `sortById(records)`: a copy sorted by `id`, for order-insensitive equality.
 *
 * Property 17 says "successful `put`/`remove`". A `remove` of a missing id
 * resolves, but changes nothing and notifies no one (both stores, Requirements
 * 11.12 and 11.17), so compare listener counts with `expectedNotifications`, not
 * with the number of resolved calls.
 *
 * ## Subscription plans (Properties 17 and 18)
 * - `SubscriptionPlan`: `{ pair, listeners, unsubscribeAfter? }`. Subscribe
 *   `listeners` (1 to 3) separate listeners to `pair`. When `unsubscribeAfter`
 *   is present, it is the number of operations that run before they all
 *   unsubscribe (0 means before the first, a value past the end means after the
 *   last).
 * - `arbSubscriptionPlan`: a pair from `OP_PAIRS`, 1 to 3 listeners, and an
 *   `unsubscribeAfter` that is present in about five plans in six. The plan is
 *   independent of the operations, and any one pair is hit by only some of them,
 *   so to see a listener called, subscribe one to every pair in `OP_PAIRS` too.
 * - `unsubscribePoint(plan, opCount)`: `unsubscribeAfter` clamped into
 *   `[0, opCount]`, or `opCount` when the plan has none. Use it with
 *   `applyOps`'s `onProgress`: unsubscribe when `done === unsubscribePoint(...)`.
 *   The listener's expected count is then
 *   `expectedNotifications(ops.slice(0, point)).get(pairKey(plan.pair)) ?? 0`.
 *
 * Why the strings are well formed: `structuredClone`, `JSON` and the key encoding
 * all round-trip a lone UTF-16 surrogate, but a test failure is easier to read
 * without one, so strings are filtered with `isWellFormed` (Node 20 and later).
 *
 * This is test support: nothing outside `*.test.ts` files imports it.
 */

// ---------------------------------------------------------------------------
// Strings
// ---------------------------------------------------------------------------

/**
 * Characters that confuse key encodings: the separator `:`, the escape `%`, the
 * reserved-namespace marker `#`, and letters and digits that spell `%3A` and
 * `%u0041` once joined.
 */
const TRICKY_CHARS = ["a", "b", ":", "%", "#", "3", "A", "u", "0", "/", " ", "é"] as const;

/**
 * Well-formed text. A mix of printable ASCII, unicode graphemes and a small
 * alphabet of tricky characters, so `:`-heavy and `%`-heavy strings come up
 * often, and short strings collide often.
 */
function textArb(minLength: number): fc.Arbitrary<string> {
  return fc.oneof(
    { weight: 4, arbitrary: fc.string({ minLength, maxLength: 12 }) },
    {
      weight: 2,
      arbitrary: fc
        .string({ unit: "grapheme", minLength, maxLength: 8 })
        .filter((text) => text.isWellFormed()),
    },
    {
      weight: 3,
      arbitrary: fc.string({ unit: fc.constantFrom(...TRICKY_CHARS), minLength, maxLength: 8 }),
    },
  );
}

/** A record id. Any well-formed string, the empty string included. */
export const arbRecordId: fc.Arbitrary<string> = textArb(0);

/** A profile id. Non-empty. Often a demo-like id; often contains `:`. */
export const arbProfileId: fc.Arbitrary<string> = fc.oneof(
  { weight: 6, arbitrary: textArb(1) },
  { weight: 1, arbitrary: fc.constantFrom("demo", "own-0123456789abcdef") },
);

/**
 * Two distinct profile ids. Most pairs are unrelated ids. The rest are a base id
 * and the same id with `:suffix` appended, in either order, so one id is a
 * `:`-prefix of the other. Distinctness is built in: the longer id differs.
 */
export const arbProfilePair: fc.Arbitrary<[string, string]> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.tuple(arbProfileId, arbProfileId).filter(([first, second]) => first !== second),
  },
  {
    weight: 2,
    arbitrary: fc
      .tuple(arbProfileId, textArb(0), fc.boolean())
      .map(([base, suffix, swap]): [string, string] => {
        const longer = `${base}:${suffix}`;
        return swap ? [longer, base] : [base, longer];
      }),
  },
);

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

/** A JSON value, spelled out so it matches the type `StoreRecordSchema` accepts. */
type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/**
 * Rebuilds a JSON value so it equals its own `JSON.parse(JSON.stringify(...))`
 * copy and survives `StoreRecordSchema`: `-0` becomes `0` (JSON writes `-0` as
 * `0`, and strict equality tells them apart) and `__proto__` keys are dropped.
 * fast-check types object values as possibly `undefined`; it never generates
 * one, and JSON has none, so such an entry is skipped.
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

/** A field name for a record: any well-formed string except `id` and `__proto__`. */
const arbFieldKey: fc.Arbitrary<string> = textArb(0).filter((key) => key !== "id" && key !== "__proto__");

/** The fields of a record besides its `id`. */
function fieldsArb(maxDepth: number, maxKeys: number): fc.Arbitrary<Record<string, Json>> {
  return fc.dictionary(arbFieldKey, fc.jsonValue({ maxDepth }).map(toPortableJson), {
    maxKeys,
    noNullPrototype: true,
  });
}

/** A record with the given id and fields. The `id` comes first. */
function recordArb(
  id: fc.Arbitrary<string>,
  fields: fc.Arbitrary<Record<string, Json>>,
): fc.Arbitrary<StoreRecord> {
  return fc.tuple(id, fields).map(([recordId, rest]) => ({ id: recordId, ...rest }));
}

/** A valid store record. See the header for what is promised. */
export const arbRecord: fc.Arbitrary<StoreRecord> = recordArb(arbRecordId, fieldsArb(2, 4));

/** 0 to 8 records with unique ids, to feed into a system source. */
export const arbFeedRecords: fc.Arbitrary<StoreRecord[]> = fc.uniqueArray(arbRecord, {
  selector: (record) => record.id,
  minLength: 0,
  maxLength: 8,
});

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

/** Every name a system source is declared under. App collections never use one. */
const SYSTEM_SOURCE_NAMES: ReadonlySet<string> = new Set(["news", ...SYSTEM_SOURCES.map((source) => source.name)]);

/**
 * A collection name: non-empty, not a system source. Includes names close to
 * `news` that are NOT system sources, because a prefix match on `news` would
 * treat them as one.
 */
export const arbCollectionName: fc.Arbitrary<string> = fc
  .oneof(
    { weight: 6, arbitrary: textArb(1) },
    { weight: 1, arbitrary: fc.constantFrom("News", "news:x", "newsletter", "new", "notes", "log") },
  )
  .filter((name) => !SYSTEM_SOURCE_NAMES.has(name));

/** A non-system collection schema: unique non-empty field names, `systemSource: false`. */
export const arbCollectionSchema: fc.Arbitrary<CollectionSchema> = fc.record(
  {
    name: arbCollectionName,
    fields: fc.uniqueArray(textArb(1), { maxLength: 6 }),
    systemSource: fc.constant(false),
  },
  { noNullPrototype: true },
);

// ---------------------------------------------------------------------------
// Operation sequences
// ---------------------------------------------------------------------------

export const OP_PROFILE_IDS = ["a", "a:b", "b"] as const;
export const OP_COLLECTIONS = ["notes", "notes:x", "log"] as const;
export const OP_RECORD_IDS = ["a", "b", "a:b", ""] as const;

/** The upper bound on the length of `arbStoreOps`. */
export const MAX_STORE_OPS = 20;

/** One `(profile, collection)` pair: the unit a listener subscribes to. */
export interface Pair {
  readonly profileId: string;
  readonly collection: string;
}

/** The nine pairs of `OP_PROFILE_IDS` by `OP_COLLECTIONS`. */
export const OP_PAIRS: readonly Pair[] = OP_PROFILE_IDS.flatMap((profileId) =>
  OP_COLLECTIONS.map((collection): Pair => ({ profileId, collection })),
);

/**
 * A string key for a pair, for use in a `Map`. JSON-encoding the two strings
 * keeps `("a:b", "c")` apart from `("a", "b:c")`.
 */
export function pairKey(pair: Pair): string {
  return JSON.stringify([pair.profileId, pair.collection]);
}

export type StoreOp =
  | { readonly kind: "put"; readonly profileId: string; readonly collection: string; readonly record: StoreRecord }
  | { readonly kind: "remove"; readonly profileId: string; readonly collection: string; readonly id: string };

/** The one schema every collection used by an operation sequence is defined with. */
export function opCollectionSchema(collection: string): CollectionSchema {
  return { name: collection, fields: ["value", "tag"], systemSource: false };
}

type RawOp =
  | { readonly kind: "put"; readonly pair: Pair; readonly record: StoreRecord }
  | {
      readonly kind: "remove";
      readonly pair: Pair;
      readonly id: string;
      /** When true, retarget the remove at a record an earlier `put` wrote. */
      readonly aimed: boolean;
      /** Picks which earlier `put`. */
      readonly pick: number;
    };

const arbOpPair: fc.Arbitrary<Pair> = fc.constantFrom(...OP_PAIRS);

const arbOpRecord: fc.Arbitrary<StoreRecord> = recordArb(fc.constantFrom(...OP_RECORD_IDS), fieldsArb(1, 2));

const arbRawPut: fc.Arbitrary<RawOp> = fc
  .tuple(arbOpPair, arbOpRecord)
  .map(([pair, record]): RawOp => ({ kind: "put", pair, record }));

const arbRawRemove: fc.Arbitrary<RawOp> = fc
  .tuple(arbOpPair, fc.constantFrom(...OP_RECORD_IDS), fc.boolean(), fc.nat(999))
  .map(([pair, id, aimed, pick]): RawOp => ({ kind: "remove", pair, id, aimed, pick }));

/**
 * Turns raw operations into final ones. A remove marked `aimed` takes the pair
 * and id of one of the puts before it, so it deletes something real; with no
 * earlier put it keeps its own target.
 */
function resolveOps(raw: readonly RawOp[]): StoreOp[] {
  const puts: Array<{ pair: Pair; id: string }> = [];
  return raw.map((op): StoreOp => {
    if (op.kind === "put") {
      puts.push({ pair: op.pair, id: op.record.id });
      return { kind: "put", profileId: op.pair.profileId, collection: op.pair.collection, record: op.record };
    }
    const target = op.aimed ? puts[op.pick % Math.max(puts.length, 1)] : undefined;
    const pair = target?.pair ?? op.pair;
    return { kind: "remove", profileId: pair.profileId, collection: pair.collection, id: target?.id ?? op.id };
  });
}

/** 0 to `MAX_STORE_OPS` `put` and `remove` operations over the fixed pools. */
export const arbStoreOps: fc.Arbitrary<StoreOp[]> = fc
  .array(fc.oneof({ weight: 3, arbitrary: arbRawPut }, { weight: 2, arbitrary: arbRawRemove }), {
    minLength: 0,
    maxLength: MAX_STORE_OPS,
    // Use the whole 0 to 20 range. The default size keeps most sequences under 8, too short
    // for a chosen pair to be hit more than once.
    size: "max",
  })
  .map(resolveOps);

/** Defines, in every Profile an operation touches, every collection it touches. */
export function defineOpCollections(store: DataStore, ops: readonly StoreOp[]): void {
  const seen = new Set<string>();
  for (const op of ops) {
    const key = pairKey(op);
    if (seen.has(key)) continue;
    seen.add(key);
    store.defineCollection(op.profileId, opCollectionSchema(op.collection));
  }
}

export interface OpResult {
  readonly op: StoreOp;
  readonly ok: boolean;
  /** What the call rejected with. `undefined` when `ok`. */
  readonly error: unknown;
}

export interface ApplyOpsReport {
  readonly results: readonly OpResult[];
  readonly succeeded: number;
  readonly failed: number;
}

export interface ApplyOpsOptions {
  /**
   * Called with `0` before the first operation and with `index + 1` after each
   * operation has settled (and its listeners have run).
   */
  readonly onProgress?: (completed: number) => void;
}

/**
 * Defines the collections the operations use, then runs the operations one at a
 * time through the app-facing `DataStore`. A failing operation is recorded, not
 * thrown, and does not stop the run.
 */
export async function applyOps(
  store: DataStore,
  ops: readonly StoreOp[],
  options: ApplyOpsOptions = {},
): Promise<ApplyOpsReport> {
  defineOpCollections(store, ops);
  options.onProgress?.(0);

  const results: OpResult[] = [];
  for (const [index, op] of ops.entries()) {
    try {
      if (op.kind === "put") {
        await store.put(op.profileId, op.collection, op.record);
      } else {
        await store.remove(op.profileId, op.collection, op.id);
      }
      results.push({ op, ok: true, error: undefined });
    } catch (error) {
      results.push({ op, ok: false, error });
    }
    options.onProgress?.(index + 1);
  }

  const succeeded = results.filter((result) => result.ok).length;
  return { results, succeeded, failed: results.length - succeeded };
}

// ---------------------------------------------------------------------------
// Reference model
// ---------------------------------------------------------------------------

/** A copy of `records` sorted by `id`, so two reads compare equal whatever their order. */
export function sortById(records: readonly StoreRecord[]): StoreRecord[] {
  return [...records].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * The expected state and notification counts after a sequence of `put` and
 * `remove` operations on defined, non-system collections. See the header.
 */
export class ModelStore {
  /** pairKey -> record id -> record. */
  readonly #records = new Map<string, Map<string, StoreRecord>>();
  readonly #notifications = new Map<string, number>();

  /** Applies one operation. Returns whether the pair's listeners should be notified once. */
  apply(op: StoreOp): boolean {
    const key = pairKey(op);
    const records = this.#records.get(key);
    if (op.kind === "put") {
      const target = records ?? new Map<string, StoreRecord>();
      target.set(op.record.id, structuredClone(op.record));
      this.#records.set(key, target);
      this.#notify(key);
      return true;
    }
    const removed = records?.delete(op.id) ?? false;
    if (removed) this.#notify(key);
    return removed;
  }

  applyAll(ops: readonly StoreOp[]): this {
    for (const op of ops) this.apply(op);
    return this;
  }

  /** Copies of the records of one collection in one Profile, in insertion order. */
  read(profileId: string, collection: string): StoreRecord[] {
    const records = this.#records.get(pairKey({ profileId, collection }));
    return [...(records?.values() ?? [])].map((record) => structuredClone(record));
  }

  /** How many notifications the listeners of `pair` should have received. */
  notificationCount(pair: Pair): number {
    return this.#notifications.get(pairKey(pair)) ?? 0;
  }

  /** The notification counts of every pair that got at least one, by `pairKey`. */
  get notifications(): ReadonlyMap<string, number> {
    return new Map(this.#notifications);
  }

  #notify(key: string): void {
    this.#notifications.set(key, (this.#notifications.get(key) ?? 0) + 1);
  }
}

/** The notification counts the real stores must produce for `ops`, by `pairKey`. */
export function expectedNotifications(ops: readonly StoreOp[]): ReadonlyMap<string, number> {
  return new ModelStore().applyAll(ops).notifications;
}

// ---------------------------------------------------------------------------
// Subscription plans
// ---------------------------------------------------------------------------

export interface SubscriptionPlan {
  /** The pair the listeners subscribe to. */
  readonly pair: Pair;
  /** How many separate listeners subscribe to `pair` (1 to 3). */
  readonly listeners: number;
  /** The number of operations that run before every listener unsubscribes. Absent: never. */
  readonly unsubscribeAfter?: number;
}

/** A chosen pair, 1 to 3 listeners, and an unsubscribe point in most plans (about five in six). */
export const arbSubscriptionPlan: fc.Arbitrary<SubscriptionPlan> = fc.record(
  {
    pair: arbOpPair,
    listeners: fc.integer({ min: 1, max: 3 }),
    unsubscribeAfter: fc.integer({ min: 0, max: MAX_STORE_OPS }),
  },
  { requiredKeys: ["pair", "listeners"], noNullPrototype: true },
);

/**
 * The number of operations that run before the plan's listeners unsubscribe,
 * clamped into `[0, opCount]`. `opCount` (after the last operation) when the plan
 * never unsubscribes.
 */
export function unsubscribePoint(plan: SubscriptionPlan, opCount: number): number {
  return Math.min(Math.max(plan.unsubscribeAfter ?? opCount, 0), opCount);
}
