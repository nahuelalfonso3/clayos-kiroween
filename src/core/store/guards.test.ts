import { describe, expect, it } from "vitest";
import {
  assertCollectionDefined,
  assertFeedable,
  assertWritable,
  checkDefine,
  schemasEqual,
  validateCollectionSchema,
  validateRecord,
} from "./guards";
import { StoreError, type CollectionSchema, type StoreErrorCode } from "./types";

// Unit tests for the rules both store implementations share
// (Requirements 11.6, 11.10, 11.13).

const expenses: CollectionSchema = { name: "expenses", fields: ["amount", "note"], systemSource: false };
const news: CollectionSchema = { name: "news", fields: ["title", "url"], systemSource: true };

/** Runs `fn` and returns the code of the `StoreError` it threw; fails the test for any other outcome. */
function codeOf(fn: () => unknown): StoreErrorCode {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(StoreError);
    return (error as StoreError).code;
  }
  throw new Error("expected the call to throw a StoreError");
}

describe("assertCollectionDefined", () => {
  it("rejects unknown_collection for a collection that was never defined", () => {
    expect(codeOf(() => assertCollectionDefined("ghost", undefined))).toBe("unknown_collection");
  });

  it("accepts a defined collection, a system source included", () => {
    expect(() => assertCollectionDefined("expenses", expenses)).not.toThrow();
    expect(() => assertCollectionDefined("news", news)).not.toThrow();
  });

  it("names the collection but truncates a very long name", () => {
    try {
      assertCollectionDefined("x".repeat(10_000), undefined);
    } catch (error) {
      expect((error as StoreError).message.length).toBeLessThan(200);
    }
    expect.assertions(1);
  });
});

describe("assertWritable", () => {
  it("returns the schema of a defined app collection", () => {
    expect(assertWritable("expenses", expenses)).toBe(expenses);
  });

  it("rejects system_source_read_only for a system source", () => {
    expect(codeOf(() => assertWritable("news", news))).toBe("system_source_read_only");
  });

  it("rejects unknown_collection for an undefined collection", () => {
    expect(codeOf(() => assertWritable("ghost", undefined))).toBe("unknown_collection");
  });
});

describe("assertFeedable", () => {
  it("returns the schema of a system source", () => {
    expect(assertFeedable("news", news)).toBe(news);
  });

  it.each([
    ["an undefined collection", undefined],
    ["an ordinary app collection", expenses],
  ])("rejects unknown_collection for %s", (_label, schema) => {
    expect(codeOf(() => assertFeedable("c", schema))).toBe("unknown_collection");
  });
});

describe("schemasEqual", () => {
  it("is true for the same name, fields in the same order, and system flag", () => {
    expect(schemasEqual(expenses, { ...expenses, fields: [...expenses.fields] })).toBe(true);
  });

  it.each([
    ["a different name", { ...expenses, name: "costs" }],
    ["a different field", { ...expenses, fields: ["amount", "memo"] }],
    ["an extra field", { ...expenses, fields: ["amount", "note", "day"] }],
    ["a missing field", { ...expenses, fields: ["amount"] }],
    ["reordered fields", { ...expenses, fields: ["note", "amount"] }],
    ["a different system flag", { ...expenses, systemSource: true }],
  ])("is false for %s", (_label, other) => {
    expect(schemasEqual(expenses, other)).toBe(false);
  });
});

