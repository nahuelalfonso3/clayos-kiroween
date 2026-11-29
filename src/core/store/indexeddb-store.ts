import {
  assertFeedable,
  assertWritable,
  checkDefine,
  validateCollectionSchema,
  validateRecord,
} from "./guards";
import { ALL_SCHEMAS_PREFIX, collectionPrefix, parseSchemaKey, recordKey, schemaKey } from "./keys";
import { createListenerRegistry, type ListenerRegistry } from "./listeners";
import {
  CollectionSchemaSchema,
  StoreError,
  type CollectionSchema,
  type DataStore,
  type RecordId,
  type StorageBackend,
  type StoreListener,
  type StoreRecord,
  type SystemSourceFeed,
  type Unsubscribe,
} from "./types";

/**
 * A `DataStore` and `SystemSourceFeed` over an injected `StorageBackend`
 * (Requirements 2.2, 11.1, 11.2, 11.3, 11.5, 11.12, 11.20, 11.25).
 *
 * This file is written only against the `StorageBackend` interface. It never
 * touches a browser storage global, so it runs unchanged over `MemoryBackend` in
 * tests and over the idb-keyval backend in the browser. It follows the same
 * contract as `InMemoryStore`, and applies the shared rules of `guards.ts` in
 * the order that file documents, so both stores report the same error code for
 * the same mistake.
 *
 * ## What lives where
 * - Records: one backend entry per record under `recordKey(profile, collection, id)`.
 * - App collection schemas: one backend entry per collection under `schemaKey(...)`,
 *   a reserved namespace that record keys can never reach (see `keys.ts`).
 * - System sources are declared by the caller of {@link IndexedDbStoreAdapter.open}
 *   for every profile and are never persisted. Only their records are.
 * - The schema map (`profile -> collection -> schema`) lives in memory and is
 *   filled from the backend by `open`, so `listCollections` and the guards stay
 *   synchronous.
 *
 * ## Guards run at call time, backend work runs in order
 * Every operation applies its guards, validates its input and copies it
 * synchronously, before any `await`, as `InMemoryStore` does. A caller that
 * changes its record right after `put` cannot change what is stored, and
 * `put(...)` on an undefined collection rejects `unknown_collection` even if the
 * collection is defined a moment later. Only the backend I/O is queued. `put`
 * and `remove` check their collection once more when their turn comes, because
 * a define ahead of them in the queue may have been rolled back (see below).
 * `read` checks only then, so an unknown collection reads as `[]`.
 *
 * ## One queue, first in first out
 * All backend work (schema writes, `put`, `remove`, `feed`, and `read`) runs
 * through a single promise queue per adapter instance. Operations therefore never
 * interleave: a `read` sees the state between two whole operations and never half
 * of a `feed`, `put` then `read` without an `await` sees the put, and the
 * existence check in `remove` cannot race another write. The queue is per
 * instance. Two adapters over one backend (two tabs) are not coordinated, and
 * notifications are in-process only (cross-tab sync is out of scope).
 * A listener may call the store from inside a notification: that work is queued
 * behind the operation being notified, and nothing awaits the listener.
 *
 * ## `defineCollection` is synchronous, persistence is not
 * `defineCollection` validates, checks the rules and updates the in-memory map
 * before it returns, so `listCollections` shows the collection immediately. The
 * write of its schema is queued. Every later operation starts after that write
 * (it is ahead of them in the queue), so `put` and `read` "await the pending
 * schema write" without any extra bookkeeping.
 *
 * If the write fails, the schema must not stay in memory only, or memory and disk
 * would disagree after a restart. The queued task therefore:
 * 1. rolls the in-memory definition back, and
 * 2. keeps a `storage_failed` `StoreError` (the first one, if several) as a
 *    deferred failure.
 *
 * The task never rejects, so a failed define cannot become an unhandled
 * rejection. The deferred failure is thrown once, by the next `put`, `remove`,
 * `feed` or `read` that reaches the front of the queue, before it touches the
 * backend (so that operation changes nothing). Operations after it see the
 * rolled-back state, for example `unknown_collection` for a `put` on the
 * collection whose define failed. An operation rejected by a guard at call time
 * never enters the queue and does not consume the deferred failure.
 *
 * ## Errors
 * Guard errors (`invalid_input`, `unknown_collection`, `system_source_read_only`,
 * `collection_conflict`) pass through unchanged. Anything the backend throws or
 * rejects with is wrapped as `StoreError("storage_failed")` with the original
 * error as `cause`. Messages name the action, never a payload.
 *
 * ## Other decisions
 * - `read` returns the records in the backend's key order (ascending encoded
 *   `id` for `MemoryBackend` and IndexedDB), not insertion order. Callers that
 *   need an order sort. Every record is copied on the way out, so the result
 *   does not depend on whether the backend copies.
 * - After reopening, app collections are listed in backend key order (by
 *   profile, then collection name), because the definition order is not
 *   persisted. Within one session they are listed in definition order.
 * - `feed` writes the new snapshot first and then deletes the keys that are not
 *   in it. If the backend fails midway, the collection holds old and new records
 *   together, never fewer records than before. The snapshot is de-duplicated by
 *   `id`, last one wins.
 * - `open` fails with `storage_failed` on a corrupt persisted schema (it does not
 *   parse, is marked `systemSource`, or does not match its key). Opening over
 *   data this adapter cannot trust is safer than guessing. A valid persisted app
 *   schema with the same name as a declared system source is ignored: the system
 *   source wins.
 */

