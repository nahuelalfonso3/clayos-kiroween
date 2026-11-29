import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  OP_PAIRS,
  applyOps,
  arbStoreOps,
  arbSubscriptionPlan,
  expectedNotifications,
  pairKey,
  unsubscribePoint,
  type Pair,
  type StoreOp,
  type SubscriptionPlan,
} from "./testing/arbitraries";
import { STORE_IMPLEMENTATIONS } from "./testing/implementations";
import type { DataStore, StoreListener, Unsubscribe } from "./types";

// Feature: clayos-foundation, Property 18: Unsubscribe stops notifications
//
// For any subscription, after its returned unsubscribe function is called, no
// later `put` or `remove` on that Collection in that Profile notifies the
// listener. Both store implementations face the same checks.
//
// Each run subscribes listeners (to one chosen pair, and to every pair in
// `OP_PAIRS`), runs a random `put`/`remove` sequence, and unsubscribes at a
// planned point between two operations. The count of an unsubscribed listener
// must then equal what the reference model says its pair got BEFORE that point:
// it freezes there. Listeners that stay subscribed keep counting to the end.
//
// **Validates: Requirements 11.19, 11.25**

const RUNS = { numRuns: 100 } as const;
const MAIN_RUNS = { numRuns: 200 } as const;

// ---------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------

/** A plan, the operations to run, and the number of operations that run before unsubscribing. */
interface Scenario {
  readonly plan: SubscriptionPlan;
  readonly ops: readonly StoreOp[];
  readonly point: number;
}

/** A `put` on `pair`. It always notifies the pair's listeners once. */
function anchorPut(pair: Pair, id: string): StoreOp {
  return { kind: "put", profileId: pair.profileId, collection: pair.collection, record: { id, value: id } };
}

/**
 * Most scenarios put on the chosen pair just before the unsubscribe point, so the
 * count that has to freeze is not zero. A few do not, so "unsubscribe before
 * anything happened" is still checked.
 */
const arbPinBefore: fc.Arbitrary<boolean> = fc.oneof(
  { weight: 5, arbitrary: fc.constant(true) },
  { weight: 1, arbitrary: fc.constant(false) },
);

/**
 * A subscription plan, random operations, and the unsubscribe point the plan gives
 * for them (`unsubscribePoint`). Two `put` operations on the plan's pair are
 * pinned around that point, so that:
 * - a pair's listener can always be called after the point (the last pinned put
 *   comes right after it), which makes "the count stayed frozen" a real check;
 * - the pair was usually notified before the point, which makes the frozen count
 *   something other than zero.
 * A plan without `unsubscribeAfter` puts the point after the random operations;
 * listeners that never unsubscribe are covered by the control listeners.
 */
const arbScenario: fc.Arbitrary<Scenario> = fc
  .tuple(arbSubscriptionPlan, arbStoreOps, arbPinBefore)
  .map(([plan, randomOps, pinBefore]): Scenario => {
    const at = unsubscribePoint(plan, randomOps.length);
    const before = pinBefore ? [anchorPut(plan.pair, "pinned-before")] : [];
    return {
      plan,
      ops: [...randomOps.slice(0, at), ...before, anchorPut(plan.pair, "pinned-after"), ...randomOps.slice(at)],
      point: at + before.length,
    };
  });

// ---------------------------------------------------------------------------
// Listeners
// ---------------------------------------------------------------------------

interface Counter {
  readonly listener: StoreListener;
  calls: number;
}

/** A listener that counts its calls and then runs `onCall` with the new count. */
function counter(onCall?: (calls: number) => void): Counter {
  const state: Counter = {
    calls: 0,
    listener: () => {
      state.calls += 1;
      onCall?.(state.calls);
    },
  };
  return state;
}

interface Subscribed {
  readonly counter: Counter;
  readonly unsubscribe: Unsubscribe;
}

function subscribeCounting(store: DataStore, pair: Pair, onCall?: (calls: number) => void): Subscribed {
  const counting = counter(onCall);
  return { counter: counting, unsubscribe: store.subscribe(pair.profileId, pair.collection, counting.listener) };
}

/** What a scenario subscribes. Every listener is its own function, so each has its own count. */
interface Subscriptions {
  /** Registered before the planned listeners on the chosen pair. Never unsubscribes. */
  readonly early: Subscribed;
  /** The plan's 1 to 3 listeners on the chosen pair. They unsubscribe at the point. */
  readonly planned: readonly Subscribed[];
  /** Registered after the planned listeners on the chosen pair. Never unsubscribes. */
  readonly late: Subscribed;
  /** One listener on each pair of `OP_PAIRS`. They unsubscribe at the point. */
  readonly everyPair: ReadonlyArray<Subscribed & { readonly pair: Pair }>;
}

