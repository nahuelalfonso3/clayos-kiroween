import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NEWS_COLLECTION } from "./bootstrap";
import {
  ModelStore,
  OP_COLLECTIONS,
  OP_PAIRS,
  OP_PROFILE_IDS,
  applyOps,
  arbCollectionName,
  arbProfileId,
  arbRecord,
  arbRecordId,
  arbStoreOps,
  arbSubscriptionPlan,
  defineOpCollections,
  expectedNotifications,
  opCollectionSchema,
  pairKey,
  sortById,
  type Pair,
  type StoreOp,
  type SubscriptionPlan,
} from "./testing/arbitraries";
import { STORE_IMPLEMENTATIONS } from "./testing/implementations";
import { StoreError, type DataStore, type StoreErrorCode, type StoreListener, type StoreRecord } from "./types";

// Feature: clayos-foundation, Property 17: Subscribers are notified for their own put/remove and only theirs
//
// For any set of `(Profile, Collection)` pairs with a listener subscribed to a
// chosen pair, every successful `put` and `remove` on the chosen pair notifies
// that listener, and no successful `put` or `remove` on any other pair notifies
// it. Both store implementations face the same checks.
//
// **Validates: Requirements 11.16, 11.17, 11.18, 11.25**
//
// What is checked, each over a fresh store:
// - (a) every listener of a pair is called exactly once per `put` and per
//   `remove` that deleted a record on that pair, after the write is committed (a
//   `read` made from inside the listener returns the state the model expects at
//   that step);
// - (b) a listener is never called for an operation on another pair, including
//   pairs whose ids differ only by a `:` suffix (`a` and `a:b`, `notes` and
//   `notes:x`) or whose joined `profile:collection` strings are equal;
// - (c) several listeners on one pair are all called, in registration order;
// - (d) a listener that throws, or returns a rejected promise, neither stops the
//   other listeners nor fails the write;
// - (e) a failed `put` or `remove` (undefined collection, system source, invalid
//   record), and a failed or repeated `defineCollection`, notify nobody.
//
// A `remove` of a missing id resolves and notifies no one, so counts are compared
// with the reference model (`expectedNotifications`), not with the number of calls
// that resolved. A counting listener also sits on EVERY pair of `OP_PAIRS`, because
// the chosen pair is hit by only some sequences and the property must never pass
// by seeing nothing. The plan's `unsubscribeAfter` belongs to Property 18 and is
// not used here: every listener stays subscribed until the end.

const RUNS = { numRuns: 100 } as const;

/** The label of the one counting listener placed on every pair. */
const WATCH = "watch";

/** The label of the plan's listener in a given registration slot. */
function planListener(slot: number): string {
  return `plan:${slot}`;
}

/** One call a recorded listener received. */
interface RecordedCall {
  /** The pair the listener is subscribed to. */
  readonly pair: Pair;
  /** `WATCH`, or `planListener(slot)`. */
  readonly listener: string;
  /** Index of the operation that was running; `-1` before the first one. */
  readonly step: number;
  /** The collection name the listener was called with. */
  readonly argument: string;
  /** What `read` of the pair returned from inside the listener. */
  readonly state: Promise<StoreRecord[]>;
}

/** Subscribes listeners that log every call, in one shared, ordered log. */
function createRecorder(store: DataStore) {
  const calls: RecordedCall[] = [];
  let step = -1;
  return {
    calls,
    /** Tells the recorder which operation runs next. Pass it to `applyOps` as `onProgress`. */
    setStep(next: number): void {
      step = next;
    },
    listen(pair: Pair, listener: string): void {
      store.subscribe(pair.profileId, pair.collection, (collection) => {
        const state = store.read(pair.profileId, pair.collection);
        // A failed read is reported when the test awaits it, not as an unhandled rejection.
        state.catch(() => undefined);
        calls.push({ pair, listener, step, argument: collection, state });
      });
    },
  };
}

