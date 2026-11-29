import { describe, expect, it } from "vitest";
import { collectionPrefix, profilePrefix, recordKey, schemaKey, schemaPrefix } from "./keys";
import { MemoryBackend } from "./memory-backend";
import type { StorageBackend } from "./types";

// Unit tests for the Map-based StorageBackend (Requirements 2.2, 11.2).

describe("MemoryBackend", () => {
  it("implements StorageBackend", () => {
    const backend: StorageBackend = new MemoryBackend();
    expect(typeof backend.get).toBe("function");
    expect(typeof backend.set).toBe("function");
    expect(typeof backend.delete).toBe("function");
    expect(typeof backend.keys).toBe("function");
  });

  it("resolves undefined for a missing key", async () => {
    expect(await new MemoryBackend().get("nope")).toBeUndefined();
  });

  it("returns what was set, and set overwrites", async () => {
    const backend = new MemoryBackend();
    await backend.set("k", { id: "r1", amount: 1 });
    expect(await backend.get("k")).toEqual({ id: "r1", amount: 1 });

    await backend.set("k", { id: "r1", amount: 2 });
    expect(await backend.get("k")).toEqual({ id: "r1", amount: 2 });
  });

  it("stores a copy: changing the original after set does not change the stored value", async () => {
    const backend = new MemoryBackend();
    const value = { id: "r1", tags: ["a"] };
    await backend.set("k", value);

    value.tags.push("b");

    expect(await backend.get("k")).toEqual({ id: "r1", tags: ["a"] });
  });

  it("returns a copy: changing a result of get does not change the stored value", async () => {
    const backend = new MemoryBackend();
    await backend.set("k", { id: "r1", tags: ["a"] });

    const first = (await backend.get("k")) as { tags: string[] };
    first.tags.push("b");

    expect(await backend.get("k")).toEqual({ id: "r1", tags: ["a"] });
  });

  it("rejects a value that cannot be cloned and keeps the previous value", async () => {
    const backend = new MemoryBackend();
    await backend.set("k", "old");

    await expect(backend.set("k", () => 1)).rejects.toThrow();

    expect(await backend.get("k")).toBe("old");
  });

  it("deletes a key, and deleting a missing key is a no-op", async () => {
    const backend = new MemoryBackend();
    await backend.set("k", 1);

    await backend.delete("k");
    await backend.delete("k");
    await backend.delete("never-set");

    expect(await backend.get("k")).toBeUndefined();
    expect(await backend.keys("")).toEqual([]);
  });

  describe("keys(prefix)", () => {
    it("returns only the keys with that prefix, sorted", async () => {
      const backend = new MemoryBackend();
      for (const key of ["b:2", "a:3", "a:1", "ab:1", "a:2"]) await backend.set(key, true);

      expect(await backend.keys("a:")).toEqual(["a:1", "a:2", "a:3"]);
      expect(await backend.keys("b")).toEqual(["b:2"]);
      expect(await backend.keys("zzz")).toEqual([]);
    });

    it("returns every key, sorted, for the empty prefix", async () => {
      const backend = new MemoryBackend();
      for (const key of ["b", "a", "c"]) await backend.set(key, 0);

      expect(await backend.keys("")).toEqual(["a", "b", "c"]);
    });

    it("reflects deletes and overwrites without duplicates", async () => {
      const backend = new MemoryBackend();
      await backend.set("a:1", 1);
      await backend.set("a:1", 2);
      await backend.set("a:2", 3);
      await backend.delete("a:2");

      expect(await backend.keys("a:")).toEqual(["a:1"]);
    });
  });

  describe("with the store keys", () => {
    it("scans one collection, one profile, or one profile's schemas by prefix", async () => {
      const backend = new MemoryBackend();
      await backend.set(recordKey("a", "x", "1"), 1);
      await backend.set(recordKey("a", "x", "2"), 2);
      await backend.set(recordKey("a", "y", "1"), 3);
      await backend.set(recordKey("a:b", "x", "1"), 4);
      await backend.set(recordKey("ab", "x", "1"), 5);
      await backend.set(schemaKey("a", "x"), { name: "x" });
      await backend.set(schemaKey("a", "y"), { name: "y" });
      await backend.set(schemaKey("ab", "x"), { name: "x" });

      expect(await backend.keys(collectionPrefix("a", "x"))).toEqual([recordKey("a", "x", "1"), recordKey("a", "x", "2")]);
      expect(await backend.keys(profilePrefix("a"))).toEqual([
        recordKey("a", "x", "1"),
        recordKey("a", "x", "2"),
        recordKey("a", "y", "1"),
      ]);
      expect(await backend.keys(schemaPrefix("a"))).toEqual([schemaKey("a", "x"), schemaKey("a", "y")]);
    });
  });
});