/**
 * Subscribes before any collection is defined: the stores allow a listener on a
 * pair that does not exist yet, and the collections appear when `applyOps` runs.
 */
function subscribeScenario(store: DataStore, plan: SubscriptionPlan): Subscriptions {
  const early = subscribeCounting(store, plan.pair);
  const planned = Array.from({ length: plan.listeners }, () => subscribeCounting(store, plan.pair));
  const late = subscribeCounting(store, plan.pair);
  const everyPair = OP_PAIRS.map((pair) => ({ pair, ...subscribeCounting(store, pair) }));
  return { early, planned, late, everyPair };
}

/** The unsubscribe functions of the listeners that are meant to stop at the point. */
function stoppingUnsubscribes(subscriptions: Subscriptions): Unsubscribe[] {
  return [...subscriptions.planned, ...subscriptions.everyPair].map((subscribed) => subscribed.unsubscribe);
}

/** How many notifications `pair` got in `counts`, which `expectedNotifications` returns. */
function countOf(counts: ReadonlyMap<string, number>, pair: Pair): number {
  return counts.get(pairKey(pair)) ?? 0;
}

function sum(values: Iterable<number>): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

// ---------------------------------------------------------------------------
// The scenario generator itself
// ---------------------------------------------------------------------------

describe("unsubscribe scenarios", () => {
  // Without this, a generator that never notified the chosen pair on both sides of
  // the point would let every property below pass without checking anything.
  it("put on the chosen pair after the point, usually before it, and cover early, middle and late points", () => {
    const scenarios = fc.sample(arbScenario, { numRuns: 300, seed: 18 });

    let notifiedBefore = 0;
    let otherPairsNotifiedBefore = 0;
    let atStart = 0;
    let inMiddle = 0;
    let atEnd = 0;
    for (const { plan, ops, point } of scenarios) {
      const frozen = expectedNotifications(ops.slice(0, point));
      const full = expectedNotifications(ops);

      expect(countOf(full, plan.pair)).toBeGreaterThan(countOf(frozen, plan.pair));
      if (countOf(frozen, plan.pair) > 0) notifiedBefore += 1;
      if (sum(frozen.values()) > countOf(frozen, plan.pair)) otherPairsNotifiedBefore += 1;
      if (point === 0) atStart += 1;
      else if (point === ops.length - 1) atEnd += 1;
      else inMiddle += 1;
    }

    expect(notifiedBefore / scenarios.length).toBeGreaterThan(0.6);
    expect(otherPairsNotifiedBefore / scenarios.length).toBeGreaterThan(0.5);
    expect(atStart).toBeGreaterThan(0);
    expect(inMiddle).toBeGreaterThan(0);
    expect(atEnd).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Property 18
// ---------------------------------------------------------------------------

describe.each(STORE_IMPLEMENTATIONS)("$name", (implementation) => {
  it("freezes the count of every unsubscribed listener at the unsubscribe point", async () => {
    await fc.assert(
      fc.asyncProperty(arbScenario, async ({ plan, ops, point }) => {
        const { store } = await implementation.create();
        const subscriptions = subscribeScenario(store, plan);
        const stopping = stoppingUnsubscribes(subscriptions);

        const report = await applyOps(store, ops, {
          onProgress: (done) => {
            if (done === point) for (const unsubscribe of stopping) unsubscribe();
          },
        });
        expect(report.failed).toBe(0);

        const frozen = expectedNotifications(ops.slice(0, point));
        const full = expectedNotifications(ops);

        // The pinned `put` after the point makes this a real check.
        expect(countOf(full, plan.pair)).toBeGreaterThan(countOf(frozen, plan.pair));

        for (const { counter: planned } of subscriptions.planned) {
          expect(planned.calls).toBe(countOf(frozen, plan.pair));
        }
        for (const { pair, counter: everyPair } of subscriptions.everyPair) {
          expect(everyPair.calls).toBe(countOf(frozen, pair));
        }
        // Still subscribed, on the same pair: they keep counting through the end.
        expect(subscriptions.early.counter.calls).toBe(countOf(full, plan.pair));
        expect(subscriptions.late.counter.calls).toBe(countOf(full, plan.pair));
      }),
      MAIN_RUNS,
    );
  });

  it("is idempotent: calling a spent unsubscribe function again changes nothing", async () => {
    await fc.assert(
      fc.asyncProperty(arbScenario, async ({ plan, ops, point }) => {
        const { store } = await implementation.create();
        const subscriptions = subscribeScenario(store, plan);
        const stopping = stoppingUnsubscribes(subscriptions);
        const stopAll = () => {
          for (const unsubscribe of stopping) expect(unsubscribe).not.toThrow();
        };

        await applyOps(store, ops, {
          onProgress: (done) => {
            if (done !== point) return;
            stopAll();
            stopAll();
            stopAll();
          },
        });
        stopAll(); // once more, with the operations done

        const frozen = expectedNotifications(ops.slice(0, point));
        const full = expectedNotifications(ops);
        const expectCounts = (extraPuts: number) => {
          for (const { counter: planned } of subscriptions.planned) {
            expect(planned.calls).toBe(countOf(frozen, plan.pair));
          }
          for (const { pair, counter: everyPair } of subscriptions.everyPair) {
            expect(everyPair.calls).toBe(countOf(frozen, pair));
          }
          // The spent unsubscribe functions must not have removed anyone else.
          expect(subscriptions.early.counter.calls).toBe(countOf(full, plan.pair) + extraPuts);
          expect(subscriptions.late.counter.calls).toBe(countOf(full, plan.pair) + extraPuts);
        };
        expectCounts(0);

        // A write after everything is done still reaches the survivors and nobody else.
        await store.put(plan.pair.profileId, plan.pair.collection, { id: "after-the-run" });
        stopAll();
        expectCounts(1);
      }),
      RUNS,
    );
  });

  it("keeps the other subscription of the same function when one of two is unsubscribed", async () => {
    await fc.assert(
      fc.asyncProperty(arbScenario, fc.boolean(), async ({ plan, ops, point }, dropFirst) => {
        const { store } = await implementation.create();
        const { profileId, collection } = plan.pair;

        // One function, subscribed twice: two subscriptions with two unsubscribe functions.
        const shared = counter();
        const first = store.subscribe(profileId, collection, shared.listener);
        const second = store.subscribe(profileId, collection, shared.listener);
        const dropped = dropFirst ? first : second;
        const kept = dropFirst ? second : first;

        await applyOps(store, ops, {
          onProgress: (done) => {
            if (done === point) dropped();
          },
        });

        const frozen = countOf(expectedNotifications(ops.slice(0, point)), plan.pair);
        const full = countOf(expectedNotifications(ops), plan.pair);
        // Called twice per notification before the point, once per notification after it.
        expect(shared.calls).toBe(frozen + full);
        expect(full).toBeGreaterThan(frozen);

        // Dropping the same subscription again must not drop the other one.
        dropped();
        await store.put(profileId, collection, { id: "after-the-run" });
        expect(shared.calls).toBe(frozen + full + 1);

        kept();
        await store.put(profileId, collection, { id: "after-the-last-unsubscribe" });
        expect(shared.calls).toBe(frozen + full + 1);
      }),
      RUNS,
    );
  });

  it("is safe to unsubscribe from inside the listener, which is then never called again", async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...OP_PAIRS), arbStoreOps, fc.integer({ min: 1, max: 3 }), async (pair, randomOps, limit) => {
        const { store } = await implementation.create();
        // At least four puts on the pair, so it is notified more than `limit` times.
        const ops = [...randomOps, ...Array.from({ length: 4 }, (_, index) => anchorPut(pair, `tail-${index}`))];

        const early = subscribeCounting(store, pair);
        let threwInsideListener = false;
        const self = counter((calls) => {
          if (calls !== limit) return;
          try {
            unsubscribeSelf();
          } catch {
            threwInsideListener = true;
          }
        });
        const unsubscribeSelf = store.subscribe(pair.profileId, pair.collection, self.listener);
        const late = subscribeCounting(store, pair);

        const report = await applyOps(store, ops);
        expect(report.failed).toBe(0);

        const full = countOf(expectedNotifications(ops), pair);
        expect(full).toBeGreaterThan(limit);

        expect(threwInsideListener).toBe(false);
        // Called up to its `limit`-th call, which is the one that unsubscribed it.
        expect(self.calls).toBe(limit);
        // Unsubscribing in the middle of a notification does not skip anyone else.
        expect(early.counter.calls).toBe(full);
        expect(late.counter.calls).toBe(full);

        expect(unsubscribeSelf).not.toThrow();
        await store.put(pair.profileId, pair.collection, { id: "after-the-run" });
        expect(self.calls).toBe(limit);
        expect(early.counter.calls).toBe(full + 1);
        expect(late.counter.calls).toBe(full + 1);
      }),
      RUNS,
    );
  });
});
