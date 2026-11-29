import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseVisualGenome } from "../schema";
import {
  arbColor,
  arbColorPair,
  arbFailingPairColors,
  arbMalformedColor,
  arbPairColorsMixed,
  arbPassingPairColors,
  arbVisualGenome,
  arbVisualGenomeAaMixed,
  arbVisualGenomeWithPairs,
  type PairColors,
} from "./arbitraries";

/** The only accepted color form, written independently of the arbitraries' own copy. */
const VALID_COLOR = /^#[0-9A-Fa-f]{6}$/;

const PAIR_KEYS = ["ink", "ground", "surface", "muted", "onAccent", "accent"] as const;

/**
 * Sanity checks for the visual genome and color arbitraries. Tasks 5.3, 5.4 and 5.6
 * to 5.10 build their properties on these, so a generator that drifts from the
 * schema is caught here instead of showing up as a confusing failure there. They do
 * not check AA outcomes: that belongs to the contrast tests.
 */
describe("color arbitraries", () => {
  it("arbColor always produces #RRGGBB", () => {
    fc.assert(
      fc.property(arbColor, (color) => {
        expect(color).toMatch(VALID_COLOR);
      }),
      { numRuns: 200 },
    );
  });

  it("arbColorPair always produces two #RRGGBB colors", () => {
    fc.assert(
      fc.property(arbColorPair, ([a, b]) => {
        expect(a).toMatch(VALID_COLOR);
        expect(b).toMatch(VALID_COLOR);
      }),
      { numRuns: 200 },
    );
  });

  it("arbMalformedColor never produces #RRGGBB", () => {
    fc.assert(
      fc.property(arbMalformedColor, (value) => {
        expect(value).not.toMatch(VALID_COLOR);
      }),
      { numRuns: 200 },
    );
  });

  it("arbColor covers upper, lower and mixed case, black and white", () => {
    const colors = fc.sample(arbColor, { numRuns: 500, seed: 1 });
    expect(colors.some((color) => color === color.toUpperCase())).toBe(true);
    expect(colors.some((color) => color === color.toLowerCase() && color !== color.toUpperCase())).toBe(true);
    expect(colors.some((color) => color !== color.toLowerCase() && color !== color.toUpperCase())).toBe(true);
    expect(colors).toContain("#000000");
    expect(colors).toContain("#FFFFFF");
  });

  it("arbMalformedColor covers the empty string, no '#', the #RGB shorthand and a non-hex character", () => {
    const values = fc.sample(arbMalformedColor, { numRuns: 1000, seed: 2 });
    expect(values).toContain("");
    expect(values.some((value) => /^[0-9A-Fa-f]{6}$/.test(value))).toBe(true);
    expect(values.some((value) => /^#[0-9A-Fa-f]{3}$/.test(value))).toBe(true);
    expect(values.some((value) => /^#[0-9A-Fa-f]{8}$/.test(value))).toBe(true);
    expect(values.some((value) => /^#.{6}$/s.test(value) && !/^#[0-9A-Fa-f]{6}$/.test(value))).toBe(true);
  });
});

describe("visual genome arbitraries", () => {
  it("arbVisualGenome only produces genomes that parseVisualGenome accepts, unchanged", () => {
    fc.assert(
      fc.property(arbVisualGenome, (genome) => {
        const result = parseVisualGenome(genome);
        expect(result.ok ? [] : result.errors).toEqual([]);
        if (result.ok) expect(result.value).toStrictEqual(genome);
      }),
      { numRuns: 200 },
    );
  });

  it("arbVisualGenome output is equal to its own JSON round trip", () => {
    fc.assert(
      fc.property(arbVisualGenome, (genome) => {
        expect(JSON.parse(JSON.stringify(genome))).toStrictEqual(genome);
      }),
      { numRuns: 200 },
    );
  });

  it("leaves name out when absent and never sets it to undefined", () => {
    const genomes = fc.sample(arbVisualGenome, { numRuns: 300, seed: 3 });
    expect(genomes.some((genome) => "name" in genome)).toBe(true);
    expect(genomes.some((genome) => !("name" in genome))).toBe(true);
    for (const genome of genomes) expect(Object.values(genome)).not.toContain(undefined);
  });

  it("covers 0 to 2 parents, empty and non-empty locked lists, and a scale that is not always 1", () => {
    const genomes = fc.sample(arbVisualGenome, { numRuns: 300, seed: 4 });
    expect(new Set(genomes.map((genome) => genome.parents.length))).toEqual(new Set([0, 1, 2]));
    expect(genomes.some((genome) => genome.locked.length === 0)).toBe(true);
    expect(genomes.some((genome) => genome.locked.length > 0)).toBe(true);
    expect(new Set(genomes.map((genome) => genome.type.scale)).size).toBeGreaterThan(1);
  });
});

describe("visual genome arbitraries with chosen pair colors", () => {
  it("arbVisualGenomeWithPairs sets the six pair colors and leaves the genome valid", () => {
    const chosen: PairColors = {
      ink: "#010203",
      ground: "#040506",
      surface: "#070809",
      muted: "#0a0b0c",
      onAccent: "#0D0E0F",
      accent: "#101112",
    };
    fc.assert(
      fc.property(arbVisualGenomeWithPairs(fc.constant(chosen)), (genome) => {
        for (const key of PAIR_KEYS) expect(genome.colors[key]).toBe(chosen[key]);
        const result = parseVisualGenome(genome);
        expect(result.ok ? [] : result.errors).toEqual([]);
        if (result.ok) expect(result.value).toStrictEqual(genome);
      }),
      { numRuns: 100 },
    );
  });

  it.each([
    ["arbVisualGenomeAaMixed", arbVisualGenomeAaMixed],
    ["arbVisualGenomeWithPairs(arbPassingPairColors)", arbVisualGenomeWithPairs(arbPassingPairColors)],
    ["arbVisualGenomeWithPairs(arbFailingPairColors)", arbVisualGenomeWithPairs(arbFailingPairColors)],
  ])("%s only produces genomes that validate and survive a JSON round trip", (_name, arbitrary) => {
    fc.assert(
      fc.property(arbitrary, (genome) => {
        const result = parseVisualGenome(genome);
        expect(result.ok ? [] : result.errors).toEqual([]);
        expect(JSON.parse(JSON.stringify(genome))).toStrictEqual(genome);
      }),
      { numRuns: 200 },
    );
  });

  it("every pair-color arbitrary produces six valid colors", () => {
    for (const arbitrary of [arbPassingPairColors, arbFailingPairColors, arbPairColorsMixed]) {
      fc.assert(
        fc.property(arbitrary, (pair) => {
          expect(Object.keys(pair).sort()).toEqual([...PAIR_KEYS].sort());
          for (const key of PAIR_KEYS) expect(pair[key]).toMatch(VALID_COLOR);
        }),
        { numRuns: 100 },
      );
    }
  });
});
