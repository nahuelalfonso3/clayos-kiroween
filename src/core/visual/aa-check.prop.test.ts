import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkAa, contrastRatio, REQUIRED_TEXT_PAIRS } from "./contrast";
import type { VisualGenome } from "./schema";
import {
  arbFailingPairColors,
  arbPassingPairColors,
  arbVisualGenomeAaMixed,
  arbVisualGenomeWithPairs,
} from "./testing/arbitraries";

/**
 * The oracle for the AA checker. It is written out here, independent of
 * `checkAa` and of the `REQUIRED_TEXT_PAIRS` constant, so a change to either one
 * is caught: the four pairs are hard-coded as `[foreground, background]` in the
 * order `genome-format.md` lists them, and every ratio comes straight from
 * `contrastRatio`.
 */
const ORACLE_PAIRS = [
  ["ink", "ground"],
  ["ink", "surface"],
  ["muted", "surface"],
  ["onAccent", "accent"],
] as const;

/** The WCAG 2.1 AA minimum for normal text. A pair at exactly 4.5 passes. */
const AA_MIN_RATIO = 4.5;

interface OraclePair {
  /** `"foreground/background"`, the form the test compares pairs in. */
  readonly key: string;
  readonly ratio: number;
}

/** The four required ratios of a genome, in oracle order. */
function oracleRatios(genome: VisualGenome): OraclePair[] {
  return ORACLE_PAIRS.map(([foreground, background]) => ({
    key: `${foreground}/${background}`,
    ratio: contrastRatio(genome.colors[foreground], genome.colors[background]),
  }));
}

/** The pairs of a genome whose ratio is below 4.5, in oracle order. */
function oracleFailing(genome: VisualGenome): OraclePair[] {
  return oracleRatios(genome).filter((entry) => entry.ratio < AA_MIN_RATIO);
}

describe("checkAa", () => {
  it("evaluates exactly the four required text pairs, in order", () => {
    // Hard-coded on purpose: if REQUIRED_TEXT_PAIRS changes, this fails.
    expect(REQUIRED_TEXT_PAIRS).toEqual(ORACLE_PAIRS);
  });

  // Feature: clayos-foundation, Property 9: AA checker passes exactly when every required pair clears 4.5
  // **Validates: Requirements 8.1, 8.2, 8.3**
  it("passes exactly when all four required ratios are at least 4.5, and names exactly the pairs below 4.5", () => {
    fc.assert(
      fc.property(arbVisualGenomeAaMixed, (genome) => {
        const expectedFailing = oracleFailing(genome);
        const expectedRatios = new Map(oracleRatios(genome).map((entry) => [entry.key, entry.ratio]));
        const result = checkAa(genome);

        // Passes if and only if no required pair is below 4.5.
        expect(result.pass).toBe(expectedFailing.length === 0);

        if (result.pass) {
          expect(result).toEqual({ pass: true });
          return;
        }

        // The named pairs are exactly the failing ones: same members, no duplicates, none extra.
        const reported = result.failing.map(({ pair }) => `${pair[0]}/${pair[1]}`);
        expect([...reported].sort()).toEqual(expectedFailing.map((entry) => entry.key).sort());

        // Each entry carries the real ratio of its pair, and that ratio is below 4.5.
        for (const { pair, ratio } of result.failing) {
          expect(ratio).toBe(expectedRatios.get(`${pair[0]}/${pair[1]}`));
          expect(ratio).toBeLessThan(AA_MIN_RATIO);
        }
      }),
      { numRuns: 300 },
    );
  });

  // Feature: clayos-foundation, Property 9: AA checker passes exactly when every required pair clears 4.5
  // **Validates: Requirements 8.1**
  it("passes every genome whose four required pairs clear 4.5 by construction", () => {
    fc.assert(
      fc.property(arbVisualGenomeWithPairs(arbPassingPairColors), (genome) => {
        // The oracle agrees with the construction, so this is not a tautology about the generator.
        expect(oracleFailing(genome)).toEqual([]);
        expect(checkAa(genome)).toEqual({ pass: true });
      }),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 9: AA checker passes exactly when every required pair clears 4.5
  // **Validates: Requirements 8.2, 8.3**
  it("fails every genome with a pair below 4.5 by construction, and names that pair", () => {
    fc.assert(
      fc.property(arbVisualGenomeWithPairs(arbFailingPairColors), (genome) => {
        const expectedFailing = oracleFailing(genome);
        expect(expectedFailing.length).toBeGreaterThanOrEqual(1);

        const result = checkAa(genome);
        expect(result.pass).toBe(false);
        if (result.pass) return;

        const reported = result.failing.map(({ pair }) => `${pair[0]}/${pair[1]}`);
        expect([...reported].sort()).toEqual(expectedFailing.map((entry) => entry.key).sort());
      }),
      { numRuns: 100 },
    );
  });

  describe("coverage of the mixed arbitrary", () => {
    // A fixed seed makes this sample the same on every run, so the counts below
    // cannot flake. The sample is large enough that every outcome is common.
    const SAMPLE_SIZE = 600;
    const sample = fc.sample(arbVisualGenomeAaMixed, { numRuns: SAMPLE_SIZE, seed: 20260101 });
    const failingCounts = sample.map((genome) => oracleFailing(genome).length);

    it("produces both passing and failing genomes", () => {
      expect(sample).toHaveLength(SAMPLE_SIZE);
      expect(failingCounts.filter((count) => count === 0).length).toBeGreaterThan(0);
      expect(failingCounts.filter((count) => count > 0).length).toBeGreaterThan(0);
    });

    it("produces genomes failing exactly one pair and genomes failing several pairs", () => {
      expect(failingCounts.filter((count) => count === 1).length).toBeGreaterThan(0);
      expect(failingCounts.filter((count) => count >= 2).length).toBeGreaterThan(0);
    });

    it("produces a failure for each of the four required pairs", () => {
      const failedKeys = new Set(sample.flatMap((genome) => oracleFailing(genome).map((entry) => entry.key)));
      for (const [foreground, background] of ORACLE_PAIRS) {
        expect(failedKeys.has(`${foreground}/${background}`)).toBe(true);
      }
    });
  });
});
