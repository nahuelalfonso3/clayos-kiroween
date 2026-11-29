import { createStore, del, get, keys, set } from "idb-keyval";
import type { StorageBackend } from "../../core/store/types";

/**
 * The `StorageBackend` over IndexedDB, through idb-keyval (Requirements 2.1, 2.2, 11.2).
 *
 * This is the only file in the project that reaches the `indexedDB` global (and
 * only through idb-keyval). `src/core/` never imports it: the core store is
 * written against `StorageBackend`, and the shell passes this backend to
 * `IndexedDbStoreAdapter.open`.
 *
 * ## Lazy
 * idb-keyval's `createStore` does not call `indexedDB.open` itself. It returns
 * a function that opens (and memoizes) the connection on the first `get`,
 * `set`, `delete` or `keys`. So importing this module or calling
 * `createIdbKeyvalBackend` is safe where no `indexedDB` exists (an Astro build,
 * SSR, a Node script); only using the backend there fails. This relies on
 * idb-keyval 6.x behavior, and the unit tests run with `fake-indexeddb`.
 *
 * ## Behaves like `MemoryBackend`
 * - `get` resolves `undefined` for a missing key.
 * - `delete` of a missing key is a no-op.
 * - `keys(prefix)` resolves the matching keys in ascending code-unit order.
 *   IndexedDB already orders string keys that way; the sort is kept so the order
 *   does not depend on how idb-keyval reads them.
 * - Values are not cloned here: IndexedDB's structured clone copies on `set` and
 *   on `get`, and a value it cannot clone (a function, for example) makes `set`
 *   reject, as it does for `MemoryBackend`.
 *
 * ## Errors
 * Nothing is caught or wrapped here. Whatever IndexedDB or idb-keyval throws
 * reaches the caller unchanged, always as a rejection (including a
 * `ReferenceError` when `indexedDB` does not exist); `IndexedDbStoreAdapter`
 * wraps it as a `storage_failed` `StoreError`.
 *
 * ## One object store per database
 * The object store `storeName` is created only when the database `dbName` is
 * first created. Use one `(dbName, storeName)` pair for the lifetime of a
 * database; opening an existing database with another `storeName` makes every
 * operation reject.
 */
export function createIdbKeyvalBackend(dbName: string, storeName: string): StorageBackend {
  const store = createStore(dbName, storeName);

  // Every method is `async`, so a synchronous throw from idb-keyval (for example
  // a `ReferenceError` when there is no `indexedDB`) becomes a rejection, as
  // `StorageBackend` promises and as `MemoryBackend` behaves.
  return {
    async get(key) {
      return get<unknown>(key, store);
    },
    async set(key, value) {
      return set(key, value, store);
    },
    async delete(key) {
      return del(key, store);
    },
    async keys(prefix) {
      const all = await keys(store);
      // IndexedDB keys can also be numbers, dates, binary or arrays; the store only writes strings.
      return all.filter((key): key is string => typeof key === "string" && key.startsWith(prefix)).sort();
    },
  };
}
