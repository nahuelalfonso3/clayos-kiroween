import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { createRandom } from "../time/random";
import type { AppGenome } from "../genome/schema";
import { taskShape } from "./user";

function genome(blocks: AppGenome["blocks"]): AppGenome {
  return {
    format: 1,
    id: "spending-v1",
    species: "spending",
    gen: 1,
    parents: [],
    born: "2026-11-23T00:00:00.000Z",
    request: "r",
    purpose: "p",
    environments: ["any"],
    blocks,
    locked: [],
    hypothesis: null,
  };
}

const form = { id: "log", type: "form", props: {}, writes: "expenses" } as const;
const total = { id: "total", type: "text", props: {}, reads: "expenses" } as const;
const list = { id: "list", type: "list", props: {}, reads: "expenses" } as const;

function mean(g: AppGenome, seed: number, n = 200) {
  const r = createRandom(seed);
  let d = 0;
  let s = 0;
  let regret = 0;
  for (let i = 0; i < n; i++) {
    const t = taskShape(g, r);
    d += t.durationMs;
    s += t.steps;
    regret += Number(t.regret.search) + Number(t.regret.reopen) + Number(t.regret.undo);
  }
  return { d: d / n, s: s / n, regret: regret / n };
}

describe("taskShape", () => {
  it("is deterministic for a seed", () => {
    const g = genome([form, total, list]);
    expect(taskShape(g, createRandom(3))).toEqual(taskShape(g, createRandom(3)));
  });

  it("costs less when the needed block comes first", () => {
    const early = mean(genome([total, list, form]), 1);
    const late = mean(genome([form, list, total]), 1);
    expect(early.d).toBeLessThan(late.d);
    expect(early.s).toBeLessThan(late.s);
  });

  it("raises regret when a needed block is hidden", () => {
    const shown = mean(genome([form, total]), 2);
    const hidden = mean(genome([form, { ...total, props: { hidden: true } }]), 2);
    expect(hidden.regret).toBeGreaterThan(shown.regret);
    expect(hidden.s).toBeGreaterThan(shown.s);
  });

  it("always yields positive duration and steps", () => {
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        const t = taskShape(genome([form, total]), createRandom(seed));
        return t.durationMs > 0 && t.steps >= 1;
      }),
    );
  });
});
