import { describe, expect, it } from "vitest";
import {
  ALL_SCHEMAS_PREFIX,
  collectionPrefix,
  parseRecordKey,
  parseSchemaKey,
  profilePrefix,
  recordKey,
  schemaKey,
  schemaPrefix,
} from "./keys";

// Unit tests for the namespaced storage keys (Requirements 11.3, 11.8).

/** Strings that stress the encoding: separators, escapes, reserved lead, non-ASCII, lone surrogates. */
const TRICKY = [
  "",
  "a",
  ":",
  "a:b",
  "::",
  "%",
  "%3A",
  "%u0041",
  "#",
  "#schema",
  "__schema__",
  "/",
  " ",
  "..",
  "é",
  "😀",
  "\uD800",
  "\uDC00",
  "a\uD800b",
  "\uDC00\uD800",
];

describe("recordKey", () => {
  it("joins the three segments with ':' and encodes each one", () => {
    expect(recordKey("demo", "expenses", "r1")).toBe("demo:expenses:r1");
    expect(recordKey("demo", "expenses", "a:1")).toBe("demo:expenses:a%3A1");
    expect(recordKey("my profile", "c/d", "é")).toBe("my%20profile:c%2Fd:%C3%A9");
  });

  it("gives different keys to triples that a plain ':' join would merge", () => {
    const keys = [
      recordKey("a:b", "c", "d"),
      recordKey("a", "b:c", "d"),
      recordKey("a", "b", "c:d"),
      recordKey("a", "b", "c%3Ad"),
      recordKey("a%3Ab", "c", "d"),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("never throws, not even for a lone surrogate, and keeps such ids distinct", () => {
    const keys = ["\uD800", "\uDC00", "%uD800", "\uD800\uD800"].map((id) => recordKey("p", "c", id));
    expect(new Set(keys).size).toBe(keys.length);
    expect(recordKey("p", "c", "\uD800")).toBe("p:c:%uD800");
  });
});

describe("parseRecordKey", () => {
  it("round-trips every tricky segment in every position", () => {
    for (const a of TRICKY) {
      for (const b of TRICKY) {
        expect(parseRecordKey(recordKey(a, b, "x"))).toEqual({ profileId: a, collection: b, id: "x" });
        expect(parseRecordKey(recordKey("x", a, b))).toEqual({ profileId: "x", collection: a, id: b });
      }
    }
  });

  it.each([
    ["too few segments", "a:b"],
    ["too many segments", "a:b:c:d"],
    ["a malformed escape", "a:b:%E0%A4%A"],
    ["a schema key", schemaKey("a", "b")],
  ])("returns null for %s", (_label, key) => {
    expect(parseRecordKey(key)).toBeNull();
  });
});

describe("prefixes", () => {
  it("collectionPrefix matches exactly the record keys of that collection", () => {
    const prefix = collectionPrefix("p", "c");
    expect(recordKey("p", "c", "r1").startsWith(prefix)).toBe(true);
    expect(recordKey("p", "c", "").startsWith(prefix)).toBe(true);
    expect(recordKey("p", "c", "a:b").startsWith(prefix)).toBe(true);
  });

  it("collectionPrefix does not match a collection whose name merely starts the same way", () => {
    expect(recordKey("p", "cd", "r1").startsWith(collectionPrefix("p", "c"))).toBe(false);
    expect(recordKey("p", "c:d", "r1").startsWith(collectionPrefix("p", "c"))).toBe(false);
  });

  it("collectionPrefix('a:b', 'c') is not a prefix of any key of profile 'a', collection 'b:c'", () => {
    const prefix = collectionPrefix("a:b", "c");
    expect(prefix).not.toBe(collectionPrefix("a", "b:c"));
    for (const id of TRICKY) {
      expect(recordKey("a", "b:c", id).startsWith(prefix)).toBe(false);
      expect(recordKey("a:b", "c", id).startsWith(prefix)).toBe(true);
    }
  });

  it("profilePrefix matches every collection of that profile and no other profile", () => {
    const prefix = profilePrefix("a");
    expect(recordKey("a", "x", "1").startsWith(prefix)).toBe(true);
    expect(recordKey("a", "y", "2").startsWith(prefix)).toBe(true);
    expect(recordKey("ab", "x", "1").startsWith(prefix)).toBe(false);
    expect(recordKey("a:b", "x", "1").startsWith(prefix)).toBe(false);
    expect(recordKey("a%3Ab", "x", "1").startsWith(prefix)).toBe(false);
  });
});

describe("schema namespace", () => {
  it("starts with a character that no record key can start with", () => {
    expect(schemaKey("demo", "expenses")).toBe("#schema:demo:expenses");
    for (const profile of TRICKY) {
      expect(recordKey(profile, "c", "id").startsWith("#")).toBe(false);
      expect(schemaKey(profile, "c").startsWith(ALL_SCHEMAS_PREFIX)).toBe(true);
    }
  });

  it("keeps a profile named like the namespace out of it", () => {
    for (const profile of ["schema", "__schema__", "#schema"]) {
      const key = recordKey(profile, "c", "id");
      expect(key.startsWith(ALL_SCHEMAS_PREFIX)).toBe(false);
      expect(parseSchemaKey(key)).toBeNull();
    }
    // `#schema:a:b` as a profile/collection pair is a schema key, never a record key.
    expect(parseRecordKey(schemaKey("a", "b"))).toBeNull();
  });

  it("profilePrefix never matches a schema key, and ALL_SCHEMAS_PREFIX never matches a record key", () => {
    for (const profile of TRICKY) {
      expect(schemaKey(profile, "c").startsWith(profilePrefix(profile))).toBe(false);
      expect(recordKey(profile, "c", "id").startsWith(ALL_SCHEMAS_PREFIX)).toBe(false);
    }
  });

  it("schemaPrefix matches exactly the schema keys of one profile", () => {
    const prefix = schemaPrefix("a");
    expect(schemaKey("a", "x").startsWith(prefix)).toBe(true);
    expect(schemaKey("ab", "x").startsWith(prefix)).toBe(false);
    expect(schemaKey("a:b", "x").startsWith(prefix)).toBe(false);
    expect(prefix.startsWith(ALL_SCHEMAS_PREFIX)).toBe(true);
  });

  it("parseSchemaKey round-trips every tricky segment", () => {
    for (const a of TRICKY) {
      for (const b of TRICKY) {
        expect(parseSchemaKey(schemaKey(a, b))).toEqual({ profileId: a, collection: b });
      }
    }
  });

  it.each([
    ["a record key", "a:b:c"],
    ["too few segments", "#schema:a"],
    ["too many segments", "#schema:a:b:c"],
    ["a malformed escape", "#schema:a:%E0%A4%A"],
  ])("parseSchemaKey returns null for %s", (_label, key) => {
    expect(parseSchemaKey(key)).toBeNull();
  });
});
