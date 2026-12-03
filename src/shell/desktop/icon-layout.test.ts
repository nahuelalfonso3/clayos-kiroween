import { describe, expect, it } from "vitest";
import {
  ICON_CELL,
  ICON_PAD,
  cellAt,
  cellOrigin,
  iconGrid,
  iconInDirection,
  type IconCell,
} from "./icon-layout";

describe("iconGrid", () => {
  it("gives 14 × 7 on a 1440×900 screen once the Dock reserve is taken off the height", () => {
    // 900 minus the top bar and the Dock reserve leaves a 1440×792 Work_Area.
    expect(iconGrid({ width: 1440, height: 792 }, 5)).toEqual({ cols: 14, rows: 7, fitRows: 7 });
  });

  it("gives 3 columns on a 390×700 phone screen", () => {
    const grid = iconGrid({ width: 390, height: 700 }, 4);
    expect(grid.cols).toBe(3);
    expect(grid.fitRows).toBe(6);
    expect(grid.rows).toBe(6);
  });

  it("grows rows when apps outnumber the cells that fit", () => {
    const grid = iconGrid({ width: 390, height: 700 }, 25);
    expect(grid.fitRows).toBe(6);
    expect(grid.rows).toBe(9); // ceil(25 / 3)
    expect(iconGrid({ width: 390, height: 700 }, 18).rows).toBe(6); // exactly full
    expect(iconGrid({ width: 390, height: 700 }, 19).rows).toBe(7);
  });

  it("never returns fewer than one column or row", () => {
    expect(iconGrid({ width: 10, height: 10 }, 0)).toEqual({ cols: 1, rows: 1, fitRows: 1 });
  });
});

describe("cellAt", () => {
  const grid = iconGrid({ width: 1440, height: 792 }, 0);

  it("maps points inside cells, including cell edges", () => {
    expect(cellAt({ x: ICON_PAD, y: ICON_PAD }, grid)).toEqual({ col: 0, row: 0 });
    expect(cellAt({ x: ICON_PAD + ICON_CELL.width - 1, y: ICON_PAD + ICON_CELL.height - 1 }, grid)).toEqual({
      col: 0,
      row: 0,
    });
    expect(cellAt({ x: ICON_PAD + ICON_CELL.width, y: ICON_PAD + ICON_CELL.height }, grid)).toEqual({
      col: 1,
      row: 1,
    });
  });

  it("round-trips with cellOrigin", () => {
    const cell: IconCell = { col: 5, row: 3 };
    const { left, top } = cellOrigin(cell);
    expect(cellAt({ x: left + 1, y: top + 1 }, grid)).toEqual(cell);
  });

  it("clamps points past the edges into the grid", () => {
    expect(cellAt({ x: -500, y: -500 }, grid)).toEqual({ col: 0, row: 0 });
    expect(cellAt({ x: 99999, y: 99999 }, grid)).toEqual({ col: 13, row: 6 });
    expect(cellAt({ x: Number.NaN, y: Number.NaN }, grid)).toEqual({ col: 0, row: 0 });
  });
});

describe("iconInDirection", () => {
  //   col: 0   1   2
  // row 0: a   b   .
  // row 1: .   c   d
  // row 2: e   .   .
  const displayed = new Map<string, IconCell>([
    ["a", { col: 0, row: 0 }],
    ["b", { col: 1, row: 0 }],
    ["c", { col: 1, row: 1 }],
    ["d", { col: 2, row: 1 }],
    ["e", { col: 0, row: 2 }],
  ]);

  const table: Array<[string, "up" | "down" | "left" | "right", string]> = [
    ["a", "right", "b"],
    ["b", "right", "d"], // nothing in row 0 to the right; nearest column wins
    ["d", "left", "c"],
    ["c", "left", "a"], // column 0 reached, nearest row across is a (row 0) over e (row 2)
    ["a", "down", "c"], // nearest row first (row 1), even though e shares the column
    ["b", "down", "c"],
    ["c", "up", "b"],
    ["e", "up", "c"], // row 1 is nearer than row 0
    ["c", "down", "e"],
    // edges: nothing further, selection stays
    ["a", "up", "a"],
    ["a", "left", "a"],
    ["d", "right", "d"],
    ["e", "down", "e"],
  ];

  it.each(table)("from %s pressing %s selects %s", (from, dir, expected) => {
    expect(iconInDirection(displayed, from, dir)).toBe(expected);
  });

  it("keeps the selection when the icon is unknown", () => {
    expect(iconInDirection(displayed, "zzz", "right")).toBe("zzz");
  });
});
