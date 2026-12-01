import { describe, expect, it } from "vitest";
import { orderDockTiles } from "./dock-order";

const tiles = [
  { id: "a", species: "alpha" },
  { id: "b", species: "beta" },
  { id: "c", species: "gamma" },
  { id: "d", species: "delta" },
];

describe("orderDockTiles", () => {
  it("puts featured tiles first in Featured_Apps order and keeps the others in order (6.2)", () => {
    const ordered = orderDockTiles(tiles, ["gamma", "alpha"]);
    expect(ordered.map((t) => t.id)).toEqual(["c", "a", "b", "d"]);
  });

  it("leaves the order unchanged for an empty Featured_Apps (6.3)", () => {
    expect(orderDockTiles(tiles, [])).toEqual(tiles);
  });

  it("ignores featured species with no tile", () => {
    expect(orderDockTiles(tiles, ["missing", "delta"]).map((t) => t.id)).toEqual(["d", "a", "b", "c"]);
  });

  it("does not mutate its input", () => {
    const copy = [...tiles];
    orderDockTiles(tiles, ["delta"]);
    expect(tiles).toEqual(copy);
  });
});