export interface IndexedDbStoreOptions {
  /** Declared for every profile, listed first, in this order. Each must have `systemSource: true`. */
  systemSources: readonly CollectionSchema[];
}

type SchemasByProfile = Map<string, Map<string, CollectionSchema>>;

function copySchema(schema: CollectionSchema): CollectionSchema {
  return { name: schema.name, fields: [...schema.fields], systemSource: schema.systemSource };
}

function storageFailed(action: string, cause: unknown): StoreError {
  return new StoreError("storage_failed", `Storage failed while ${action}.`, { cause });
}

/** Runs `call` so that a synchronous throw becomes a rejection like any other. */
async function attempt<T>(call: () => Promise<T>): Promise<T> {
  return call();
}

/**
 * Waits for every operation to settle, then throws the first failure. Unlike
 * `Promise.all`, it never returns while a straggler is still writing, so the
 * queue's one-at-a-time guarantee holds when a batch fails.
 */
async function settleAll(operations: Promise<unknown>[]): Promise<void> {
  const results = await Promise.allSettled(operations);
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
  }
}

function ignore(): void {}

/** Validates the declared system sources and returns copies in declaration order. */
function validateSystemSources(input: readonly CollectionSchema[]): CollectionSchema[] {
  const names = new Set<string>();
  return input.map((source) => {
    const schema = validateCollectionSchema(source);
    if (!schema.systemSource) {
      throw new StoreError("invalid_input", "Every system source must be declared with systemSource: true.");
    }
    if (names.has(schema.name)) {
      throw new StoreError("invalid_input", "System source names must be unique.");
    }
    names.add(schema.name);
    return schema;
  });
}

/** Reads and validates every persisted app collection schema. See "Other decisions" above. */
async function loadPersistedSchemas(backend: StorageBackend, systemNames: ReadonlySet<string>): Promise<SchemasByProfile> {
  let entries: Array<[string, unknown]>;
  try {
    const keys = await backend.keys(ALL_SCHEMAS_PREFIX);
    const values = await Promise.all(keys.map((key) => attempt(() => backend.get(key))));
    entries = keys.map((key, index): [string, unknown] => [key, values[index]]);
  } catch (cause) {
    throw storageFailed("loading the collection schemas", cause);
  }

  const schemas: SchemasByProfile = new Map();
  for (const [key, value] of entries) {
    if (value === undefined) continue; // deleted between `keys` and `get`
    const location = parseSchemaKey(key);
    const parsed = CollectionSchemaSchema.safeParse(value);
    if (
      location === null ||
      !parsed.success ||
      parsed.data.systemSource ||
      parsed.data.name !== location.collection
    ) {
      throw new StoreError("storage_failed", "A stored collection schema is corrupt.");
    }
    if (systemNames.has(location.collection)) continue; // the system source wins

    let forProfile = schemas.get(location.profileId);
    if (forProfile === undefined) {
      forProfile = new Map();
      schemas.set(location.profileId, forProfile);
    }
    forProfile.set(parsed.data.name, parsed.data);
  }
  return schemas;
}

