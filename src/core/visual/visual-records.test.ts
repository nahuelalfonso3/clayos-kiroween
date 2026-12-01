import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { generationsInOrder, lookReducer, type LookAction, type VisualLineage } from "./lineage";
import { VisualGenomeSchema, type VisualGenome } from "./schema";
import { diffVisualRecords, loadLineage, toVisualRecords } from "./visual-records";

function readGenome(file: string): VisualGenome {
  const path = fileURLToPath(new URL(`../../../genomes/visual/${file}`, import.meta.url));
  return VisualGenomeSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}

const arcilla = readGenome("arcilla-viva.json");
const dusk = readGenome("dusk.json");
const library = readGenome("library.json");
const shipped = [arcilla, dusk, library];

const T1 = "2026-11-24T09:00:00.000Z";
const T2 = "2026-11-24T10:00:00.000Z";
const T3 = "2026-11-24T11:00:00.000Z";

function bornGenome(id: string, name: string, gen = 2): VisualGenome {
  return { ...structuredClone(arcilla), id, name, gen, parents: [arcilla.id], locked: [] };
}

function bornRecord(genome: VisualGenome, status: string, enteredAt: string): Record<string, unknown> {
  return { id: `gen:${genome.id}`, kind: "born", genome, origin: "asked", status, enteredAt };
}

const find = (l: VisualLineage, id: string) => l.generations.find((g) => g.genome.id === id)!;

function run(lineage: VisualLineage, ...actions: LookAction[]): VisualLineage {
  return actions.reduce((l, a) => lookReducer(l, a).lineage, lineage);
}

describe("loadLineage (Requirements 2.3, 2.5, 2.6, 2.8)", () => {
  it("on an empty store makes Arcilla viva current and the others available", () => {
    const l = loadLineage(shipped, []);
    expect(l.unreadable).toBe(false);
    expect(l.currentId).toBe(arcilla.id);
    expect(find(l, arcilla.id)).toMatchObject({ origin: "installed", status: "current", shipped: true });
    expect(find(l, dusk.id)).toMatchObject({ origin: "example", status: "available", shipped: true });
    expect(find(l, library.id)).toMatchObject({ origin: "example", status: "available", shipped: true });
    expect(l.history).toEqual([]);
    expect(l.proposals).toEqual([]);
  });

  it("picks the latest enteredAt among several current records", () => {
    const a = bornGenome("visual-a", "A");
    const b = bornGenome("visual-b", "B");
    const l = loadLineage(shipped, [bornRecord(a, "current", T1), bornRecord(b, "current", T2)]);
    expect(l.currentId).toBe("visual-b");
    expect(find(l, "visual-a").status).toBe("fossil");
    expect(find(l, "visual-b").status).toBe("current");
  });

  it("skips a corrupt record", () => {
    const good = bornGenome("visual-good", "Good");
    const l = loadLineage(shipped, [
      { id: "gen:visual-bad", kind: "born", genome: { nonsense: true }, origin: "asked", status: "current", enteredAt: T2 },
      "garbage",
      null,
      bornRecord(good, "current", T1),
    ]);
    expect(l.currentId).toBe("visual-good");
    expect(l.generations.some((g) => g.genome.id === "visual-bad")).toBe(false);
    expect(l.unreadable).toBe(false);
  });

  it("flags unreadable and falls back to Arcilla viva when the current genome fails AA", () => {
    const bad = bornGenome("visual-bad", "Bad");
    bad.colors = { ...bad.colors, ink: bad.colors.ground };
    const l = loadLineage(shipped, [bornRecord(bad, "current", T2)]);
    expect(l.unreadable).toBe(true);
    expect(l.currentId).toBe(arcilla.id);
    expect(find(l, arcilla.id).status).toBe("current");
    expect(find(l, "visual-bad").status).toBe("fossil");
  });
});

describe("toVisualRecords (Requirements 2.3, 2.5)", () => {
  it("stores nothing for a fresh lineage", () => {
    expect(toVisualRecords(loadLineage(shipped, []), shipped)).toEqual([]);
  });

  it("round-trips born, shipped-override and proposal records", () => {
    const start = loadLineage(shipped, []);
    const l = run(
      start,
      { type: "born", changeId: "c1", genome: bornGenome("visual-n", "N"), origin: "asked", at: T1 },
      { type: "restore", changeId: "r1", id: dusk.id, at: T2 },
      { type: "setLocked", locked: ["type"] },
      { type: "proposed", pattern: "night-dimming", at: T3 },
    );
    const records = toVisualRecords(l, shipped);
    const kinds = records.map((r) => r.kind).sort();
    expect(kinds).toContain("born");
    expect(kinds).toContain("shipped");
    expect(kinds).toContain("proposal");

    const back = loadLineage(shipped, records);
    expect(back.unreadable).toBe(false);
    expect(back.currentId).toBe(dusk.id);
    expect(back.history).toEqual([]);
    expect(back.proposals).toEqual(l.proposals);
    expect(generationsInOrder(back)).toEqual(generationsInOrder(l));
  });
});

describe("diffVisualRecords", () => {
  it("lists only changed records and removed ids", () => {
    const start = loadLineage(shipped, []);
    const one = toVisualRecords(
      run(start, { type: "born", changeId: "c1", genome: bornGenome("visual-n", "N"), origin: "asked", at: T1 }),
      shipped,
    );
    const two = toVisualRecords(
      run(
        start,
        { type: "born", changeId: "c1", genome: bornGenome("visual-n", "N"), origin: "asked", at: T1 },
        { type: "born", changeId: "c2", genome: bornGenome("visual-m", "M", 3), origin: "asked", at: T2 },
      ),
      shipped,
    );
    const { puts, removes } = diffVisualRecords(one, two);
    // n became a fossil and m is new; the unchanged Arcilla override is not listed.
    expect(puts.map((r) => r.id).sort()).toEqual(["gen:visual-m", "gen:visual-n"]);
    expect(removes).toEqual([]);

    expect(diffVisualRecords(two, two)).toEqual({ puts: [], removes: [] });
    expect(diffVisualRecords(two, one).removes).toEqual(["gen:visual-m"]);
  });
});

describe("proposal records (Requirement 10.9)", () => {
  const start = loadLineage(shipped, []);

  it("loads a Spec 5 proposal record without the new fields", () => {
    const l = loadLineage(shipped, [
      { id: `proposal:night-dimming@${T1}`, kind: "proposal", pattern: "night-dimming", at: T1 },
    ]);
    expect(l.proposals).toEqual([{ pattern: "night-dimming", at: T1 }]);
  });

  it("round-trips a proposal with signalIds and generationId", () => {
    const l = run(start, {
      type: "proposed",
      pattern: "text-enlarging",
      at: T2,
      signalIds: ["e1", "e2", "e3"],
      generationId: "visual-larger",
    });
    const records = toVisualRecords(l, shipped);
    const proposal = records.find((r) => r.kind === "proposal");
    expect(proposal).toMatchObject({ signalIds: ["e1", "e2", "e3"], generationId: "visual-larger" });
    expect(loadLineage(shipped, records).proposals).toEqual(l.proposals);
  });

  it("round-trips a proposal without the new fields and writes none", () => {
    const l = run(start, { type: "proposed", pattern: "night-dimming", at: T3 });
    const records = toVisualRecords(l, shipped);
    const proposal = records.find((r) => r.kind === "proposal") as Record<string, unknown>;
    expect("signalIds" in proposal).toBe(false);
    expect("generationId" in proposal).toBe(false);
    expect(loadLineage(shipped, records).proposals).toEqual(l.proposals);
  });
});
