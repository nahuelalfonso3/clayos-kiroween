import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  cellAt,
  cellOrder,
  dropIcon,
  iconGrid,
  pruneIcons,
  resolveIcons,
  withNewIcons,
  type IconCell,
  type IconGrid,
  type IconLayout,
} from "./icon-layout";

// Feature: clayos-os-layer, Property 1: The icon layout gives every app exactly one cell

const POOL = Array.from({ length: 60 }, (_, i) => `app${i}`);
const k = (c: IconCell): string => `${c.col},${c.row}`;
const inGrid = (c: IconCell, g: IconGrid): boolean =>
  c.col >= 0 && c.row >= 0 && c.col < g.cols && c.row < g.rows;

interface Work {
  width: number;
  height: number;
}
interface State {
  species: string[];
  saved: IconLayout;
  work: Work;
}

const workArb: fc.Arbitrary<Work> = fc.record({
  width: fc.integer({ min: 120, max: 3000 }),
  height: fc.integer({ min: 120, max: 2000 }),
});
const cellArb: fc.Arbitrary<IconCell> = fc.record({
  col: fc.integer({ min: -2, max: 40 }),
  row: fc.integer({ min: -2, max: 40 }),
});
const stepArb = fc.record({
  kind: fc.constantFrom("add", "remove", "drop", "resize"),
  pick: fc.nat(1000),
  point: fc.record({
    x: fc.integer({ min: -500, max: 4000 }),
    y: fc.integer({ min: -500, max: 3000 }),
  }),
  work: workArb,
});
const startArb = fc.record({
  species: fc.uniqueArray(fc.integer({ min: 0, max: 59 }), { minLength: 1, maxLength: 40 }),
  saved: fc.array(fc.tuple(fc.integer({ min: 0, max: 59 }), cellArb), { maxLength: 60 }),
  work: workArb,
});

function check(s: State): { grid: IconGrid; shown: Map<string, IconCell> } {
  const grid = iconGrid(s.work, s.species.length);
  const shown = resolveIcons(s.saved, s.species, grid);
  expect([...shown.keys()]).toEqual(s.species);
  expect(new Set([...shown.values()].map(k)).size).toBe(s.species.length);
  for (const c of shown.values()) expect(inGrid(c, grid)).toBe(true);
  const taken = new Set<string>();
  for (const id of s.species) {
    const c = Object.hasOwn(s.saved, id) ? s.saved[id] : undefined;
    if (c && inGrid(c, grid) && !taken.has(k(c))) {
      expect(shown.get(id)).toEqual(c);
      taken.add(k(c));
    }
  }
  return { grid, shown };
}

describe("icon layout (Property 1)", () => {
  it("gives every app exactly one cell through add, remove, drop and resize", () => {
    fc.assert(
      fc.property(startArb, fc.array(stepArb, { maxLength: 15 }), (start, steps) => {
        let s: State = {
          species: start.species.map((i) => POOL[i]),
          saved: Object.fromEntries(start.saved.map(([i, c]) => [POOL[i], c])),
          work: start.work,
        };
        check(s);
        for (const step of steps) {
          const { shown } = check(s);
          if (step.kind === "add") {
            const free = POOL.filter((p) => !s.species.includes(p));
            if (free.length === 0) continue;
            const name = free[step.pick % free.length];
            const species = [...s.species, name];
            const grid = iconGrid(s.work, species.length);
            const next = resolveIcons(s.saved, species, grid);
            const saved = withNewIcons(s.saved, next);
            const cell = next.get(name)!;
            if (Object.hasOwn(s.saved, name) && next.get(name) && k(saved[name]) === k(s.saved[name])) {
              // had a saved claim: it is kept or relocated like any other
            } else {
              const others = new Set(species.filter((x) => x !== name).map((x) => k(next.get(x)!)));
              const firstFree = cellOrder(grid).find((c) => !others.has(k(c)))!;
              expect(cell).toEqual(firstFree);
            }
            s = { ...s, species, saved };
          } else if (step.kind === "remove") {
            if (s.species.length === 0) continue;
            const name = s.species[step.pick % s.species.length];
            const species = s.species.filter((x) => x !== name);
            const saved = pruneIcons(s.saved, species);
            s = { ...s, species, saved };
            expect(Object.hasOwn(saved, name)).toBe(false);
            expect(resolveIcons(saved, species, iconGrid(s.work, species.length)).has(name)).toBe(false);
          } else if (step.kind === "drop") {
            if (s.species.length === 0) continue;
            const name = s.species[step.pick % s.species.length];
            const grid = iconGrid(s.work, s.species.length);
            const target = cellAt(step.point, grid);
            const from = shown.get(name)!;
            const occupant = s.species.find((x) => x !== name && k(shown.get(x)!) === k(target));
            const saved = dropIcon(s.saved, shown, name, target);
            const after = resolveIcons(saved, s.species, grid);
            expect(after.get(name)).toEqual(target);
            if (occupant) expect(after.get(occupant)).toEqual(from);
            s = { ...s, saved };
          } else {
            const before = s.saved;
            s = { ...s, work: step.work };
            expect(s.saved).toBe(before);
          }
          check(s);
        }
      }),
      { numRuns: 200 },
    );
  });
});
