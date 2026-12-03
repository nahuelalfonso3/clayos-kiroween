import { describe, expect, it } from "vitest";
import type { CollectionSchema } from "../store";
import { INTERNAL_COLLECTIONS, isBindableGenome } from "./bindable";
import { fallbackTemplate } from "./fallback";
import type { AppGenome, Block } from "./schema";

const SCHEMA: CollectionSchema[] = [{ name: "expenses", fields: ["amount"], systemSource: false }];

function withBlock(block: unknown): AppGenome {
  const g = fallbackTemplate("list");
  return { ...g, blocks: [...g.blocks, block as Block] };
}

describe("INTERNAL_COLLECTIONS", () => {
  it("lists the sixteen collections the shell keeps for itself", () => {
    expect(INTERNAL_COLLECTIONS).toHaveLength(16);
    expect([...INTERNAL_COLLECTIONS]).toEqual([
      "apps",
      "unborn",
      "specimens",
      "tasks",
      "selections",
      "visuals",
      "look-signals",
      "environment",
      "environment-use",
      "study-blocks",
      "settings",
      "demo-week",
      "hybrids",
      "pieces",
      "sync-journal",
      "desktop-icons",
    ]);
  });

  it.each(["specimens", "tasks", "selections", "visuals", "look-signals", "environment", "environment-use", "study-blocks", "settings"])("rejects a binding to %s", (name) => {
    const g = withBlock({ id: "x", type: "list", props: {}, reads: name });
    expect(isBindableGenome(g, [...SCHEMA, { name, fields: [], systemSource: false }], undefined)).toBe(false);
  });
});

describe("demo-week", () => {
  const schema = [...SCHEMA, { name: "demo-week", fields: [], systemSource: false }];

  it("is not bindable for reading", () => {
    const g = withBlock({ id: "x", type: "list", props: {}, reads: "demo-week" });
    expect(isBindableGenome(g, schema, undefined)).toBe(false);
  });

  it("is not bindable for writing", () => {
    const g = withBlock({ id: "x", type: "form", props: { fields: [] }, writes: "demo-week" });
    expect(isBindableGenome(g, schema, undefined)).toBe(false);
  });
});

describe("preservedCustomIds", () => {
  const custom = { id: "c", type: "custom", piece: "p", props: {}, reads: "expenses" };

  it("rejects a custom block by default and accepts it when preserved", () => {
    expect(isBindableGenome(withBlock(custom), SCHEMA, undefined)).toBe(false);
    expect(isBindableGenome(withBlock(custom), SCHEMA, undefined, new Set(["c"]))).toBe(true);
  });

  it("still checks the preserved block's bindings", () => {
    const bad = { ...custom, reads: "apps" };
    expect(isBindableGenome(withBlock(bad), SCHEMA, undefined, new Set(["c"]))).toBe(false);
  });
});
