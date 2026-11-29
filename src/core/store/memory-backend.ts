import type { StorageBackend } from "./types";

/**
 * A `StorageBackend` over a plain `Map`, for tests and for running
 * `IndexedDbStoreAdapter` without a browser (Requirements 2.2, 11.2).
 *
 * It behaves like a real backend would:
 * - Values are copied with `structuredClone` on `set` and on `get`, so a caller
 *   can neither change a stored value later nor change it through what `get`
 *   returned. A value that cannot be cloned (a function, for example) makes
 *   `set` reject, as IndexedDB would.
 * - `get` resolves `undefined` for a missing key; `delete` of a missing key is a
 *   no-op.
 * - `keys(prefix)` resolves the matching keys in ascending code-unit order, the
 *   order IndexedDB uses for string keys.
 * - Every method returns a promise, even though nothing here is asynchronous.
 */
export class MemoryBackend implements StorageBackend {
  readonly #entries = new Map<string, unknown>();

  async get(key: string): Promise<unknown> {
    return this.#entries.has(key) ? structuredClone(this.#entries.get(key)) : undefined;
  }

  async set(key: string, value: unknown): Promise<void> {
    // Clone first: if it throws, the previous value stays untouched.
    this.#entries.set(key, structuredClone(value));
  }

  async delete(key: string): Promise<void> {
    this.#entries.delete(key);
  }

  async keys(prefix: string): Promise<string[]> {
    return [...this.#entries.keys()].filter((key) => key.startsWith(prefix)).sort();
  }
}
