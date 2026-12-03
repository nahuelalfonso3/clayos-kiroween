import { isBindableGenome } from "../genome/bindable";
import type { AppGenome, Block } from "../genome/schema";
import { parseAppGenome } from "../genome/validate";
import type { CollectionSchema } from "../store";
import type { Random } from "../time/random";
import { hybridReasonValues, hybridSpecies, type HybridReasonValues } from "./hybrid-text";
import { deepEqual, valueAt } from "./paths";
import type { Specimen, Translate } from "./types";

export interface CrossoverInput {
  a: AppGenome;
  b: AppGenome;
  population: readonly Pick<Specimen, "id" | "species" | "status" | "genome">[];
  /** Schemas of the Collections each parent binds, as the Profile's store defines them. */
  collections: { a: readonly CollectionSchema[]; b: readonly CollectionSchema[] };
  random: Random;
  t: Translate;
  /** The birth instant, passed in as a value; the Crossover reads no clock. */
  at: Date;
}

/** `i` in 1..|A|, `j` in 0..|B|-1. */
export type CutPair = { i: number; j: number };

export interface HybridProposal {
  hybrid: AppGenome;
  cut: CutPair;
  /** For each child block, the parent it came from, in block order. */
  origins: readonly ("a" | "b")[];
  /** The Collections the Hybrid binds, each with its parent's definition. */
  collections: readonly CollectionSchema[];
  reason: { key: "hybrid.reason"; values: HybridReasonValues };
  title: { key: "hybrid.title"; values: { a: string; b: string } };
}

export type NoHybridCode = "same-species" | "not-alive" | "no-valid-cut";

export type CrossoverResult =
  | { kind: "hybrid"; proposal: HybridProposal }
  | { kind: "none"; code: NoHybridCode };

export type CutRejection =
  | "block-count"
  | "duplicate-id"
  | "unbound"
  | "collection-conflict"
  | "splits-locked-run"
  | "lock-changed"
  | "invalid-genome"
  | "not-bindable";

const MAX_BLOCKS = 12;

/** What an `end` condition needs from the child's blocks. Unknown `when` values never fit. */
const END_NEEDS: Readonly<Record<string, (blocks: readonly Block[]) => boolean>> = {
  timerDone: (blocks) => blocks.some((b) => b.type === "timer"),
  allRead: (blocks) => blocks.some((b) => b.type === "cards" && b.reads !== undefined),
};

/** Every Cut_Pair once: `i` in 1..nA, `j` in 0..nB-1. */
export function cutPairs(nA: number, nB: number): CutPair[] {
  const pairs: CutPair[] = [];
  for (let i = 1; i <= nA; i += 1) {
    for (let j = 0; j < nB; j += 1) pairs.push({ i, j });
  }
  return pairs;
}

/** `A.blocks[0..i-1]` then `B.blocks[j..]`, each block deep-copied whole. */
export function childOf(a: AppGenome, b: AppGenome, cut: CutPair): Block[] {
  return [...a.blocks.slice(0, cut.i), ...b.blocks.slice(cut.j)].map((block) => structuredClone(block));
}

function lockedBlockId(path: string): string | undefined {
  const segments = path.split(".");
  return segments[0] === "blocks" && segments.length >= 2 ? segments[1] : undefined;
}

function lockedIds(genome: AppGenome): Set<string> {
  const ids = new Set<string>();
  for (const path of genome.locked) {
    const id = lockedBlockId(path);
    if (id !== undefined) ids.add(id);
  }
  return ids;
}

/** True when blocks `left` and `right` (adjacent positions) both belong to one Locked_Run. */
function insideRun(genome: AppGenome, left: number): boolean {
  const ids = lockedIds(genome);
  const l = genome.blocks[left];
  const r = genome.blocks[left + 1];
  return l !== undefined && r !== undefined && ids.has(l.id) && ids.has(r.id);
}

function sameDefinition(x: CollectionSchema, y: CollectionSchema): boolean {
  return (
    x.systemSource === y.systemSource &&
    deepEqual([...x.fields].sort(), [...y.fields].sort())
  );
}

function endFits(end: AppGenome["end"], blocks: readonly Block[]): boolean {
  if (end === undefined || !Object.hasOwn(END_NEEDS, end.when)) return false;
  return (END_NEEDS[end.when] as (b: readonly Block[]) => boolean)(blocks);
}

interface Built {
  hybrid: AppGenome;
  origins: ("a" | "b")[];
  collections: CollectionSchema[];
}

