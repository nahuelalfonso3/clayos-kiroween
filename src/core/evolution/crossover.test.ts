import { describe, expect, it } from "vitest";
import en from "../../i18n/en.json";
import type { AppGenome, Block } from "../genome/schema";
import type { CollectionSchema } from "../store";
import { createRandom } from "../time/random";
import { crossover, cutPairs, cutRejection, type CrossoverInput } from "./crossover";
import type { Translate } from "./types";

// Example tests for the Crossover (Requirements 2.1–2.7, 3.1–3.6).

const t: Translate = (key, values = {}) => {
  const template = (en as Record<string, string>)[key];
  if (template === undefined) throw new Error(`missing key ${key}`);
  return template.replace(/\{(\w+)\}/g, (_match, name: string) => String(values[name]));
};

const AT = new Date("2026-02-01T10:00:00.000Z");

const block = (id: string, type: Block["type"], extra: Record<string, unknown> = {}): Block =>
  ({ id, type, props: {}, ...extra }) as Block;

const genome = (species: string, blocks: Block[], over: Partial<AppGenome> = {}): AppGenome => ({
  format: 1,
  id: `${species}-v1`,
  species,
  gen: 1,
  parents: [],
  born: "2026-01-01T00:00:00.000Z",
  request: `Request ${species}`,
  purpose: `Purpose ${species}`,
  environments: ["any"],
  blocks,
  locked: [],
  hypothesis: null,
  ...over,
});

const collection = (name: string, fields: string[], systemSource = false): CollectionSchema => ({
  name,
  fields,
  systemSource,
});

type Population = CrossoverInput["population"];

const living = (...genomes: AppGenome[]): Population =>
  genomes.map((g) => ({ id: g.id, species: g.species, status: "alive", genome: g }));

function input(a: AppGenome, b: AppGenome, over: Partial<CrossoverInput> = {}): CrossoverInput {
  return {
    a,
    b,
    population: living(a, b),
    collections: { a: [], b: [] },
    random: createRandom(1),
    t,
    at: AT,
    ...over,
  };
}

const expenses = collection("expenses", ["amount", "at"]);
const news = collection("news", ["title", "url"], true);

const spending = (): AppGenome =>
  genome("spending", [
    block("log", "form", { writes: "expenses" }),
    block("total", "text", { reads: "expenses" }),
    block("list", "list", { reads: "expenses" }),
  ]);
const devNews = (): AppGenome =>
  genome("dev-news", [block("feed", "cards", { reads: "news" }), block("note", "text")]);

const defaults = (): CrossoverInput =>
  input(spending(), devNews(), { collections: { a: [expenses], b: [news] } });

function hybridOf(result: ReturnType<typeof crossover>) {
  if (result.kind !== "hybrid") throw new Error(`expected a hybrid, got ${result.code}`);
  return result.proposal;
}

describe("crossover: No_Hybrid codes", () => {
  it("same-species when both parents share a species", () => {
    const a = genome("spending", [block("x", "text")]);
    const b = genome("spending", [block("y", "text")], { id: "spending-v2" });
    expect(crossover(input(a, b))).toEqual({ kind: "none", code: "same-species" });
  });

  it("not-alive when a parent is a Fossil or missing from the Population", () => {
    const a = genome("one", [block("x", "text")]);
    const b = genome("two", [block("y", "text")]);
    const fossil: Population = [
      { id: a.id, species: a.species, status: "alive", genome: a },
      { id: b.id, species: b.species, status: "fossil", genome: b },
    ];
    expect(crossover(input(a, b, { population: fossil }))).toEqual({ kind: "none", code: "not-alive" });
    expect(crossover(input(a, b, { population: living(a) }))).toEqual({ kind: "none", code: "not-alive" });
  });

  it("no-valid-cut when every Cut_Pair is rejected", () => {
    const a = genome("one", [block("same", "text")]);
    const b = genome("two", [block("same", "text")]);
    expect(cutRejection(input(a, b), { i: 1, j: 0 })).toBe("duplicate-id");
    expect(crossover(input(a, b))).toEqual({ kind: "none", code: "no-valid-cut" });
  });
});

describe("cutPairs", () => {
  it("lists all 6 pairs of (3, 2) exactly once", () => {
    const pairs = cutPairs(3, 2);
    expect(pairs).toHaveLength(6);
    expect(new Set(pairs.map((p) => `${p.i}:${p.j}`)).size).toBe(6);
    for (const i of [1, 2, 3]) for (const j of [0, 1]) expect(pairs).toContainEqual({ i, j });
  });
});

describe("crossover: the proposal", () => {
  it("gives deep-equal results for the same seed, parents and Population", () => {
    const first = crossover({ ...defaults(), random: createRandom(42) });
    const second = crossover({ ...defaults(), random: createRandom(42) });
    expect(first.kind).toBe("hybrid");
    expect(second).toEqual(first);
  });

  it("sets gen to the larger parent gen plus 1, parents to both ids and a -v1 id", () => {
    const a = genome("one", [block("x", "text")], { gen: 2 });
    const b = genome("two", [block("y", "text")], { gen: 5 });
    const { hybrid } = hybridOf(crossover(input(a, b)));
    expect(hybrid.gen).toBe(6);
    expect(hybrid.parents).toEqual([a.id, b.id]);
    expect(hybrid.id).toBe("one-two-v1");
    expect(hybrid.born).toBe(AT.toISOString());
  });

  it("keeps a custom block's piece and every other key", () => {
    const custom = block("fancy", "custom", { piece: "piece-1", reads: "expenses", props: { size: 3 } });
    const a = genome("one", [custom]);
    const b = genome("two", [block("y", "text")]);
    const proposal = hybridOf(crossover(input(a, b, { collections: { a: [expenses], b: [] } })));
    expect(proposal.hybrid.blocks[0]).toEqual(custom);
    expect(proposal.hybrid.blocks[0]).not.toBe(custom);
  });
});