/** How many calls a listener label got on a pair. */
function countCalls(calls: readonly RecordedCall[], pair: Pair, listener: string): number {
  return calls.filter((call) => call.listener === listener && pairKey(call.pair) === pairKey(pair)).length;
}

/** The notifications the model expects for `ops`, as `(pair, listener, step)` in call order. */
function expectedCalls(
  ops: readonly StoreOp[],
  plan: SubscriptionPlan,
): Array<{ pair: string; listener: string; step: number }> {
  const model = new ModelStore();
  const planLabels = Array.from({ length: plan.listeners }, (_, slot) => planListener(slot));
  return ops.flatMap((op, step) => {
    if (!model.apply(op)) return [];
    // The watcher subscribes first, so it is called first.
    const labels = pairKey(op) === pairKey(plan.pair) ? [WATCH, ...planLabels] : [WATCH];
    return labels.map((listener) => ({ pair: pairKey(op), listener, step }));
  });
}

/** The model's state of the pair an operation touched, right after that operation. */
function expectedStateAfterEachOp(ops: readonly StoreOp[]): StoreRecord[][] {
  const model = new ModelStore();
  return ops.map((op) => {
    model.apply(op);
    return model.read(op.profileId, op.collection);
  });
}

/** Asserts a store holds exactly what the model holds in every pair of `OP_PAIRS`. */
async function expectStoreMatchesModel(store: DataStore, model: ModelStore): Promise<void> {
  for (const pair of OP_PAIRS) {
    const actual = await store.read(pair.profileId, pair.collection);
    expect(sortById(actual)).toStrictEqual(sortById(model.read(pair.profileId, pair.collection)));
  }
}

// ---------------------------------------------------------------------------
// Listeners that misbehave (d)
// ---------------------------------------------------------------------------

type Behavior =
  | { readonly kind: "record" }
  | { readonly kind: "throw"; readonly value: unknown }
  | { readonly kind: "reject"; readonly value: unknown };

const arbBehavior: fc.Arbitrary<Behavior> = fc.oneof(
  fc.constant<Behavior>({ kind: "record" }),
  fc.record({ kind: fc.constant("throw" as const), value: fc.anything() }),
  fc.record({ kind: fc.constant("reject" as const), value: fc.anything() }),
);

/** A listener that counts its calls, then behaves as `behavior` says. */
function misbehaving(behavior: Behavior, counter: { calls: number }): StoreListener {
  switch (behavior.kind) {
    case "record":
      return () => {
        counter.calls += 1;
      };
    case "throw":
      return () => {
        counter.calls += 1;
        throw behavior.value;
      };
    case "reject":
      return () => {
        counter.calls += 1;
        return Promise.reject(behavior.value);
      };
  }
}

// ---------------------------------------------------------------------------
// Operations that fail (e)
// ---------------------------------------------------------------------------

/** Collections no operation sequence ever defines. Some are one character from a defined or system name. */
const UNDEFINED_COLLECTIONS = ["ghost", "notes:", "news:x", "News", "notes:x:y"] as const;

/** Every collection a listener watches in the failure property: defined, undefined and the system source. */
const WATCHED_COLLECTIONS: readonly string[] = [...OP_COLLECTIONS, ...UNDEFINED_COLLECTIONS, NEWS_COLLECTION.name];

/** Values `put` must reject as `invalid_input`, once the collection is defined. */
const INVALID_RECORDS: readonly unknown[] = [
  { id: 1 },
  { nope: true },
  null,
  "text",
  { id: "x", v: undefined },
  { id: "x", v: Number.NaN },
  { id: "x", v: () => 1 },
];

type FailingOp =
  | { readonly kind: "put-undefined"; readonly profileId: string; readonly collection: string; readonly record: StoreRecord }
  | { readonly kind: "remove-undefined"; readonly profileId: string; readonly collection: string; readonly id: string }
  | { readonly kind: "put-system"; readonly profileId: string; readonly record: StoreRecord }
  | { readonly kind: "remove-system"; readonly profileId: string; readonly id: string }
  | { readonly kind: "put-invalid"; readonly pair: Pair; readonly record: unknown }
  | { readonly kind: "define-conflict"; readonly pair: Pair }
  | { readonly kind: "define-system"; readonly profileId: string };

