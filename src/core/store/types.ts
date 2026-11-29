import { z } from "zod";

/**
 * Types, schemas and errors for the local-first data store (Requirement 11).
 *
 * This file holds no behavior beyond the Zod schemas and the `StoreError` class.
 * `InMemoryStore` and `IndexedDbStoreAdapter` implement `DataStore` and
 * `SystemSourceFeed`; the IndexedDB adapter is written only against the
 * `StorageBackend` interface and never names the `indexedDB` global, so browser
 * storage stays at the edge of the core (Requirement 2.2).
 */

// ---------------------------------------------------------------------------
// Records and collections
// ---------------------------------------------------------------------------

export type RecordId = string;

/** A stored record: a string `id` plus JSON-serializable fields (Requirement 11.5). */
export type StoreRecord = { id: RecordId } & Record<string, unknown>;

/**
 * Describes one collection of a profile. It is both the input to
 * `defineCollection` and the descriptor `listCollections` returns, so a defined
 * schema and its listed descriptor compare equal (Requirements 11.9, 11.11).
 */
export interface CollectionSchema {
  name: string;
  fields: string[];
  /** `true` for read-only sources such as `news`, which only `SystemSourceFeed` can fill. */
  systemSource: boolean;
}

export interface ProfileSchema {
  profileId: string;
  collections: CollectionSchema[];
}

/**
 * Validates a record before it is written with `put` (and before a feed).
 *
 * The `id` must be a string and every other field must be JSON, so a stored
 * record survives `JSON.stringify` / `JSON.parse` unchanged. An explicit
 * `undefined`, `NaN`, a `Date` or a class instance is rejected rather than
 * silently dropped or altered by serialization. The parsed result is a fresh
 * copy of the input.
 */
export const StoreRecordSchema = z.object({ id: z.string() }).catchall(z.json());

/**
 * Validates a collection schema before `defineCollection`. Strict: a key outside
 * `name`, `fields` and `systemSource` is rejected, never ignored.
 */
export const CollectionSchemaSchema = z.strictObject({
  name: z.string().min(1),
  fields: z.array(z.string().min(1)),
  systemSource: z.boolean(),
});

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------

/** A plain function, so the store stays framework-free. Receives the collection name. */
export type StoreListener = (collection: string) => void;
export type Unsubscribe = () => void;

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** Typed, discriminated error codes. The store never throws or rejects with a string. */
export type StoreErrorCode =
  /** `put`/`remove`/`defineCollection` targeting a system source. */
  | "system_source_read_only"
  /** `defineCollection` with a schema that differs from the existing one of that name. */
  | "collection_conflict"
  /** An operation on a collection that was never defined. */
  | "unknown_collection"
  /** `put` or `feed` got a malformed record, or `defineCollection` a malformed schema. */
  | "invalid_input"
  /** The storage backend failed (for example an IndexedDB error). */
  | "storage_failed";

export class StoreError extends Error {
  override readonly name = "StoreError";

  constructor(
    readonly code: StoreErrorCode,
    message: string,
    /** Pass the original error as `cause` when wrapping a backend failure. */
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

// ---------------------------------------------------------------------------
// App-facing surface
// ---------------------------------------------------------------------------

/**
 * The surface handed to apps. It has no way to fill a system source
 * (Requirements 11.21, 11.22).
 *
 * `listCollections` and `defineCollection` are synchronous. Because
 * `defineCollection` returns `void`, a rejected define (`collection_conflict`,
 * `system_source_read_only`) surfaces as a synchronous throw of a `StoreError`.
 * `read`, `put` and `remove` are async and reject with a `StoreError`.
 */
export interface DataStore {
  /** The collections of a profile: name, field names and the system-source flag (Requirements 11.9, 11.11). */
  listCollections(profileId: string): CollectionSchema[];

  /**
   * Creates a typed collection in a profile (Requirement 11.10). A no-op for an
   * equal schema; throws `collection_conflict` for a different schema of the same
   * name, and `system_source_read_only` for a system-source name or schema.
   */
  defineCollection(profileId: string, schema: CollectionSchema): void;

  /**
   * All records of a collection (Requirement 11.7). There is no single-record
   * `get`. An unknown collection reads as an empty list rather than throwing.
   */
  read(profileId: string, collection: string): Promise<StoreRecord[]>;

  /** Upserts a record by `id` (Requirement 11.5). Rejects system sources (11.6) and unknown collections. */
  put(profileId: string, collection: string, record: StoreRecord): Promise<void>;

  /** Deletes the record with that id (Requirement 11.12). Rejects system sources (11.13) and unknown collections. */
  remove(profileId: string, collection: string, id: RecordId): Promise<void>;

  /** Registers a listener for one `(profile, collection)` pair (Requirement 11.15). */
  subscribe(profileId: string, collection: string, listener: StoreListener): Unsubscribe;
}

// ---------------------------------------------------------------------------
// Privileged surface
// ---------------------------------------------------------------------------

/**
 * The only way to fill a system source. NOT handed to apps: the store bootstrap
 * keeps it for system wiring (Requirements 11.20 to 11.22).
 */
export interface SystemSourceFeed {
  /** Replaces the collection's records with the fed snapshot and notifies its subscribers in that profile. */
  feed(profileId: string, collection: string, records: StoreRecord[]): Promise<void>;
}

// ---------------------------------------------------------------------------
// Storage backend
// ---------------------------------------------------------------------------

/**
 * The only thing `IndexedDbStoreAdapter` depends on: a namespaced async
 * key-value store. `MemoryBackend` implements it over a `Map`; a factory outside
 * `src/core/` implements it over idb-keyval.
 */
export interface StorageBackend {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  /** Every key that starts with `prefix`. */
  keys(prefix: string): Promise<string[]>;
}
