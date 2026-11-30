import type { DataStore } from "../../../core/store/types";

/** A DataStore whose reads resolve `[]` and whose writes resolve; subscriptions do nothing. */
export function createStubStore(): DataStore {
  return {
    listCollections: () => [],
    defineCollection: () => undefined,
    read: () => Promise.resolve([]),
    put: () => Promise.resolve(),
    remove: () => Promise.resolve(),
    subscribe: () => () => undefined,
  };
}