const EXPECTED_CODE: Record<FailingOp["kind"], StoreErrorCode> = {
  "put-undefined": "unknown_collection",
  "remove-undefined": "unknown_collection",
  "put-system": "system_source_read_only",
  "remove-system": "system_source_read_only",
  "put-invalid": "invalid_input",
  "define-conflict": "collection_conflict",
  "define-system": "system_source_read_only",
};

const arbOpProfile: fc.Arbitrary<string> = fc.constantFrom(...OP_PROFILE_IDS);
const arbOpPair: fc.Arbitrary<Pair> = fc.constantFrom(...OP_PAIRS);
const arbUndefinedCollection: fc.Arbitrary<string> = fc.constantFrom(...UNDEFINED_COLLECTIONS);

const arbFailingOp: fc.Arbitrary<FailingOp> = fc.oneof(
  fc.record({
    kind: fc.constant("put-undefined" as const),
    profileId: arbOpProfile,
    collection: arbUndefinedCollection,
    record: arbRecord,
  }),
  fc.record({
    kind: fc.constant("remove-undefined" as const),
    profileId: arbOpProfile,
    collection: arbUndefinedCollection,
    id: arbRecordId,
  }),
  fc.record({ kind: fc.constant("put-system" as const), profileId: arbOpProfile, record: arbRecord }),
  fc.record({ kind: fc.constant("remove-system" as const), profileId: arbOpProfile, id: arbRecordId }),
  fc.record({
    kind: fc.constant("put-invalid" as const),
    pair: arbOpPair,
    record: fc.constantFrom(...INVALID_RECORDS),
  }),
  fc.record({ kind: fc.constant("define-conflict" as const), pair: arbOpPair }),
  fc.record({ kind: fc.constant("define-system" as const), profileId: arbOpProfile }),
);

/**
 * Runs one operation that must fail and returns the code it failed with, or
 * `"resolved"` when it did not fail. For the cases that need a defined
 * collection, defines it first (a define that notifies no one).
 */
async function failureCode(store: DataStore, op: FailingOp): Promise<string> {
  try {
    switch (op.kind) {
      case "put-undefined":
        await store.put(op.profileId, op.collection, op.record);
        break;
      case "remove-undefined":
        await store.remove(op.profileId, op.collection, op.id);
        break;
      case "put-system":
        await store.put(op.profileId, NEWS_COLLECTION.name, op.record);
        break;
      case "remove-system":
        await store.remove(op.profileId, NEWS_COLLECTION.name, op.id);
        break;
      case "put-invalid":
        store.defineCollection(op.pair.profileId, opCollectionSchema(op.pair.collection));
        await store.put(op.pair.profileId, op.pair.collection, op.record as StoreRecord);
        break;
      case "define-conflict":
        store.defineCollection(op.pair.profileId, opCollectionSchema(op.pair.collection));
        store.defineCollection(op.pair.profileId, { ...opCollectionSchema(op.pair.collection), fields: ["other"] });
        break;
      case "define-system":
        store.defineCollection(op.profileId, {
          name: NEWS_COLLECTION.name,
          fields: ["other"],
          systemSource: false,
        });
        break;
    }
  } catch (error) {
    return error instanceof StoreError ? error.code : `not a StoreError: ${String(error)}`;
  }
  return "resolved";
}

// ---------------------------------------------------------------------------
// The properties
// ---------------------------------------------------------------------------

