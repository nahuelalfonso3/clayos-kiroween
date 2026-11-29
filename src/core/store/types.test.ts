import { describe, expect, expectTypeOf, it } from "vitest";
import type { z } from "zod";
import {
  CollectionSchemaSchema,
  StoreError,
  StoreRecordSchema,
  type CollectionSchema,
  type StoreErrorCode,
  type StoreRecord,
} from "./types";

// Unit tests for the store schemas and error (Requirements 11.5, 11.9, 11.10).

describe("type alignment", () => {
  it("keeps the Zod output assignable to the design's TypeScript types", () => {
    // Checked by `tsc --noEmit`; these are no-ops at runtime.
    expectTypeOf<z.infer<typeof StoreRecordSchema>>().toExtend<StoreRecord>();
    expectTypeOf<z.infer<typeof CollectionSchemaSchema>>().toEqualTypeOf<CollectionSchema>();
  });
});

describe("StoreRecordSchema", () => {
  it("accepts a record with a string id and JSON fields, and returns an equal copy", () => {
    const record = { id: "a:1", title: "Coffee", amount: 180, tags: ["x", null], meta: { ok: true } };
    const result = StoreRecordSchema.safeParse(record);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(record);
      expect(result.data).not.toBe(record);
    }
  });

  it.each([
    ["a missing id", { title: "x" }],
    ["a numeric id", { id: 1 }],
    ["an undefined field", { id: "a", note: undefined }],
    ["a non-finite number", { id: "a", n: Number.NaN }],
    ["a Date", { id: "a", at: new Date(0) }],
    ["a function", { id: "a", f: () => 1 }],
    ["a nested undefined", { id: "a", nested: { x: undefined } }],
    ["a non-object", "a"],
  ])("rejects %s", (_label, value) => {
    expect(StoreRecordSchema.safeParse(value).success).toBe(false);
  });
});

describe("CollectionSchemaSchema", () => {
  const valid: CollectionSchema = { name: "expenses", fields: ["amount", "note"], systemSource: false };

  it("accepts a valid schema, including one with no fields", () => {
    expect(CollectionSchemaSchema.parse(valid)).toEqual(valid);
    expect(CollectionSchemaSchema.safeParse({ ...valid, fields: [] }).success).toBe(true);
  });

  it("accepts names with characters that need key encoding", () => {
    expect(CollectionSchemaSchema.safeParse({ ...valid, name: "a:b/c d" }).success).toBe(true);
  });

  it.each([
    ["an unknown key", { ...valid, extra: 1 }],
    ["an empty name", { ...valid, name: "" }],
    ["an empty field name", { ...valid, fields: ["amount", ""] }],
    ["a non-string field", { ...valid, fields: [1] }],
    ["a missing systemSource", { name: "expenses", fields: [] }],
    ["a non-boolean systemSource", { ...valid, systemSource: "yes" }],
    ["a missing fields array", { name: "expenses", systemSource: false }],
  ])("rejects %s", (_label, value) => {
    expect(CollectionSchemaSchema.safeParse(value).success).toBe(false);
  });
});

describe("StoreError", () => {
  const codes: StoreErrorCode[] = [
    "system_source_read_only",
    "collection_conflict",
    "unknown_collection",
    "invalid_input",
    "storage_failed",
  ];

  it.each(codes)("carries the %s code and works with instanceof", (code) => {
    const error = new StoreError(code, "nope");
    expect(error).toBeInstanceOf(StoreError);
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe(code);
    expect(error.name).toBe("StoreError");
    expect(error.message).toBe("nope");
  });

  it("keeps the original error as the cause when wrapping a backend failure", () => {
    const original = new Error("disk full");
    const error = new StoreError("storage_failed", "write failed", { cause: original });
    expect(error.cause).toBe(original);
  });
});
