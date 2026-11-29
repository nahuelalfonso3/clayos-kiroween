import type { StoreListener, Unsubscribe } from "./types";

/**
 * The listener registry both store implementations share (Requirements 11.15,
 * 11.18, 11.19).
 *
 * Listeners are registered per `(profile, collection)` pair. The registry is a
 * nested `Map` (profile, then collection), so ids that contain `:` or any other
 * character can never collide, and no key encoding is needed.
 *
 * Semantics:
 * - `notify` calls the listeners of exactly one pair, in registration order.
 * - Subscribing the same function twice makes two subscriptions, each with its
 *   own unsubscribe function, and the function is called twice per notification.
 * - `notify` iterates over a snapshot. A listener that subscribes during a
 *   notification is first called by the next one. A listener that is
 *   unsubscribed during a notification (by itself or by an earlier listener) is
 *   not called afterwards, because an unsubscribed listener receives no further
 *   notifications (Requirement 11.19).
 * - A listener that throws, or returns a promise that rejects, is isolated: the
 *   remaining listeners still run and `notify` never throws, so the write that
 *   triggered it still succeeds.
 * - Unsubscribe functions are idempotent.
 */
export interface ListenerRegistry {
  subscribe(profileId: string, collection: string, listener: StoreListener): Unsubscribe;
  notify(profileId: string, collection: string): void;
}

/** One subscription. Distinct objects keep two subscriptions of one function apart. */
type Subscription = { readonly listener: StoreListener; active: boolean };

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

export function createListenerRegistry(): ListenerRegistry {
  // profileId -> collection -> subscriptions (a Set iterates in insertion order).
  const byProfile = new Map<string, Map<string, Set<Subscription>>>();

  return {
    subscribe(profileId, collection, listener) {
      const subscription: Subscription = { listener, active: true };

      let byCollection = byProfile.get(profileId);
      if (byCollection === undefined) {
        byCollection = new Map();
        byProfile.set(profileId, byCollection);
      }
      let subscriptions = byCollection.get(collection);
      if (subscriptions === undefined) {
        subscriptions = new Set();
        byCollection.set(collection, subscriptions);
      }
      subscriptions.add(subscription);

      return () => {
        if (!subscription.active) return;
        subscription.active = false;
        // Drop emptied maps so unsubscribed pairs do not accumulate.
        const current = byProfile.get(profileId)?.get(collection);
        current?.delete(subscription);
        if (current?.size === 0) {
          const collections = byProfile.get(profileId);
          collections?.delete(collection);
          if (collections?.size === 0) byProfile.delete(profileId);
        }
      };
    },

    notify(profileId, collection) {
      const subscriptions = byProfile.get(profileId)?.get(collection);
      if (subscriptions === undefined) return;

      for (const subscription of [...subscriptions]) {
        if (!subscription.active) continue;
        try {
          const result: unknown = subscription.listener(collection);
          // An async listener is assignable to `() => void`; keep its rejection
          // from becoming an unhandled rejection.
          if (isThenable(result)) result.then(undefined, () => {});
        } catch {
          // Isolated on purpose: one failing listener must not stop the others
          // or fail the write that triggered the notification.
        }
      }
    },
  };
}
