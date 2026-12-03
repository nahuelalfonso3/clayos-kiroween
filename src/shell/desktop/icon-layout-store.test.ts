import { describe, expect, it } from "vitest";
import { createInMemoryStore } from "../../core/store";
import type { DataStore } from "../../core/store";
import { defineShellCollections } from "../profile/shell-collections";
import { ICONS_COLLECTION, ICON_LAYOUT_ID, readIconLayout, writeIconLayout } from "./icon-layout-store";

function setup() {
  const { store } = createInMemoryStore();
  defineShellCollections(store, "p");
  return store;
}

describe("icon-layout-store", () => {
  it("reads a missing record as an empty layout", async () => {
    expect(await readIconLayout(setup(), "p")).toEqual({});
  });

  it("round-trips a layout", async () => {
    const store = setup();
    await writeIconLayout(store, "p", { spending: { col: 1, row: 2 } });
    expect(await readIconLayout(store, "p")).toEqual({ spending: { col: 1, row: 2 } });
  });

  it("reads an invalid record as empty and keeps the first duplicate", async () => {
    const store = setup();
    await store.put("p", ICONS_COLLECTION, { id: ICON_LAYOUT_ID, cells: "nope" } as never);
    expect(await readIconLayout(store, "p")).toEqual({});
    await store.put("p", ICONS_COLLECTION, {
      id: ICON_LAYOUT_ID,
      cells: [
        { species: "a", col: 0, row: 0 },
        { species: "a", col: 3, row: 3 },
      ],
    } as never);
    expect(await readIconLayout(store, "p")).toEqual({ a: { col: 0, row: 0 } });
  });

  it("keeps writing in order after a failed write", async () => {
    const inner = setup();
    let fail = true;
    const store: DataStore = {
      ...inner,
      put: async (...args) => {
        if (fail) throw new Error("quota");
        return inner.put(...args);
      },
    };
    const first = writeIconLayout(store, "p", { a: { col: 0, row: 0 } });
    await expect(first).rejects.toThrow();
    fail = false;
    await writeIconLayout(store, "p", { a: { col: 0, row: 0 }, b: { col: 1, row: 0 } });
    expect(Object.keys(await readIconLayout(store, "p")).sort()).toEqual(["a", "b"]);
  });
});