describe.each(STORE_IMPLEMENTATIONS)("$name", (implementation) => {
  it("notifies every listener of a pair once per successful put or remove on that pair, in order, after the write, and no one else", async () => {
    let notificationsSeen = 0;
    let chosenPairNotifications = 0;

    await fc.assert(
      fc.asyncProperty(arbStoreOps, arbSubscriptionPlan, async (ops, plan) => {
        const { store } = await implementation.create();
        const recorder = createRecorder(store);
        // One watcher per pair first, then the plan's listeners on the chosen pair.
        for (const pair of OP_PAIRS) recorder.listen(pair, WATCH);
        for (let slot = 0; slot < plan.listeners; slot += 1) recorder.listen(plan.pair, planListener(slot));

        // Defining collections changes no record, so it notifies no one.
        defineOpCollections(store, ops);
        expect(recorder.calls).toHaveLength(0);

        const report = await applyOps(store, ops, { onProgress: (done) => recorder.setStep(done) });
        expect(report.failed).toBe(0);

        const expected = expectedNotifications(ops);
        const chosenExpected = expected.get(pairKey(plan.pair)) ?? 0;
        notificationsSeen += recorder.calls.length;
        chosenPairNotifications += chosenExpected;

        // (a) and (b): each pair's watcher and each of the chosen pair's listeners were called
        // exactly as often as the model says, and no more.
        for (const pair of OP_PAIRS) {
          expect(countCalls(recorder.calls, pair, WATCH)).toBe(expected.get(pairKey(pair)) ?? 0);
        }
        for (let slot = 0; slot < plan.listeners; slot += 1) {
          expect(countCalls(recorder.calls, plan.pair, planListener(slot))).toBe(chosenExpected);
        }

        // (a), (b) and (c): the whole log, in order, by operation and by listener.
        expect(
          recorder.calls.map(({ pair, listener, step }) => ({ pair: pairKey(pair), listener, step })),
        ).toStrictEqual(expectedCalls(ops, plan));
        for (const call of recorder.calls) expect(call.argument).toBe(call.pair.collection);

        // (a): a read made inside the listener saw the state after that operation.
        const expectedStates = expectedStateAfterEachOp(ops);
        const observedStates = await Promise.all(recorder.calls.map((call) => call.state));
        for (const [index, call] of recorder.calls.entries()) {
          expect(sortById(observedStates[index] ?? [])).toStrictEqual(sortById(expectedStates[call.step] ?? []));
        }
      }),
      RUNS,
    );

    // The property did not pass by seeing nothing.
    expect(notificationsSeen).toBeGreaterThan(0);
    expect(chosenPairNotifications).toBeGreaterThan(0);
  });

  it("counts a put, an upsert and a remove that deleted a record, and not a remove of a missing id", async () => {
    const { store } = await implementation.create();
    const own: Pair = { profileId: "a", collection: "notes" };
    const neighbours: Pair[] = [
      { profileId: "a:b", collection: "notes" },
      { profileId: "a", collection: "notes:x" },
      { profileId: "b", collection: "notes" },
    ];
    for (const pair of [own, ...neighbours]) {
      store.defineCollection(pair.profileId, opCollectionSchema(pair.collection));
    }
    let ownCalls = 0;
    let neighbourCalls = 0;
    store.subscribe(own.profileId, own.collection, () => {
      ownCalls += 1;
    });
    for (const pair of neighbours) {
      store.subscribe(pair.profileId, pair.collection, () => {
        neighbourCalls += 1;
      });
    }

    await store.put("a", "notes", { id: "x" });
    await store.put("a", "notes", { id: "x", value: 1 });
    await store.remove("a", "notes", "x");
    await store.remove("a", "notes", "x");
    await store.remove("a", "notes", "never-written");

    expect(ownCalls).toBe(3);
    expect(neighbourCalls).toBe(0);
  });

  it("keeps two pairs apart when their joined profile:collection strings are equal", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbProfileId,
        arbProfileId,
        arbCollectionName,
        arbRecord,
        arbRecord,
        async (x, y, z, first, second) => {
          // `x` + `y:z` and `x:y` + `z` both join to `x:y:z`.
          const left: Pair = { profileId: x, collection: `${y}:${z}` };
          const right: Pair = { profileId: `${x}:${y}`, collection: z };
          const { store } = await implementation.create();
          for (const pair of [left, right]) {
            store.defineCollection(pair.profileId, opCollectionSchema(pair.collection));
          }
          let leftCalls = 0;
          let rightCalls = 0;
          store.subscribe(left.profileId, left.collection, () => {
            leftCalls += 1;
          });
          store.subscribe(right.profileId, right.collection, () => {
            rightCalls += 1;
          });

          await store.put(left.profileId, left.collection, first);
          expect([leftCalls, rightCalls]).toStrictEqual([1, 0]);

          await store.put(right.profileId, right.collection, second);
          expect([leftCalls, rightCalls]).toStrictEqual([1, 1]);

          await store.remove(left.profileId, left.collection, first.id);
          expect([leftCalls, rightCalls]).toStrictEqual([2, 1]);

          await store.remove(right.profileId, right.collection, second.id);
          expect([leftCalls, rightCalls]).toStrictEqual([2, 2]);
        },
      ),
      RUNS,
    );
  });

  it("still calls every other listener and still completes the write when a listener throws or rejects", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbStoreOps,
        arbSubscriptionPlan,
        fc.array(arbBehavior, { minLength: 1, maxLength: 4 }),
        async (ops, plan, behaviors) => {
          const { store } = await implementation.create();
          const counters = behaviors.map(() => ({ calls: 0 }));
          // The misbehaving listeners come first, so a failure would starve what follows them.
          for (const [index, behavior] of behaviors.entries()) {
            const counter = counters[index] ?? { calls: 0 };
            store.subscribe(plan.pair.profileId, plan.pair.collection, misbehaving(behavior, counter));
          }
          const recorder = createRecorder(store);
          for (const pair of OP_PAIRS) recorder.listen(pair, WATCH);

          const report = await applyOps(store, ops, { onProgress: (done) => recorder.setStep(done) });

          // Every write resolved, and the store holds what the model holds.
          expect(report.failed).toBe(0);
          await expectStoreMatchesModel(store, new ModelStore().applyAll(ops));

          // Every listener was still called once per notification, whatever the ones before it did.
          const expected = expectedNotifications(ops);
          for (const counter of counters) expect(counter.calls).toBe(expected.get(pairKey(plan.pair)) ?? 0);
          for (const pair of OP_PAIRS) {
            expect(countCalls(recorder.calls, pair, WATCH)).toBe(expected.get(pairKey(pair)) ?? 0);
          }
        },
      ),
      RUNS,
    );
  });

  it("notifies no one for a put or remove that fails or a define that is rejected", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbStoreOps,
        fc.array(arbFailingOp, { minLength: 1, maxLength: 10 }),
        async (ops, failing) => {
          const { store } = await implementation.create();
          // A counting listener on every pair a failing operation can name.
          const counts = new Map<string, number>();
          const watched: Pair[] = OP_PROFILE_IDS.flatMap((profileId) =>
            WATCHED_COLLECTIONS.map((collection): Pair => ({ profileId, collection })),
          );
          for (const pair of watched) {
            store.subscribe(pair.profileId, pair.collection, () => {
              counts.set(pairKey(pair), (counts.get(pairKey(pair)) ?? 0) + 1);
            });
          }

          // Valid operations first, so there is state to protect.
          const report = await applyOps(store, ops);
          expect(report.failed).toBe(0);
          const model = new ModelStore().applyAll(ops);
          const countsBefore = new Map(counts);

          for (const op of failing) {
            expect(await failureCode(store, op)).toBe(EXPECTED_CODE[op.kind]);
          }

          // Nothing was called, nothing changed.
          expect(counts).toStrictEqual(countsBefore);
          for (const pair of watched) {
            expect(counts.get(pairKey(pair)) ?? 0).toBe(model.notificationCount(pair));
          }
          await expectStoreMatchesModel(store, model);
        },
      ),
      RUNS,
    );
  });
});