describe("crossover: Collections", () => {
  const notesA = collection("notes", ["text"]);
  const notesB = collection("notes", ["title"]);
  const a = genome("one", [block("n", "list", { reads: "notes" })]);
  const b = genome("two", [block("m", "list", { reads: "notes" })]);

  it("rejects the cut that needs both definitions of a Collection", () => {
    const conflicting = input(a, b, { collections: { a: [notesA], b: [notesB] } });
    expect(cutRejection(conflicting, { i: 1, j: 0 })).toBe("collection-conflict");
    expect(crossover(conflicting)).toEqual({ kind: "none", code: "no-valid-cut" });
  });

  it("accepts a cut that binds no conflicting Collection", () => {
    const a2 = genome("one", [block("x", "text"), block("n", "list", { reads: "notes" })]);
    const b2 = genome("two", [block("m", "list", { reads: "notes" }), block("y", "text")]);
    const conflicting = input(a2, b2, { collections: { a: [notesA], b: [notesB] } });
    expect(cutRejection(conflicting, { i: 1, j: 1 })).toBeNull();
  });

  it("takes each Collection definition from the parent that defines it", () => {
    const proposal = hybridOf(crossover(defaults()));
    const names = proposal.collections.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    for (const c of proposal.collections) {
      expect(c).toEqual(c.name === "expenses" ? expenses : news);
    }
  });
});

describe("crossover: End_Condition", () => {
  const items = collection("items", ["title"]);
  const endA = { when: "allRead", message: "A is done" };
  const endB = { when: "timerDone", message: "B is done" };

  it("keeps Parent_A's when it fits", () => {
    const a = genome("one", [block("c", "cards", { reads: "items" })], { end: endA });
    const b = genome("two", [block("t", "timer")], { end: endB });
    const { hybrid } = hybridOf(crossover(input(a, b, { collections: { a: [items], b: [] } })));
    expect(hybrid.end).toEqual(endA);
  });

  it("uses Parent_B's when A's does not fit", () => {
    const a = genome("one", [block("x", "text")], { end: endA });
    const b = genome("two", [block("t", "timer")], { end: endB });
    const { hybrid } = hybridOf(crossover(input(a, b)));
    expect(hybrid.end).toEqual(endB);
  });

  it("has none when neither fits", () => {
    const a = genome("one", [block("x", "text")], { end: endA });
    const b = genome("two", [block("y", "text")], { end: endB });
    const { hybrid } = hybridOf(crossover(input(a, b)));
    expect(Object.hasOwn(hybrid, "end")).toBe(false);
  });
});

describe("crossover: locks", () => {
  const props = { x: 1 };
  const lockedA = (): AppGenome =>
    genome(
      "one",
      [block("a1", "text", { props }), block("a2", "text", { props }), block("a3", "text")],
      { locked: ["blocks.a1.props.x", "blocks.a2.props.x"] },
    );
  const single = (): AppGenome => genome("two", [block("b1", "text")]);

  it("rejects a cut inside a Locked_Run", () => {
    expect(cutRejection(input(lockedA(), single()), { i: 1, j: 0 })).toBe("splits-locked-run");
  });

  it("rejects a cut inside a Locked_Run of Parent_B", () => {
    const a = genome("one", [block("a1", "text")]);
    const b = genome(
      "two",
      [block("b1", "text"), block("b2", "text"), block("b3", "text")],
      { locked: ["blocks.b1.props.x", "blocks.b2.props.x"] },
    );
    expect(cutRejection(input(a, b), { i: 1, j: 1 })).toBe("splits-locked-run");
  });

  it("keeps the run and its lock when the cut is at the edge of the run", () => {
    const a = lockedA();
    const request = input(a, single());
    expect(cutRejection(request, { i: 2, j: 0 })).toBeNull();
    expect(cutRejection(request, { i: 3, j: 0 })).toBeNull();
    const { hybrid } = hybridOf(crossover(request));
    expect(hybrid.locked).toEqual(["blocks.a1.props.x", "blocks.a2.props.x"]);
    expect(hybrid.blocks.slice(0, 2)).toEqual(a.blocks.slice(0, 2));
  });

  it("rejects a cut when a kept non-block lock path changes value", () => {
    const a = genome("one", [block("x", "text")], { locked: ["environments"], environments: ["morning"] });
    const night = genome("two", [block("y", "text")], { environments: ["night"] });
    expect(cutRejection(input(a, night), { i: 1, j: 0 })).toBe("lock-changed");

    const morning = genome("two", [block("y", "text")], { environments: ["morning"] });
    expect(cutRejection(input(a, morning), { i: 1, j: 0 })).toBeNull();
  });

  it("rejects when Parent_B locks the purpose and the Hybrid takes Parent_A's", () => {
    const a = genome("one", [block("x", "text")]);
    const b = genome("two", [block("y", "text")], { locked: ["purpose"] });
    expect(cutRejection(input(a, b), { i: 1, j: 0 })).toBe("lock-changed");
  });
});
