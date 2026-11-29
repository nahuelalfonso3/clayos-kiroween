import type { z } from "zod";
import { toFieldErrors } from "../genome/validate";
import {
  CollectionSchemaSchema,
  StoreError,
  StoreRecordSchema,
  type CollectionSchema,
  type StoreRecord,
} from "./types";

/**
 * The rules `InMemoryStore` and `IndexedDbStoreAdapter` both apply, in one place
 * (Requirements 11.6, 11.10, 11.13). Every helper is pure: it takes the
 * collection's schema as the implementation currently knows it (or `undefined`
 * for a collection that was never defined) and either returns or throws a typed
 * `StoreError`.
 *
 * Recommended order, so both implementations report the same code for the same
 * mistake:
 * - `put`: {@link assertWritable}, then {@link validateRecord}. A write to
 *   `news` is `system_source_read_only` whatever the record looks like.
 * - `remove`: {@link assertWritable}.
 * - `defineCollection`: {@link validateCollectionSchema}, then {@link checkDefine}.
 * - `feed`: {@link assertFeedable}, then {@link validateRecord} for each record.
 *
 * Messages are short and never echo a payload: a collection name is truncated
 * and a malformed record or schema is summarized in a few readable lines.
 */

// ---------------------------------------------------------------------------
// Readable messages
// ---------------------------------------------------------------------------

const MAX_NAME_LENGTH = 60;
const MAX_REPORTED_ISSUES = 3;
const MAX_ISSUE_LENGTH = 120;

function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function quoteName(name: string): string {
  return JSON.stringify(shorten(name, MAX_NAME_LENGTH));
}

// ---------------------------------------------------------------------------
// Collection rules
// ---------------------------------------------------------------------------

/** Rejects `unknown_collection` when the collection was never defined. */
export function assertCollectionDefined(
  collection: string,
  schema: CollectionSchema | undefined,
): asserts schema is CollectionSchema {
  if (schema === undefined) {
    throw new StoreError("unknown_collection", `Collection ${quoteName(collection)} is not defined in this profile.`);
  }
}

/**
 * The guard for `put` and `remove`: the collection must be defined
 * (`unknown_collection`) and must not be a system source
 * (`system_source_read_only`). Returns the schema.
 */
export function assertWritable(collection: string, schema: CollectionSchema | undefined): CollectionSchema {
  assertCollectionDefined(collection, schema);
  if (schema.systemSource) {
    throw new StoreError(
      "system_source_read_only",
      `Collection ${quoteName(collection)} is a system source and cannot be changed by apps.`,
    );
  }
  return schema;
}

/**
 * The guard for `feed`: the target must be a declared system source. A
 * collection that is undefined, or that is an ordinary app collection, rejects
 * `unknown_collection`. Returns the schema.
 */
export function assertFeedable(collection: string, schema: CollectionSchema | undefined): CollectionSchema {
  if (schema === undefined || !schema.systemSource) {
    throw new StoreError(
      "unknown_collection",
      `Collection ${quoteName(collection)} is not a declared system source.`,
    );
  }
  return schema;
}

/**
 * Whether two schemas are equal: same `name`, same `systemSource`, and the same
 * `fields` in the same order. Field order is significant on purpose: it is the
 * order `listCollections` reports, so an equal re-define must list the same
 * descriptor, and a reordered list counts as a different schema.
 */
export function schemasEqual(a: CollectionSchema, b: CollectionSchema): boolean {
  return (
    a.name === b.name &&
    a.systemSource === b.systemSource &&
    a.fields.length === b.fields.length &&
    a.fields.every((field, index) => field === b.fields[index])
  );
}

/**
 * Decides what `defineCollection` does with an already validated schema.
 *
 * - `existing` is the schema the implementation holds under `incoming.name`, if
 *   any. For a system source that is the schema the privileged bootstrap declared.
 * - Returns `"create"` when the name is free and `"noop"` when an equal schema
 *   already exists.
 * - Throws `system_source_read_only` when `incoming` claims to be a system
 *   source (apps cannot create one), or when `existing` is one (apps cannot
 *   redefine `news`, whatever they send).
 * - Throws `collection_conflict` when an existing app collection has a
 *   different schema, so one app's birth cannot silently change a collection
 *   another app shares.
 */
export function checkDefine(existing: CollectionSchema | undefined, incoming: CollectionSchema): "create" | "noop" {
  if (incoming.systemSource) {
    throw new StoreError(
      "system_source_read_only",
      `Collection ${quoteName(incoming.name)} cannot be declared as a system source by an app.`,
    );
  }
  if (existing === undefined) return "create";
  if (existing.systemSource) {
    throw new StoreError(
      "system_source_read_only",
      `Collection ${quoteName(incoming.name)} is a system source and cannot be redefined by apps.`,
    );
  }
  if (schemasEqual(existing, incoming)) return "noop";
  throw new StoreError(
    "collection_conflict",
    `Collection ${quoteName(incoming.name)} already exists with a different schema.`,
  );
}

// ---------------------------------------------------------------------------
// Input validation (`invalid_input`)
// ---------------------------------------------------------------------------

/** Summarizes a Zod error as a few `path: reason` entries, each truncated. */
function summarize(subject: string, error: z.core.$ZodError): string {
  const issues = toFieldErrors(error);
  const shown = issues
    .slice(0, MAX_REPORTED_ISSUES)
    .map((issue) => shorten(`${issue.path}: ${issue.message}`, MAX_ISSUE_LENGTH));
  const rest = issues.length - shown.length;
  return `Invalid ${subject}: ${shown.join("; ")}${rest > 0 ? ` (and ${rest} more)` : ""}.`;
}

function validateWith<T>(
  subject: string,
  schema: z.ZodType<T>,
  input: unknown,
): T {
  let result: ReturnType<typeof schema.safeParse>;
  try {
    result = schema.safeParse(input);
  } catch (cause) {
    // Hostile input (a throwing getter, a cyclic object) can make Zod itself throw.
    throw new StoreError("invalid_input", `Invalid ${subject}: it could not be checked.`, { cause });
  }
  if (result.success) return result.data;
  throw new StoreError("invalid_input", summarize(subject, result.error), { cause: result.error });
}

/**
 * Validates a record for `put` or `feed` with `StoreRecordSchema` and returns a
 * fresh copy of it (so a caller mutating its original afterwards cannot change
 * what is stored). Rejects `invalid_input` for a missing or non-string `id`, or
 * for any value that is not JSON (`undefined`, `NaN`, a `Date`, a function).
 */
export function validateRecord(input: unknown): StoreRecord {
  return validateWith("record", StoreRecordSchema, input);
}

/**
 * Validates a schema for `defineCollection` with `CollectionSchemaSchema` and
 * returns a fresh copy. Rejects `invalid_input` for an unknown key, an empty
 * name or field name, or a missing field.
 */
export function validateCollectionSchema(input: unknown): CollectionSchema {
  return validateWith("collection schema", CollectionSchemaSchema, input);
}
