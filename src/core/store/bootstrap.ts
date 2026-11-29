import { IndexedDbStoreAdapter } from "./indexeddb-store";
import { InMemoryStore } from "./memory-store";
import type {
  CollectionSchema,
  DataStore,
  RecordId,
  StorageBackend,
  StoreListener,
  StoreRecord,
  SystemSourceFeed,
} from "./types";

/**
 * The store bootstrap: the privileged composition edge that builds a store and
 * decides who receives which face of it (Requirements 11.4, 11.21, 11.22).
 *
 * `InMemoryStore` and `IndexedDbStoreAdapter` each implement both `DataStore`
 * and `SystemSourceFeed`. Handing an app the implementation itself would let it
 * call `feed`, so `bootstrapStore` splits it in two:
 * - `store` is the app-facing `DataStore` face. A new frozen object that holds
 *   only the six `DataStore` methods, so `"feed" in store` is `false`, and the
 *   implementation cannot be reached through it (no property, no prototype).
 * - `feed` is the privileged `SystemSourceFeed` face, kept by system wiring
 *   (for example the `/api/news` client in a later spec) and never given to apps.
 *
 * This file is also where the system sources are declared. `news` exists in
 * every Profile, including a new "Start your own" Profile, because the store is
 * built with it declared, never because an app defined it.
 */

// ---------------------------------------------------------------------------
// System sources
// ---------------------------------------------------------------------------

/** A collection schema that cannot be changed, at runtime as well as in the type. */
function frozenSchema(schema: CollectionSchema): Readonly<CollectionSchema> {
  // `Object.freeze` types the array as readonly; the field keeps `string[]` so the
  // constant can be passed wherever a `CollectionSchema` is expected. Writes throw.
  return Object.freeze({
    name: schema.name,
    fields: Object.freeze([...schema.fields]) as string[],
    systemSource: schema.systemSource,
  });
}

/**
 * The Hacker News digest: the one system source of the hackathon, fed by
 * `/api/news`. The fields are the ones Dev News reads (`title`, `summary` and
 * `source` in the cards block of `example-dev-news.json`) plus the story `url`.
 *
 * Frozen. The stores are given copies, so nobody can change the declaration
 * every Profile is built from.
 */
export const NEWS_COLLECTION: Readonly<CollectionSchema> = frozenSchema({
  name: "news",
  fields: ["title", "summary", "source", "url"],
  systemSource: true,
});

/** Every system source declared in every Profile, in declaration order. */
export const SYSTEM_SOURCES: readonly Readonly<CollectionSchema>[] = Object.freeze([NEWS_COLLECTION]);

/** Fresh, unfrozen copies of the system sources, to hand to a store constructor. */
function copySystemSources(): CollectionSchema[] {
  return SYSTEM_SOURCES.map((source) => structuredClone(source));
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

/** The two faces of one store. `store` goes to apps; `feed` stays with system wiring. */
export interface StoreBootstrap {
  readonly store: DataStore;
  readonly feed: SystemSourceFeed;
}

/**
 * Splits one store implementation into its app-facing and privileged faces.
 *
 * `store` forwards exactly `listCollections`, `defineCollection`, `read`, `put`,
 * `remove` and `subscribe`; `feed` forwards exactly `feed`. Both are frozen, so an
 * app cannot replace a method, and each forwarder is a closure, so it works when
 * detached from its object (`const { read } = store`). Neither face is the
 * implementation, extends it, or exposes it through a property.
 *
 * The caller still holds `implementation`; this is the privileged side. Pass the
 * returned `store` to apps and never pass `implementation`.
 */
export function bootstrapStore(implementation: DataStore & SystemSourceFeed): StoreBootstrap {
  const store: DataStore = Object.freeze({
    listCollections: (profileId: string) => implementation.listCollections(profileId),
    defineCollection: (profileId: string, schema: CollectionSchema) =>
      implementation.defineCollection(profileId, schema),
    read: (profileId: string, collection: string) => implementation.read(profileId, collection),
    put: (profileId: string, collection: string, record: StoreRecord) =>
      implementation.put(profileId, collection, record),
    remove: (profileId: string, collection: string, id: RecordId) =>
      implementation.remove(profileId, collection, id),
    subscribe: (profileId: string, collection: string, listener: StoreListener) =>
      implementation.subscribe(profileId, collection, listener),
  });

  const feed: SystemSourceFeed = Object.freeze({
    feed: (profileId: string, collection: string, records: StoreRecord[]) =>
      implementation.feed(profileId, collection, records),
  });

  return Object.freeze({ store, feed });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A new in-memory store with `news` declared in every Profile. For tests and the default shell. */
export function createInMemoryStore(): StoreBootstrap {
  return bootstrapStore(new InMemoryStore({ systemSources: copySystemSources() }));
}

/**
 * A new store over a `StorageBackend` with `news` declared in every Profile.
 * Reopening the same backend restores the app collections defined before.
 * Rejects with `StoreError("storage_failed")` if the backend fails while opening.
 *
 * The backend is injected: the shell passes the idb-keyval one; core never names
 * the `indexedDB` global (Requirement 2.2).
 */
export async function createIndexedDbStore(backend: StorageBackend): Promise<StoreBootstrap> {
  return bootstrapStore(await IndexedDbStoreAdapter.open(backend, { systemSources: copySystemSources() }));
}