export class IndexedDbStoreAdapter implements DataStore, SystemSourceFeed {
  readonly #backend: StorageBackend;
  readonly #systemSources: readonly CollectionSchema[];
  readonly #systemByName: ReadonlyMap<string, CollectionSchema>;
  readonly #appSchemas: SchemasByProfile;
  readonly #listeners: ListenerRegistry = createListenerRegistry();
  /** The end of the queue. It always resolves, so one failed task never blocks the next. */
  #tail: Promise<void> = Promise.resolve();
  /** A failed schema write waiting to be thrown by the next queued operation. */
  #deferredFailure: StoreError | undefined;

  private constructor(
    backend: StorageBackend,
    systemSources: readonly CollectionSchema[],
    appSchemas: SchemasByProfile,
  ) {
    this.#backend = backend;
    this.#systemSources = systemSources;
    this.#systemByName = new Map(systemSources.map((source) => [source.name, source]));
    this.#appSchemas = appSchemas;
  }

  /**
   * Opens the store over `backend`: validates the system sources
   * (`invalid_input`) and loads the persisted collection schemas
   * (`storage_failed` when the backend fails or a stored schema is corrupt).
   */
  static async open(backend: StorageBackend, options: IndexedDbStoreOptions): Promise<IndexedDbStoreAdapter> {
    const systemSources = validateSystemSources(options.systemSources);
    const systemNames = new Set(systemSources.map((source) => source.name));
    const appSchemas = await loadPersistedSchemas(backend, systemNames);
    return new IndexedDbStoreAdapter(backend, systemSources, appSchemas);
  }

  // -------------------------------------------------------------------------
  // Collections (synchronous, in memory)
  // -------------------------------------------------------------------------

