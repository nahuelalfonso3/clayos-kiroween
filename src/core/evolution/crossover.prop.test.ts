import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { routeFile } from "../../../scripts/validation-registry";
import { isBindableGenome } from "../genome/bindable";
import type { AppGenome, Block } from "../genome/schema";
import { arbAppGenome } from "../genome/testing/arbitraries";
import { parseAppGenome } from "../genome/validate";
import type { CollectionSchema } from "../store";
import { createRandom } from "../time/random";
import { crossover } from "./crossover";
import { isAcyclic, lineageGraph } from "./lineage";
import { lockablePaths } from "./paths";
import type { Specimen, SpecimenStatus } from "./types";

const AT = new Date("2026-11-24T09:12:00Z");
const t = (key: string, values?: Record<string, string | number>): string =>
  values === undefined ? key : `${key}:${JSON.stringify(values)}`;

const FIELDS = ["x", "y"] as const;

/** Maps every binding name to one of three Collection names, so the parents can share Collections. */
function rebind(block: Block, names: Map<string, string>): Block {
  const map = (name: string | undefined): string | undefined => {
    if (name === undefined) return undefined;
    if (!names.has(name)) names.set(name, `col${names.size % 3}`);
    return names.get(name);
  };
  const { reads, writes, ...rest } = block;
  const r = map(reads);
  const w = map(writes);
  return { ...rest, ...(r !== undefined ? { reads: r } : {}), ...(w !== undefined ? { writes: w } : {}) } as Block;
}

interface Parent {
  genome: AppGenome;
  schema: CollectionSchema[];
}

/** A valid, bindable genome with unique block ids, plus a Collection schema covering its bindings. */
function arbParent(prefix: "a" | "b", species: string): fc.Arbitrary<Parent> {
  return fc
    .record({ genome: arbAppGenome, field: fc.constantFrom(...FIELDS) })
    .chain(({ genome, field }) => {
      const names = new Map<string, string>();
      const blocks = genome.blocks.map((b, i) => ({ ...rebind(b, names), id: `${prefix}${i}` }) as Block);
      const base: AppGenome = {
        ...genome,
        id: `${species}-v1`,
        species,
        parents: [],
        blocks,
        locked: [],
      };
      const used = new Set<string>();
      for (const b of blocks) for (const n of [b.reads, b.writes]) if (n !== undefined) used.add(n);
      const schema = [...used].map((name) => ({ name, fields: [field], systemSource: false }));
      return fc
        .subarray(lockablePaths(base), { maxLength: Math.min(4, lockablePaths(base).length) })
        .map((locked) => ({ genome: { ...base, locked }, schema }));
    });
}

const arbStatus: fc.Arbitrary<SpecimenStatus> = fc.constantFrom("alive", "on trial", "fossil", "extinct");

const arbCase = fc
  .record({
    a: arbParent("a", "alpha"),
    b: arbParent("b", "beta"),
    others: fc.array(
      fc.record({ species: fc.constantFrom("alpha", "beta", "alpha-beta", "alpha-beta-2", "gamma"), status: arbStatus }),
      { maxLength: 6 },
    ),
    seed: fc.integer({ min: 0, max: 0xffffffff }),
  })
  .map(({ a, b, others, seed }) => {
    const specimen = (genome: AppGenome, status: SpecimenStatus): Specimen => ({
      id: genome.id,
      species: genome.species,
      genome,
      status,
      number: 1,
      version: 1,
      nickname: "",
      enteredAt: AT.toISOString(),
      incumbentSince: null,
      askFrom: null,
      askAfter: 0,
    });
    const rest = others.map((o, i) =>
      specimen({ ...a.genome, id: `${o.species}-v${i + 2}`, species: o.species, parents: [a.genome.id] }, o.status),
    );
    const population = [specimen(a.genome, "alive"), specimen(b.genome, "alive"), ...rest];
    return { a, b, population, seed };
  });

describe("crossover (Property 1)", () => {
  // Feature: clayos-extras, Property 1: Every hybrid is a valid app with exactly two parents and an acyclic family
  it("every returned hybrid is a valid bindable app with parents [a, b] and an acyclic family", () => {
    // **Validates: Requirements 3.8, 3.7, 3.1**
    let hybrids = 0;
    fc.assert(
      fc.property(arbCase, ({ a, b, population, seed }) => {
        const result = crossover({
          a: a.genome,
          b: b.genome,
          population,
          collections: { a: a.schema, b: b.schema },
          random: createRandom(seed),
          t,
          at: AT,
        });
        if (result.kind !== "hybrid") return;
        hybrids += 1;
        const { proposal } = result;
        const hybrid = proposal.hybrid;

        expect(parseAppGenome(hybrid).ok).toBe(true);
        const entry = routeFile("genomes/apps/x.json");
        expect(entry).not.toBeNull();
        expect(entry?.schema.safeParse(hybrid).success).toBe(true);

        const takenCustomIds = new Set(hybrid.blocks.filter((x) => x.type === "custom").map((x) => x.id));
        expect(isBindableGenome(hybrid, proposal.collections, undefined, takenCustomIds)).toBe(true);

        expect(hybrid.parents).toEqual([a.genome.id, b.genome.id]);

        const hybridSpecimen = {
          id: hybrid.id,
          genome: hybrid,
        };
        expect(isAcyclic(lineageGraph([...population, hybridSpecimen]))).toBe(true);
      }),
      { numRuns: 200 },
    );
    expect(hybrids).toBeGreaterThan(0);
  });
});
