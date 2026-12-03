// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createInMemoryStore } from "../../core/store";
import { defineShellCollections } from "../profile/shell-collections";
import { readIconLayout, writeIconLayout } from "./icon-layout-store";
import { useIconLayout } from "./useIconLayout";

function setup() {
  const { store } = createInMemoryStore();
  defineShellCollections(store, "p");
  return store;
}
const work = { width: 1440, height: 900 };

describe("useIconLayout", () => {
  it("writes nothing before ready, then gives new species a cell", async () => {
    const store = setup();
    const { result, rerender } = renderHook(
      (p: { ready: boolean }) =>
        useIconLayout({ store, profileId: "p", species: ["a", "b"], work, ready: p.ready }),
      { initialProps: { ready: false } },
    );
    await waitFor(() => expect(result.current.displayed.size).toBe(2));
    expect(await readIconLayout(store, "p")).toEqual({});
    rerender({ ready: true });
    await waitFor(async () => expect(Object.keys(await readIconLayout(store, "p"))).toEqual(["a", "b"]));
  });

  it("prunes a species that leaves, and a resize never writes", async () => {
    const store = setup();
    await writeIconLayout(store, "p", { a: { col: 0, row: 0 }, b: { col: 1, row: 0 } });
    const { result, rerender } = renderHook(
      (p: { species: string[]; width: number }) =>
        useIconLayout({
          store,
          profileId: "p",
          species: p.species,
          work: { width: p.width, height: 900 },
          ready: true,
        }),
      { initialProps: { species: ["a", "b"], width: 1440 } },
    );
    await waitFor(() => expect(result.current.displayed.get("b")).toEqual({ col: 1, row: 0 }));
    rerender({ species: ["a", "b"], width: 130 });
    await new Promise((r) => setTimeout(r, 20));
    expect(await readIconLayout(store, "p")).toEqual({ a: { col: 0, row: 0 }, b: { col: 1, row: 0 } });
    rerender({ species: ["a"], width: 1440 });
    await waitFor(async () => expect(Object.keys(await readIconLayout(store, "p"))).toEqual(["a"]));
  });

  it("drop swaps and saves", async () => {
    const store = setup();
    await writeIconLayout(store, "p", { a: { col: 0, row: 0 }, b: { col: 1, row: 0 } });
    const { result } = renderHook(() =>
      useIconLayout({ store, profileId: "p", species: ["a", "b"], work, ready: true }),
    );
    // A drop is ignored until the saved layout has loaded; the default cell of "b" is (0, 1).
    await waitFor(() => expect(result.current.displayed.get("b")).toEqual({ col: 1, row: 0 }));
    act(() => result.current.drop("a", { x: 16 + 96 + 10, y: 20 }));
    await waitFor(async () =>
      expect(await readIconLayout(store, "p")).toEqual({ a: { col: 1, row: 0 }, b: { col: 0, row: 0 } }),
    );
  });
});