  listCollections(profileId: string): CollectionSchema[] {
    const appSchemas = this.#appSchemas.get(profileId)?.values() ?? [];
    return [...this.#systemSources, ...appSchemas].map(copySchema);
  }

  defineCollection(profileId: string, schema: CollectionSchema): void {
    const incoming = validateCollectionSchema(schema);
    if (checkDefine(this.#lookup(profileId, incoming.name), incoming) === "noop") return;

    let forProfile = this.#appSchemas.get(profileId);
    if (forProfile === undefined) {
      forProfile = new Map();
      this.#appSchemas.set(profileId, forProfile);
    }
    forProfile.set(incoming.name, incoming);

    const key = schemaKey(profileId, incoming.name);
    const stored = copySchema(incoming);
    // The task handles its own failure, so the promise it returns never rejects.
    void this.#enqueue(async () => {
      try {
        await this.#backend.set(key, stored);
      } catch (cause) {
        this.#rollbackDefine(profileId, incoming);
        this.#deferredFailure ??= storageFailed("saving a collection schema", cause);
      }
    });
  }

  // -------------------------------------------------------------------------
  // Records
  // -------------------------------------------------------------------------

  async read(profileId: string, collection: string): Promise<StoreRecord[]> {
    const prefix = collectionPrefix(profileId, collection);

    return this.#run(async () => {
      // An unknown collection reads as empty. Checked here, after any pending
      // schema write has finished, so a rolled-back define reads as unknown.
      if (this.#lookup(profileId, collection) === undefined) return [];
      return this.#backendCall("reading a collection", async () => {
        const keys = await this.#backend.keys(prefix);
        const values = await Promise.all(keys.map((key) => attempt(() => this.#backend.get(key))));
        return values
          .filter((value) => value !== undefined) // deleted between `keys` and `get`
          .map((value) => structuredClone(value) as StoreRecord);
      });
    });
  }

  async put(profileId: string, collection: string, record: StoreRecord): Promise<void> {
    assertWritable(collection, this.#lookup(profileId, collection));
    const stored = validateRecord(record);
    const key = recordKey(profileId, collection, stored.id);

    await this.#run(async () => {
      // Checked again: a define queued ahead of this put may have been rolled back.
      assertWritable(collection, this.#lookup(profileId, collection));
      await this.#backendCall("saving a record", () => this.#backend.set(key, stored));
      this.#listeners.notify(profileId, collection);
    });
  }

  async remove(profileId: string, collection: string, id: RecordId): Promise<void> {
    assertWritable(collection, this.#lookup(profileId, collection));
    const key = recordKey(profileId, collection, id);

    await this.#run(async () => {
      assertWritable(collection, this.#lookup(profileId, collection)); // see `put`
      const existed = await this.#backendCall("removing a record", async () => {
        if ((await this.#backend.get(key)) === undefined) return false;
        await this.#backend.delete(key);
        return true;
      });
      // Removing a missing id changes nothing, so it notifies no one.
      if (existed) this.#listeners.notify(profileId, collection);
    });
  }

  subscribe(profileId: string, collection: string, listener: StoreListener): Unsubscribe {
    return this.#listeners.subscribe(profileId, collection, listener);
  }

  // -------------------------------------------------------------------------
  // Privileged surface
  // -------------------------------------------------------------------------

  async feed(profileId: string, collection: string, records: StoreRecord[]): Promise<void> {
    assertFeedable(collection, this.#lookup(profileId, collection));

    // Validate everything before the first write, so a bad record changes nothing.
    // A key is one record id, so de-duplicating by key de-duplicates by id (last wins).
    const snapshot = new Map<string, StoreRecord>();
    for (const record of records) {
      const valid = validateRecord(record);
      snapshot.set(recordKey(profileId, collection, valid.id), valid);
    }
    const prefix = collectionPrefix(profileId, collection);

    await this.#run(async () => {
      await this.#backendCall("filling a system source", async () => {
        await settleAll([...snapshot].map(([key, record]) => attempt(() => this.#backend.set(key, record))));
        const existing = await this.#backend.keys(prefix);
        const stale = existing.filter((key) => !snapshot.has(key));
        await settleAll(stale.map((key) => attempt(() => this.#backend.delete(key))));
      });
      this.#listeners.notify(profileId, collection);
    });
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  /** The schema this adapter holds for a collection: a system source first, then an app collection. */
  #lookup(profileId: string, collection: string): CollectionSchema | undefined {
    return this.#systemByName.get(collection) ?? this.#appSchemas.get(profileId)?.get(collection);
  }

  /** Undoes a define whose schema could not be persisted, unless something else replaced it. */
  #rollbackDefine(profileId: string, defined: CollectionSchema): void {
    const forProfile = this.#appSchemas.get(profileId);
    if (forProfile === undefined || forProfile.get(defined.name) !== defined) return;
    forProfile.delete(defined.name);
    if (forProfile.size === 0) this.#appSchemas.delete(profileId);
  }

  /** Appends a task to the queue. `task` starts after every earlier task has finished. */
  #enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(task);
    this.#tail = result.then(ignore, ignore);
    return result;
  }

  /** Queues an operation that first reports a deferred schema-write failure, once, instead of running. */
  #run<T>(task: () => Promise<T>): Promise<T> {
    return this.#enqueue(async () => {
      const failure = this.#deferredFailure;
      if (failure !== undefined) {
        this.#deferredFailure = undefined;
        throw failure;
      }
      return task();
    });
  }

  /** Runs backend work and wraps whatever it throws as `storage_failed`. */
  async #backendCall<T>(action: string, call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (cause) {
      throw storageFailed(action, cause);
    }
  }
}
