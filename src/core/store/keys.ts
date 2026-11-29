/**
 * Namespaced storage keys for the `StorageBackend` (Requirements 11.3, 11.8).
 *
 * Two key families share one flat key space:
 *
 * - Record keys: `<profile>:<collection>:<recordId>`, each segment encoded.
 * - Schema keys: `#schema:<profile>:<collection>`, holding a persisted
 *   `CollectionSchema`.
 *
 * Why they cannot collide:
 *
 * - Every segment goes through `encodeURIComponent`, which escapes `:` (as
 *   `%3A`). An encoded segment therefore never contains `:`, so a key splits
 *   back into its segments unambiguously, and ids such as `a:b` cannot be
 *   mistaken for a profile/collection boundary.
 * - A prefix always ends with the `:` that closes its last segment, so the
 *   prefix of collection `c` is never a prefix of the keys of collection `cd`,
 *   and the prefix of profile `a` never matches profile `ab`.
 * - `encodeURIComponent` also escapes `#`, so an encoded segment can never
 *   start with `#`. Every record key starts with an encoded profile, hence
 *   never with `#`, while every schema key does. A profile literally named
 *   `schema` or `__schema__` cannot reach the schema namespace either: its
 *   record keys start with `schema:` or `__schema__:`, not `#schema:`.
 *
 * Lone surrogates: `encodeURIComponent` throws `URIError` on a lone UTF-16
 * surrogate, which JSON strings may contain. {@link encodeSegment} encodes such
 * a code unit as `%uXXXX` instead. That form cannot occur in
 * `encodeURIComponent` output (it only emits `%` followed by two hex digits),
 * so keys stay unambiguous, and output for well-formed strings is exactly
 * `encodeURIComponent`'s.
 */

const SEGMENT_SEPARATOR = ":";

/** Marks the reserved schema namespace. `encodeURIComponent` never leaves a `#` unescaped. */
const RESERVED_LEAD = "#";
const SCHEMA_NAMESPACE = `${RESERVED_LEAD}schema${SEGMENT_SEPARATOR}`;

/** Encodes one key segment: `encodeURIComponent`, extended to lone surrogates. */
function encodeSegment(segment: string): string {
  try {
    return encodeURIComponent(segment);
  } catch {
    let encoded = "";
    // Iterating by code point yields a lone surrogate as a single code unit.
    for (const char of segment) {
      try {
        encoded += encodeURIComponent(char);
      } catch {
        encoded += `%u${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`;
      }
    }
    return encoded;
  }
}

/** Inverse of {@link encodeSegment}. Throws `URIError` on a malformed segment. */
function decodeSegment(encoded: string): string {
  // `split` with a capture group puts each `%uXXXX` match at an odd index.
  return encoded
    .split(/(%u[0-9A-F]{4})/)
    .map((part, index) =>
      index % 2 === 1 ? String.fromCharCode(Number.parseInt(part.slice(2), 16)) : decodeURIComponent(part),
    )
    .join("");
}

// ---------------------------------------------------------------------------
// Record keys
// ---------------------------------------------------------------------------

/** The key of one record: `<profile>:<collection>:<id>`, every segment encoded. */
export function recordKey(profileId: string, collection: string, id: string): string {
  return `${encodeSegment(profileId)}:${encodeSegment(collection)}:${encodeSegment(id)}`;
}

/** The prefix shared by exactly the record keys of one collection in one profile. */
export function collectionPrefix(profileId: string, collection: string): string {
  return `${encodeSegment(profileId)}:${encodeSegment(collection)}:`;
}

/** The prefix shared by exactly the record keys of one profile (all its collections). */
export function profilePrefix(profileId: string): string {
  return `${encodeSegment(profileId)}:`;
}

export type ParsedRecordKey = { profileId: string; collection: string; id: string };

/** Decodes a record key. Returns `null` for any key that is not a record key (schema keys included). */
export function parseRecordKey(key: string): ParsedRecordKey | null {
  if (key.startsWith(RESERVED_LEAD)) return null;
  const parts = key.split(SEGMENT_SEPARATOR);
  if (parts.length !== 3) return null;
  try {
    return {
      profileId: decodeSegment(parts[0] as string),
      collection: decodeSegment(parts[1] as string),
      id: decodeSegment(parts[2] as string),
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Schema keys (reserved namespace)
// ---------------------------------------------------------------------------

/** The prefix of every persisted collection schema, across all profiles. */
export const ALL_SCHEMAS_PREFIX = SCHEMA_NAMESPACE;

/** The key under which one collection's schema is persisted. */
export function schemaKey(profileId: string, collection: string): string {
  return `${SCHEMA_NAMESPACE}${encodeSegment(profileId)}:${encodeSegment(collection)}`;
}

/** The prefix shared by exactly the schema keys of one profile. */
export function schemaPrefix(profileId: string): string {
  return `${SCHEMA_NAMESPACE}${encodeSegment(profileId)}:`;
}

export type ParsedSchemaKey = { profileId: string; collection: string };

/** Decodes a schema key. Returns `null` for any key that is not a schema key (record keys included). */
export function parseSchemaKey(key: string): ParsedSchemaKey | null {
  if (!key.startsWith(SCHEMA_NAMESPACE)) return null;
  const parts = key.slice(SCHEMA_NAMESPACE.length).split(SEGMENT_SEPARATOR);
  if (parts.length !== 2) return null;
  try {
    return { profileId: decodeSegment(parts[0] as string), collection: decodeSegment(parts[1] as string) };
  } catch {
    return null;
  }
}
