import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { generationsInOrder, lookReducer, type LookAction, type VisualLineage } from "./lineage";
import { loadLineage } from "./visual-records";
import { VisualGenomeSchema, type VisualGenome } from "./schema";

function readGenome(file: string): VisualGenome {
  const path = fileURLToPath(new URL(`../../../genomes/visual/${file}`, import.meta.url));
  return VisualGenomeSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}

const arcilla = readGenome("arcilla-viva.json");
const dusk = readGenome("dusk.json");
const library = readGenome("library.json");

function fresh(): VisualLineage {
  return loadLineage([arcilla, dusk, library], []);
}

function newborn(id: string, name: string, gen = 2, parent = arcilla.id): VisualGenome {
  return { ...structuredClone(arcilla), id, name, gen, parents: [parent], locked: [] };
}

function run(lineage: VisualLineage, ...actions: LookAction[]): VisualLineage {
  return actions.reduce((l, a) => lookReducer(l, a).lineage, lineage);
}

const T1 = "2026-11-24T09:00:00.000Z";
const T2 = "2026-11-24T10:00:00.000Z";
const T3 = "2026-11-24T11:00:00.000Z";

const find = (l: VisualLineage, id: string) => l.generations.find((g) => g.genome.id === id)!;

describe("generationsInOrder (Requirement 3.1)", () => {
  it("sorts by gen, then enteredAt, then id", () => {
    const base = fresh();
    const a = { ...newborn("visual-b", "B", 2), };
    const b = { ...newborn("visual-a", "A", 2), };
    const l = run(
      base,
      { type: "born", changeId: "c1", genome: a, origin: "asked", at: T2 },
      { type: "born", changeId: "c2", genome: b, origin: "asked", at: T2 },
    );
    // gen 1; gen 2 by enteredAt (dusk is shipped, epoch) then id (a before b); gen 3.
    expect(generationsInOrder(l).map((g) => g.genome.id)).toEqual([
      "visual-arcilla-viva",
      "visual-dusk",
      "visual-a",
      "visual-b",
      "visual-library",
    ]);
  });

  it("orders equal gens by enteredAt before id", () => {
    const l = run(
      fresh(),
      { type: "born", changeId: "c1", genome: newborn("visual-aaa", "Aaa", 2), origin: "asked", at: T2 },
    );
    const ids = generationsInOrder(l).map((g) => g.genome.id);
    // "visual-aaa" sorts before "visual-dusk" by id, but it entered later.
    expect(ids.indexOf("visual-dusk")).toBeLessThan(ids.indexOf("visual-aaa"));
  });

  it("does not mutate the lineage", () => {
    const l = fresh();
    const before = l.generations.map((g) => g.genome.id);
    generationsInOrder(l);
    expect(l.generations.map((g) => g.genome.id)).toEqual(before);
  });
});

describe("born (Requirements 5.6, 14.2)", () => {
  it("fossilizes the current generation with a Cause_Of_Death and makes the newborn current", () => {
    const g = newborn("visual-night", "Night", 2);
    const { lineage, outcome } = lookReducer(fresh(), {
      type: "born",
      changeId: "c1",
      genome: g,
      origin: "evolved",
      at: T1,
    });
    expect(outcome).toBe("applied");
    expect(lineage.currentId).toBe("visual-night");
    const old = find(lineage, arcilla.id);
    expect(old.status).toBe("fossil");
    expect(old.replacedAt).toBe(T1);
    expect(old.cause).toEqual({ byName: "Night", byGen: 2 });
    const born = find(lineage, "visual-night");
    expect(born).toMatchObject({ status: "current", origin: "evolved", shipped: false, enteredAt: T1 });
    expect(lineage.history).toHaveLength(1);
  });

  it("does not mutate its argument", () => {
    const l = fresh();
    const snapshot = structuredClone(l);
    lookReducer(l, { type: "born", changeId: "c1", genome: newborn("visual-n", "N"), origin: "asked", at: T1 });
    expect(l).toEqual(snapshot);
  });
});

describe("restore (Requirements 13.3, 14.3)", () => {
  it("keeps id, gen, parents and locked of the stored genome", () => {
    const l = run(fresh(), { type: "restore", changeId: "r1", id: dusk.id, at: T1 });
    expect(l.currentId).toBe(dusk.id);
    const restored = find(l, dusk.id);
    expect(restored.status).toBe("current");
    expect(restored.genome.id).toBe(dusk.id);
    expect(restored.genome.gen).toBe(dusk.gen);
    expect(restored.genome.parents).toEqual(dusk.parents);
    expect(restored.genome.locked).toEqual(dusk.locked);
    expect(find(l, arcilla.id)).toMatchObject({ status: "fossil", cause: { byName: "Dusk", byGen: 2 } });
  });

  it("ignores restoring the current generation or an unknown one", () => {
    const l = fresh();
    expect(lookReducer(l, { type: "restore", changeId: "r1", id: arcilla.id, at: T1 })).toEqual({
      lineage: l,
      outcome: "ignored",
    });
    expect(lookReducer(l, { type: "restore", changeId: "r2", id: "visual-nope", at: T1 }).outcome).toBe("ignored");
  });
});