function build(input: CrossoverInput, cut: CutPair): Built {
  const { a, b, population, t, at } = input;
  const blocks = childOf(a, b, cut);
  const origins: ("a" | "b")[] = blocks.map((_, k) => (k < cut.i ? "a" : "b"));

  const species = hybridSpecies(a.species, b.species, population);
  const takenA = new Set(a.blocks.slice(0, cut.i).map((x) => x.id));
  const takenB = new Set(b.blocks.slice(cut.j).map((x) => x.id));

  const locked: string[] = [];
  const addLock = (path: string): void => {
    if (!locked.includes(path)) locked.push(path);
  };
  for (const path of a.locked) {
    const id = lockedBlockId(path);
    if (id !== undefined && takenA.has(id)) addLock(path);
  }
  for (const path of b.locked) {
    const id = lockedBlockId(path);
    if (id !== undefined && takenB.has(id)) addLock(path);
  }
  for (const path of [...a.locked, ...b.locked]) {
    if (lockedBlockId(path) === undefined) addLock(path);
  }

  const environments =
    a.environments.includes("any") || b.environments.includes("any")
      ? ["any"]
      : [...new Set([...a.environments, ...b.environments])];

  const values = hybridReasonValues(a, b, origins, blocks, t);
  const end = endFits(a.end, blocks) ? a.end : endFits(b.end, blocks) ? b.end : undefined;

  const hybrid: AppGenome = {
    format: 1,
    id: `${species}-v1`,
    species,
    gen: Math.max(a.gen, b.gen) + 1,
    parents: [a.id, b.id],
    born: at.toISOString(),
    request: t("hybrid.request", { a: a.request, b: b.request }),
    purpose: a.purpose,
    environments,
    blocks,
    ...(end !== undefined ? { end: structuredClone(end) } : {}),
    locked,
    hypothesis: t("hybrid.reason", { ...values }),
  };

  const collections: CollectionSchema[] = [];
  blocks.forEach((block, k) => {
    const own = origins[k] === "a" ? input.collections.a : input.collections.b;
    for (const name of [block.reads, block.writes]) {
      if (name === undefined || collections.some((c) => c.name === name)) continue;
      const schema = own.find((c) => c.name === name);
      if (schema !== undefined) collections.push(structuredClone(schema));
    }
  });
  return { hybrid, origins, collections };
}

export function cutRejection(input: CrossoverInput, cut: CutPair): CutRejection | null {
  const { a, b } = input;
  const count = cut.i + (b.blocks.length - cut.j);
  if (count < 1 || count > MAX_BLOCKS) return "block-count";

  const blocks = childOf(a, b, cut);
  if (new Set(blocks.map((x) => x.id)).size !== blocks.length) return "duplicate-id";

  const origins = blocks.map((_, k) => (k < cut.i ? "a" : "b"));
  const bound = new Set<string>();
  for (let k = 0; k < blocks.length; k += 1) {
    const block = blocks[k] as Block;
    const own = origins[k] === "a" ? input.collections.a : input.collections.b;
    for (const name of [block.reads, block.writes]) {
      if (name === undefined) continue;
      if (!own.some((c) => c.name === name)) return "unbound";
      bound.add(name);
    }
  }

  for (const name of bound) {
    const ca = input.collections.a.find((c) => c.name === name);
    const cb = input.collections.b.find((c) => c.name === name);
    if (ca !== undefined && cb !== undefined && !sameDefinition(ca, cb)) return "collection-conflict";
  }

  if (insideRun(a, cut.i - 1) || (cut.j >= 1 && insideRun(b, cut.j - 1))) return "splits-locked-run";

  const { hybrid, collections } = build(input, cut);

  for (const [parent, paths] of [[a, a.locked], [b, b.locked]] as const) {
    for (const path of paths) {
      if (lockedBlockId(path) !== undefined) continue;
      if (!deepEqual(valueAt(parent, path), valueAt(hybrid, path))) return "lock-changed";
    }
  }

  if (!parseAppGenome(hybrid).ok) return "invalid-genome";

  const customIds = new Set(hybrid.blocks.filter((x) => x.type === "custom").map((x) => x.id));
  if (!isBindableGenome(hybrid, collections, undefined, customIds)) return "not-bindable";
  return null;
}

export function crossover(input: CrossoverInput): CrossoverResult {
  const { a, b, population, random } = input;
  if (a.species === b.species) return { kind: "none", code: "same-species" };

  const alive = (id: string): boolean =>
    population.some((s) => s.id === id && s.status === "alive");
  if (!alive(a.id) || !alive(b.id)) return { kind: "none", code: "not-alive" };

  const pairs = cutPairs(a.blocks.length, b.blocks.length);
  for (let k = pairs.length - 1; k > 0; k -= 1) {
    const r = random.nextInt(0, k);
    [pairs[k], pairs[r]] = [pairs[r] as CutPair, pairs[k] as CutPair];
  }

  for (const cut of pairs) {
    if (cutRejection(input, cut) !== null) continue;
    const { hybrid, origins, collections } = build(input, cut);
    const values = hybridReasonValues(a, b, origins, hybrid.blocks, input.t);
    return {
      kind: "hybrid",
      proposal: {
        hybrid,
        cut,
        origins,
        collections,
        reason: { key: "hybrid.reason", values },
        title: { key: "hybrid.title", values: { a: values.a, b: values.b } },
      },
    };
  }
  return { kind: "none", code: "no-valid-cut" };
}
