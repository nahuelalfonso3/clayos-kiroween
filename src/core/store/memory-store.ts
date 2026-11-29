import {
  assertFeedable,
  assertWritable,
  checkDefine,
  validateCollectionSchema,
  validateRecord,
} from "./guards";
import { createListenerRegistry } from "./listeners";
import {
  StoreError,
  type CollectionSchema,
  type DataStore,
  type RecordId,
  type StoreListener,
  type StoreRecord,
  type SystemSourceFeed,
  type Unsubscribe,
} from "./types";

/**
 * `InMemoryStore`: the `DataStore` and `SystemSourceFeed` over plain `Map`s
 * (Requirements 11.1, 11.2). It is the default store for tests and the
 * reference for the contract `IndexedDbStoreAdapter` must also satisfy
 * (Requirement 11.25). It cannot fail on I/O.
 *
 * Construction
 * - `new InMemoryStore({ systemSources })` takes the system sources the
 *   privileged bootstrap declares (for example `news`). Each one is checked with
 *   `CollectionSchemaSchema` and must have `systemSource: true`; a malformed
 *   schema, a schema with `systemSource: false`, or two sources with the same
 *   name make the constructor throw `StoreError("invalid_input")`. The store
 *   keeps its own copy, so changing the array or its schemas afterwards has no
 *   effect.
 * - The sources are listed in every Profile automatically, including a Profile
 *   id the store has never seen (Requirements 11.4, 11.9).
 *
 * Collections and records
 * - State is keyed by profile id in nested `Map`s, never in joined strings, so
 *   ids that contain `:` cannot collide and Profiles are isolated
 *   (Requirements 11.3, 11.8).
 * - `listCollections(profileId)` returns copies, so a caller cannot change the
 *   store through them. The order is stable: the system sources first, in
 *   declaration order, then the app collections of that Profile in the order
 *   they were first defined.
 * - `read` returns copies of the records, in insertion order: the order of the
 *   first `put` of each id (an upsert of an existing id keeps its place), or,
 *   for a system source, the order of the last `feed`. Other implementations
 *   promise no order, so callers that need one should sort. A collection that
 *   was never defined reads as `[]`.
 * - Records are copied on write (`validateRecord` returns a fresh copy) and on
 *   read (`structuredClone`), so the store never shares an object with a caller.
 *
 * Operations (the check order is the one documented in `guards.ts`)
 * - `put`: `assertWritable`, then `validateRecord`, then upsert by `id`, then
 *   notify.
 * - `remove`: `assertWritable`, then delete, then notify only if a record was
 *   actually deleted. Removing a missing id resolves with no change and no
 *   notification.
 * - `defineCollection`: `validateCollectionSchema`, then `checkDefine`
 *   (no-op for an equal schema; `collection_conflict` for a different one;
 *   `system_source_read_only` for a system-source name or a schema with
 *   `systemSource: true`). It is synchronous, so a rejection is a synchronous
 *   throw of a `StoreError`.
 * - `feed`: `assertFeedable` (only a declared system source; anything else is
 *   `unknown_collection`), then `validateRecord` for every record (`invalid_input`),
 *   then it replaces the whole snapshot and notifies. Records are de-duplicated
 *   by `id`: the position of the first occurrence is kept and the last one wins.
 *   If any record is invalid nothing changes and nothing is notified.
 *   `feed` to a system source always notifies, even for an empty or unchanged
 *   snapshot.
 *
 * Notifications (Requirements 11.15 to 11.19, 11.23)
 * - A successful `put`, `remove` (that deleted something) or `feed` notifies the
 *   listeners of that exact `(profile, collection)` pair and no others.
 *   Listeners run after the change is committed and before the returned promise
 *   resolves, so a listener that calls `read` sees the new state. A listener
 *   that throws is isolated by the registry and never fails the write.
 * - `subscribe` works for any `(profile, collection)` pair, including a
 *   collection that is not defined yet.
 *
 * The async methods are `async` functions, so every failure is a rejected
 * promise, never a synchronous throw.
 *
 * The class implements `SystemSourceFeed` as well as `DataStore`. Apps must only
 * be handed a facade over the `DataStore` methods (built by the bootstrap), so
 * they never see `feed` (Requirements 11.21, 11.22).
 */

export interface InMemoryStoreOptions {
  /** The system sources to declare in every Profile. Each must have `systemSource: true`. */
  systemSources: CollectionSchema[];
}

/** Everything one Profile holds. Created on the first write, never on a read. */
interface ProfileState {
  /** The app-defined collections, in definition order (a `Map` iterates in insertion order). */
  readonly schemas: Map<string, CollectionSchema>;
  /** collection name -> (record id -> record), for app collections and system sources alike. */
  readonly records: Map<string, Map<RecordId, StoreRecord>>;
}