describe("checkDefine", () => {
  it("creates a collection whose name is free", () => {
    expect(checkDefine(undefined, expenses)).toBe("create");
  });

  it("is a no-op for an equal schema", () => {
    expect(checkDefine(expenses, { ...expenses, fields: [...expenses.fields] })).toBe("noop");
  });

  it.each([
    ["other fields", { ...expenses, fields: ["amount"] }],
    ["reordered fields", { ...expenses, fields: ["note", "amount"] }],
  ])("rejects collection_conflict for %s on an existing name", (_label, incoming) => {
    expect(codeOf(() => checkDefine(expenses, incoming))).toBe("collection_conflict");
  });

  it("rejects system_source_read_only when the incoming schema claims to be a system source", () => {
    expect(codeOf(() => checkDefine(undefined, { ...expenses, systemSource: true }))).toBe(
      "system_source_read_only",
    );
    expect(codeOf(() => checkDefine(expenses, { ...expenses, systemSource: true }))).toBe(
      "system_source_read_only",
    );
  });

  it("rejects system_source_read_only when the existing collection is a system source", () => {
    // An app defining its own `news`, with the same fields or with other ones.
    expect(codeOf(() => checkDefine(news, { ...news, systemSource: false }))).toBe("system_source_read_only");
    expect(codeOf(() => checkDefine(news, { name: "news", fields: [], systemSource: false }))).toBe(
      "system_source_read_only",
    );
    // Even an identical system schema is not an app's to define.
    expect(codeOf(() => checkDefine(news, news))).toBe("system_source_read_only");
  });
});

describe("validateRecord", () => {
  it("returns a fresh copy equal to the input", () => {
    const input = { id: "r1", amount: 180, tags: ["a", null], nested: { ok: true } };
    const record = validateRecord(input);
    expect(record).toEqual(input);
    expect(record).not.toBe(input);
    expect(record["nested"]).not.toBe(input.nested);
  });

  it.each([
    ["a missing id", { amount: 1 }],
    ["a numeric id", { id: 1 }],
    ["an undefined field", { id: "a", note: undefined }],
    ["NaN", { id: "a", n: Number.NaN }],
    ["a Date", { id: "a", at: new Date(0) }],
    ["a function", { id: "a", f: () => 1 }],
    ["a string", "r1"],
    ["null", null],
  ])("rejects invalid_input for %s", (_label, input) => {
    expect(codeOf(() => validateRecord(input))).toBe("invalid_input");
  });

  it("explains which field failed, with the Zod error as the cause", () => {
    try {
      validateRecord({ id: 1 });
    } catch (error) {
      const storeError = error as StoreError;
      expect(storeError.message).toContain("Invalid record");
      expect(storeError.message).toContain("id");
      expect(storeError.cause).toBeDefined();
    }
    expect.assertions(3);
  });

  it("never echoes a huge payload in the message", () => {
    const hugeValue = "SECRET".repeat(50_000);
    const hugeKey = "KEY".repeat(50_000);
    const input = { id: 1, big: hugeValue, [hugeKey]: undefined };
    try {
      validateRecord(input);
    } catch (error) {
      const { message } = error as StoreError;
      expect(message.length).toBeLessThan(600);
      expect(message).not.toContain("SECRETSECRET");
      // The offending field name is reported, but truncated.
      expect(message).not.toContain("KEY".repeat(100));
    }
    expect.assertions(3);
  });

  it("turns a throwing getter into invalid_input instead of an unexpected exception", () => {
    const hostile = {
      id: "a",
      get boom(): unknown {
        throw new Error("getter blew up");
      },
    };
    expect(codeOf(() => validateRecord(hostile))).toBe("invalid_input");
  });
});

describe("validateCollectionSchema", () => {
  it("returns a fresh copy equal to the input", () => {
    const schema = validateCollectionSchema(expenses);
    expect(schema).toEqual(expenses);
    expect(schema).not.toBe(expenses);
    expect(schema.fields).not.toBe(expenses.fields);
  });

  it.each([
    ["an unknown key", { ...expenses, extra: 1 }],
    ["an empty name", { ...expenses, name: "" }],
    ["an empty field name", { ...expenses, fields: [""] }],
    ["a missing systemSource", { name: "x", fields: [] }],
    ["a non-object", "expenses"],
  ])("rejects invalid_input for %s", (_label, input) => {
    expect(codeOf(() => validateCollectionSchema(input))).toBe("invalid_input");
  });

  it("names the unknown key without dumping the input", () => {
    try {
      validateCollectionSchema({ ...expenses, extra: "x".repeat(50_000) });
    } catch (error) {
      const { message } = error as StoreError;
      expect(message).toContain("Invalid collection schema");
      expect(message).toContain("extra");
      expect(message.length).toBeLessThan(600);
    }
    expect.assertions(3);
  });
});
