/**
 * Desktop icon placement (Spec 9, Requirement 2). Pure: no DOM, no store, no React.
 *
 * Every user app (one per species) gets exactly one cell of the Icon_Grid. Saved cells are
 * per species; relocations caused by a smaller screen are display-only (the saved record is
 * never changed by `resolveIcons`).
 */

import type { WorkArea } from "./window-manager";

export const ICON_CELL = { width: 96, height: 104 } as const;
export const ICON_PAD = 16;

export interface IconCell {
  readonly col: number;
  readonly row: number;
}
/** The saved form: species → cell. */
export type IconLayout = Readonly<Record<string, IconCell>>;
export interface IconGrid {
  readonly cols: number;
  readonly rows: number;
  readonly fitRows: number;
}

type Direction = "up" | "down" | "left" | "right";

function finite(n: number, fallback: number): number {
  return Number.isFinite(n) ? n : fallback;
}

/** Columns and rows that fit the Work_Area; rows grow so `count` icons always fit. */
export function iconGrid(work: Pick<WorkArea, "width" | "height">, count: number): IconGrid {
  const cols = Math.max(1, Math.floor((finite(work.width, 0) - 2 * ICON_PAD) / ICON_CELL.width));
  const fitRows = Math.max(
    1,
    Math.floor((finite(work.height, 0) - 2 * ICON_PAD) / ICON_CELL.height),
  );
  const rows = Math.max(fitRows, Math.ceil(Math.max(0, finite(count, 0)) / cols));
  return { cols, rows, fitRows };
}

/** Cells in placement order: columns top to bottom, from the left. */
export function cellOrder(grid: IconGrid): IconCell[] {
  const cells: IconCell[] = [];
  for (let col = 0; col < grid.cols; col += 1) {
    for (let row = 0; row < grid.rows; row += 1) cells.push({ col, row });
  }
  return cells;
}

/** Pixel origin of a cell inside the icon layer. */
export function cellOrigin(cell: IconCell): { left: number; top: number } {
  return {
    left: ICON_PAD + cell.col * ICON_CELL.width,
    top: ICON_PAD + cell.row * ICON_CELL.height,
  };
}

/** Nearest cell to a point in icon-layer coordinates, clamped into the grid. */
export function cellAt(point: { x: number; y: number }, grid: IconGrid): IconCell {
  const col = Math.floor((finite(point.x, 0) - ICON_PAD) / ICON_CELL.width);
  const row = Math.floor((finite(point.y, 0) - ICON_PAD) / ICON_CELL.height);
  return {
    col: Math.min(Math.max(col, 0), grid.cols - 1),
    row: Math.min(Math.max(row, 0), grid.rows - 1),
  };
}

const key = (c: IconCell): string => `${c.col},${c.row}`;

function inside(c: IconCell, grid: IconGrid): boolean {
  return (
    Number.isInteger(c.col) &&
    Number.isInteger(c.row) &&
    c.col >= 0 &&
    c.row >= 0 &&
    c.col < grid.cols &&
    c.row < grid.rows
  );
}

/**
 * Displayed cells for `species` (Dock_Order user apps). Pass 1 keeps every saved cell that is
 * inside the grid and not already taken by an earlier species. Pass 2 puts the rest, in order,
 * in the first free cells of `cellOrder`. Never changes `saved`.
 */
export function resolveIcons(
  saved: IconLayout,
  species: readonly string[],
  grid: IconGrid,
): Map<string, IconCell> {
  const result = new Map<string, IconCell>();
  const taken = new Set<string>();
  const unique = [...new Set(species)];

  for (const id of unique) {
    const cell = Object.hasOwn(saved, id) ? saved[id] : undefined;
    if (cell && inside(cell, grid) && !taken.has(key(cell))) {
      result.set(id, { col: cell.col, row: cell.row });
      taken.add(key(cell));
    }
  }

  const free = cellOrder(grid).filter((c) => !taken.has(key(c)));
  let next = 0;
  for (const id of unique) {
    if (result.has(id)) continue;
    const cell = free[next];
    if (!cell) break;
    next += 1;
    result.set(id, cell);
  }
  return new Map(unique.filter((id) => result.has(id)).map((id) => [id, result.get(id)!]));
}

/** `saved` plus the displayed cell of every species that has no saved cell (new apps). */
export function withNewIcons(
  saved: IconLayout,
  displayed: ReadonlyMap<string, IconCell>,
): IconLayout {
  const next: Record<string, IconCell> = { ...saved };
  for (const [id, cell] of displayed) {
    if (!Object.hasOwn(saved, id)) next[id] = { col: cell.col, row: cell.row };
  }
  return next;
}

/**
 * Moves `species` to `target`; the species displayed there, if any, takes the dragged icon's
 * displayed cell. Saved entries of other species that claim either cell are dropped, so both
 * claims are unique and the swap shows exactly as dropped.
 */
export function dropIcon(
  saved: IconLayout,
  displayed: ReadonlyMap<string, IconCell>,
  species: string,
  target: IconCell,
): IconLayout {
  const from = displayed.get(species);
  let occupant: string | undefined;
  for (const [id, cell] of displayed) {
    if (id !== species && cell.col === target.col && cell.row === target.row) occupant = id;
  }

  const claimed = new Set<string>([key(target)]);
  if (from) claimed.add(key(from));

  const next: Record<string, IconCell> = {};
  for (const [id, cell] of Object.entries(saved)) {
    if (id === species || id === occupant) continue;
    if (claimed.has(key(cell))) continue;
    next[id] = cell;
  }
  next[species] = { col: target.col, row: target.row };
  if (occupant && from) next[occupant] = { col: from.col, row: from.row };
  return next;
}

/** `saved` without the species that are no longer installed. */
export function pruneIcons(saved: IconLayout, species: readonly string[]): IconLayout {
  const keep = new Set(species);
  return Object.fromEntries(Object.entries(saved).filter(([id]) => keep.has(id)));
}

/** The icon to select from `from` with an arrow key: nearest along the axis, then across it. */
export function iconInDirection(
  displayed: ReadonlyMap<string, IconCell>,
  from: string,
  dir: Direction,
): string {
  const origin = displayed.get(from);
  if (!origin) return from;
  const horizontal = dir === "left" || dir === "right";
  const sign = dir === "right" || dir === "down" ? 1 : -1;

  let best: string | undefined;
  let bestAlong = Infinity;
  let bestAcross = Infinity;
  for (const [id, cell] of displayed) {
    if (id === from) continue;
    const along = ((horizontal ? cell.col - origin.col : cell.row - origin.row)) * sign;
    if (along <= 0) continue;
    const across = Math.abs(horizontal ? cell.row - origin.row : cell.col - origin.col);
    if (along < bestAlong || (along === bestAlong && across < bestAcross)) {
      best = id;
      bestAlong = along;
      bestAcross = across;
    }
  }
  return best ?? from;
}