function copySchema(schema: CollectionSchema): CollectionSchema {
  return { name: schema.name, fields: [...schema.fields], systemSource: schema.systemSource };
}

export class InMemoryStore implements DataStore, SystemSourceFeed {
  /** The system sources, in declaration order. */
  readonly #systemSources: readonly CollectionSchema[];
  readonly #systemByName = new Map<string, CollectionSchema>();
  readonly #profiles = new Map<string, ProfileState>();
  readonly #listeners = createListenerRegistry();

  constructor(options: InMemoryStoreOptions) {
    const sources: CollectionSchema[] = [];
    for (const input of options.systemSources) {
      const source = validateCollectionSchema(input);
      if (!source.systemSource) {
        throw new StoreError(
          "invalid_input",
          `System source ${JSON.stringify(source.name.slice(0, 60))} must be declared with systemSource: true.`,
        );
      }
      if (this.#systemByName.has(source.name)) {
        throw new StoreError(
          "invalid_input",
          `System source ${JSON.stringify(source.name.slice(0, 60))} is declared more than once.`,
        );
      }
      this.#systemByName.set(source.name, source);
      sources.push(source);
    }
    this.#systemSources = sources;
  }

  // -------------------------------------------------------------------------
  // DataStore
  // -------------------------------------------------------------------------

  listCollections(profileId: string): CollectionSchema[] {
    const appSchemas = this.#profiles.get(profileId)?.schemas.values() ?? [];
    return [...this.#systemSources, ...appSchemas].map(copySchema);
  }

  defineCollection(profileId: string, schema: CollectionSchema): void {
    const incoming = validateCollectionSchema(schema);
    const existing = this.#schemaOf(profileId, incoming.name);
    if (checkDefine(existing, incoming) === "noop") return;
    this.#stateOf(profileId).schemas.set(incoming.name, incoming);
  }

  async read(profileId: string, collection: string): Promise<StoreRecord[]> {
    const records = this.#profiles.get(profileId)?.records.get(collection);
    if (records === undefined) return [];
    return [...records.values()].map((record) => structuredClone(record));
  }

  async put(profileId: string, collection: string, record: StoreRecord): Promise<void> {
    assertWritable(collection, this.#schemaOf(profileId, collection));
    const valid = validateRecord(record);
    this.#recordsOf(this.#stateOf(profileId), collection).set(valid.id, valid);
    this.#listeners.notify(profileId, collection);
  }

  async remove(profileId: string, collection: string, id: RecordId): Promise<void> {
    assertWritable(collection, this.#schemaOf(profileId, collection));
    const deleted = this.#profiles.get(profileId)?.records.get(collection)?.delete(id) ?? false;
    if (deleted) this.#listeners.notify(profileId, collection);
  }

  subscribe(profileId: string, collection: string, listener: StoreListener): Unsubscribe {
    return this.#listeners.subscribe(profileId, collection, listener);
  }

  // -------------------------------------------------------------------------
  // SystemSourceFeed
  // -------------------------------------------------------------------------

  async feed(profileId: string, collection: string, records: StoreRecord[]): Promise<void> {
    assertFeedable(collection, this.#systemByName.get(collection));
    if (!Array.isArray(records)) {
      throw new StoreError("invalid_input", "Invalid feed: records must be an array.");
    }
    // Validate everything before touching state, so a bad record changes nothing.
    const snapshot = new Map<RecordId, StoreRecord>();
    for (const input of records) {
      const record = validateRecord(input);
      snapshot.set(record.id, record);
    }
    this.#stateOf(profileId).records.set(collection, snapshot);
    this.#listeners.notify(profileId, collection);
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  /** The schema of a collection in a Profile: a system source first, else an app collection. */
  #schemaOf(profileId: string, collection: string): CollectionSchema | undefined {
    return this.#systemByName.get(collection) ?? this.#profiles.get(profileId)?.schemas.get(collection);
  }

  /** The state of a Profile, created on first use. Only writes call this. */
  #stateOf(profileId: string): ProfileState {
    let state = this.#profiles.get(profileId);
    if (state === undefined) {
      state = { schemas: new Map(), records: new Map() };
      this.#profiles.set(profileId, state);
    }
    return state;
  }

  #recordsOf(state: ProfileState, collection: string): Map<RecordId, StoreRecord> {
    let records = state.records.get(collection);
    if (records === undefined) {
      records = new Map();
      state.records.set(collection, records);
    }
    return records;
  }
}