describe("undo (Requirements 5.6, 14.4, 14.5)", () => {
  it("of a born removes the generation and restores the former status", () => {
    const base = fresh();
    const after = run(base, { type: "born", changeId: "c1", genome: newborn("visual-n", "N"), origin: "asked", at: T1 });
    const { lineage, outcome } = lookReducer(after, { type: "undo", changeId: "c1" });
    expect(outcome).toBe("applied");
    expect(lineage.generations.some((g) => g.genome.id === "visual-n")).toBe(false);
    expect(lineage.currentId).toBe(arcilla.id);
    expect(lineage.generations).toEqual(base.generations);
    expect(lineage.history).toEqual([]);
  });

  it("of a restore restores both formers", () => {
    const base = fresh();
    const after = run(base, { type: "restore", changeId: "r1", id: dusk.id, at: T1 });
    const { lineage } = lookReducer(after, { type: "undo", changeId: "r1" });
    expect(lineage.currentId).toBe(arcilla.id);
    expect(find(lineage, arcilla.id)).toEqual(find(base, arcilla.id));
    expect(find(lineage, dusk.id)).toEqual(find(base, dusk.id));
    expect(find(lineage, dusk.id).status).toBe("available");
  });

  it("two undos in a row step back twice", () => {
    const base = fresh();
    const l = run(
      base,
      { type: "born", changeId: "c1", genome: newborn("visual-n", "N"), origin: "asked", at: T1 },
      { type: "restore", changeId: "r1", id: dusk.id, at: T2 },
    );
    expect(l.currentId).toBe(dusk.id);
    const once = lookReducer(l, { type: "undo", changeId: "r1" }).lineage;
    expect(once.currentId).toBe("visual-n");
    const twice = lookReducer(once, { type: "undo", changeId: "c1" }).lineage;
    expect(twice.currentId).toBe(arcilla.id);
    expect(twice.generations).toEqual(base.generations);
  });

  it("of a non-top change is not-latest and changes nothing", () => {
    const l = run(
      fresh(),
      { type: "born", changeId: "c1", genome: newborn("visual-n", "N"), origin: "asked", at: T1 },
      { type: "born", changeId: "c2", genome: newborn("visual-m", "M", 3, "visual-n"), origin: "asked", at: T2 },
    );
    const res = lookReducer(l, { type: "undo", changeId: "c1" });
    expect(res.outcome).toBe("not-latest");
    expect(res.lineage).toBe(l);
  });

  it("of an unknown id is ignored", () => {
    expect(lookReducer(fresh(), { type: "undo", changeId: "zzz" }).outcome).toBe("ignored");
  });
});

describe("setLocked and proposed (Requirements 13.5, 14.7)", () => {
  it("setLocked replaces the current genome's locked list and adds no history entry", () => {
    const l = run(fresh(), { type: "setLocked", locked: ["colors.accent"] });
    expect(find(l, arcilla.id).genome.locked).toEqual(["colors.accent"]);
    expect(l.history).toEqual([]);
    expect(find(l, dusk.id).genome.locked).toEqual(dusk.locked);
  });

  it("proposed records the pattern", () => {
    const l = run(fresh(), { type: "proposed", pattern: "night-dimming", at: T3 });
    expect(l.proposals).toEqual([{ pattern: "night-dimming", at: T3 }]);
    expect(l.history).toEqual([]);
  });
});

describe("wear (Requirements 7.4, 7.8)", () => {
  it("makes the target current and leaves the replaced generation available with no cause", () => {
    const l = run(fresh(), { type: "wear", changeId: "w1", id: dusk.id, at: T1 });
    expect(l.currentId).toBe(dusk.id);
    expect(find(l, dusk.id).status).toBe("current");
    const replaced = find(l, arcilla.id);
    expect(replaced.status).toBe("available");
    expect(replaced.replacedAt).toBeUndefined();
    expect(replaced.cause).toBeUndefined();
    expect(l.history).toHaveLength(1);
    expect(l.history[0]).toMatchObject({ kind: "wear", restoredId: dusk.id, replacedId: arcilla.id });
  });

  it("undo of a wear restores both generations", () => {
    const base = fresh();
    const worn = run(base, { type: "wear", changeId: "w1", id: dusk.id, at: T1 });
    const { lineage, outcome } = lookReducer(worn, { type: "undo", changeId: "w1" });
    expect(outcome).toBe("applied");
    expect(lineage.currentId).toBe(arcilla.id);
    expect(find(lineage, arcilla.id)).toEqual(find(base, arcilla.id));
    expect(find(lineage, dusk.id)).toEqual(find(base, dusk.id));
    expect(lineage.history).toEqual([]);
  });

  it("is ignored for the current or an unknown generation", () => {
    const l = fresh();
    expect(lookReducer(l, { type: "wear", changeId: "w1", id: arcilla.id, at: T1 })).toEqual({
      lineage: l,
      outcome: "ignored",
    });
    expect(lookReducer(l, { type: "wear", changeId: "w2", id: "visual-nope", at: T1 }).outcome).toBe("ignored");
  });
});

describe("proposed provenance (Requirement 10.9)", () => {
  it("keeps signalIds and generationId", () => {
    const l = run(fresh(), {
      type: "proposed",
      pattern: "night-dimming",
      at: T3,
      signalIds: ["s1", "s2"],
      generationId: "visual-night",
    });
    expect(l.proposals).toEqual([
      { pattern: "night-dimming", at: T3, signalIds: ["s1", "s2"], generationId: "visual-night" },
    ]);
  });
});
