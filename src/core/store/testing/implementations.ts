import { createInMemoryStore, createIndexedDbStore, type StoreBootstrap } from "../bootstrap";
import { MemoryBackend } from "../memory-backend";

/**
 * The shared store contract harness: every store implementation, built the same
 * way, so one property test can hold all of them to the same contract
 * (Requirements 11.2, 11.25).
 *
 * Usage in a store property test (`*.prop.test.ts`):
 *
 * ```ts
 * describe.each(STORE_IMPLEMENTATIONS)("$name", (implementation) => {
 *   it("...", async () => {
 *     await fc.assert(fc.asyncProperty(arbRecord, async (record) => {
 *       const { store, feed } = await implementation.create(); // fresh per run
 *       ...
 *     }), { numRuns: 100 });
 *   });
 * });
 * ```
 *
 * Call `create()` inside the property body, once per generated case, so no case
 * sees the state a previous case left behind.
 *
 * Exports
 * - `StoreImplementation`: `{ name, create }`. `name` labels the `describe`
 *   block (`"$name"` in `describe.each`). `create()` is async because the
 *   IndexedDB adapter opens asynchronously; the in-memory entry resolves at once.
 * - `STORE_IMPLEMENTATIONS`: `InMemoryStore` and `IndexedDbStoreAdapter` over a
 *   `MemoryBackend`, in that order.
 *
 * What `create()` returns
 * - A new `StoreBootstrap`, `{ store, feed }`, built through `bootstrapStore`
 *   (via `createInMemoryStore` and `createIndexedDbStore`). `store` is the
 *   app-facing `DataStore` face, `feed` the privileged `SystemSourceFeed` face.
 * - Every call is independent: its own state, its own backend, no shared
 *   listeners. `news` is declared in every Profile, as in production.
 *
 * This is test support: nothing outside `*.test.ts` files imports it.
 */

export interface StoreImplementation {
  /** A label for test output, for example `"InMemoryStore"`. */
  readonly name: string;
  /** Builds a fresh, independent store with `news` declared. */
  readonly create: () => Promise<StoreBootstrap>;
}

export const STORE_IMPLEMENTATIONS: readonly StoreImplementation[] = [
  {
    name: "InMemoryStore",
    create: async () => createInMemoryStore(),
  },
  {
    name: "IndexedDbStoreAdapter (MemoryBackend)",
    // A new `MemoryBackend` per call, so two stores never share storage.
    create: () => createIndexedDbStore(new MemoryBackend()),
  },
];
