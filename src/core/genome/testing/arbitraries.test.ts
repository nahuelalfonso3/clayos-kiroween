import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { BLOCK_TYPES } from "../kit-types";
import { parseAppGenome } from "../validate";
import {
  arbAppGenome,
  arbBlock,
  arbCustomBlock,
  arbKitBlock,
  arbNonKitType,
  arbProps,
} from "./arbitraries";

/**
 * Sanity checks for the app genome arbitraries. Tasks 4.4 to 4.7 and 5.3 build
 * their properties on these, so a generator that drifts from the schema is caught
 * here instead of showing up as a confusing failure there.
 */
describe("app genome arbitraries", () => {
  it("arbAppGenome only produces genomes that parseAppGenome accepts", () => {
    fc.assert(
      fc.property(arbAppGenome, (genome) => {
        const result = parseAppGenome(genome);
        expect(result.ok ? [] : result.errors).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });

  it("arbNonKitType never produces one of the nine allowed block types", () => {
    fc.assert(
      fc.property(arbNonKitType, (type) => {
        expect(BLOCK_TYPES as readonly string[]).not.toContain(type);
      }),
      { numRuns: 200 },
    );
  });

  it("arbAppGenome output is equal to its own JSON round trip", () => {
    fc.assert(
      fc.property(arbAppGenome, (genome) => {
        expect(JSON.parse(JSON.stringify(genome))).toStrictEqual(genome);
      }),
      { numRuns: 200 },
    );
  });

  it("arbProps stays equal to its JSON round trip, including draws that hold -0", () => {
    // Seed 7 is a draw in which fast-check's raw `jsonValue` yields `-0`, which
    // JSON writes as `0`. The arbitrary must normalize it.
    for (const props of fc.sample(arbProps, { numRuns: 20000, seed: 7 })) {
      expect(JSON.parse(JSON.stringify(props))).toStrictEqual(props);
    }
  });

  it("arbBlock covers all nine types; only custom blocks carry piece", () => {
    const blocks = fc.sample(arbBlock, { numRuns: 500, seed: 1 });
    expect(new Set(blocks.map((block) => block.type))).toEqual(new Set(BLOCK_TYPES));
    for (const block of blocks) {
      expect("piece" in block).toBe(block.type === "custom");
    }
  });

  it("arbKitBlock never produces custom and arbCustomBlock always does", () => {
    for (const block of fc.sample(arbKitBlock, { numRuns: 100, seed: 2 })) {
      expect(block.type).not.toBe("custom");
      expect(block).not.toHaveProperty("piece");
    }
    for (const block of fc.sample(arbCustomBlock, { numRuns: 100, seed: 3 })) {
      expect(block.type).toBe("custom");
      expect(block).toHaveProperty("piece");
    }
  });

  it("leaves optional keys out when absent and never sets them to undefined", () => {
    const genomes = fc.sample(arbAppGenome, { numRuns: 300, seed: 4 });
    const blocks = genomes.flatMap((genome) => genome.blocks);

    for (const key of ["reads", "writes"] as const) {
      expect(blocks.some((block) => key in block)).toBe(true);
      expect(blocks.some((block) => !(key in block))).toBe(true);
    }
    expect(genomes.some((genome) => "end" in genome)).toBe(true);
    expect(genomes.some((genome) => !("end" in genome))).toBe(true);

    for (const object of [...genomes, ...blocks]) {
      expect(Object.values(object)).not.toContain(undefined);
    }
  });

  it("covers the genome-level ranges: 1 to 12 blocks, 0 to 2 parents, string or null hypothesis", () => {
    const genomes = fc.sample(arbAppGenome, { numRuns: 300, seed: 5 });
    const blockCounts = new Set(genomes.map((genome) => genome.blocks.length));
    const parentCounts = new Set(genomes.map((genome) => genome.parents.length));
    expect(Math.min(...blockCounts)).toBe(1);
    expect(Math.max(...blockCounts)).toBe(12);
    expect(parentCounts).toEqual(new Set([0, 1, 2]));
    expect(genomes.some((genome) => genome.hypothesis === null)).toBe(true);
    expect(genomes.some((genome) => typeof genome.hypothesis === "string")).toBe(true);
  });
});
