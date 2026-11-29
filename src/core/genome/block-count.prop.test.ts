import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arbAppGenome, arbBlock } from "./testing/arbitraries";
import { parseAppGenome } from "./validate";

/** The number of blocks the format allows (Requirement 3.4). */
const MIN_BLOCKS = 1;
const MAX_BLOCKS = 12;

/** The largest count the test tries: well past the upper bound. */
const LARGEST_COUNT = 20;

/**
 * A block count from 0 to 20. Plain `fc.integer` rarely lands on the four counts
 * where the rule changes (0, 1, 12, 13), so they are mixed in on purpose.
 */
const arbBlockCount: fc.Arbitrary<number> = fc.oneof(
  fc.constantFrom(0, MIN_BLOCKS, MAX_BLOCKS, MAX_BLOCKS + 1),
  fc.integer({ min: 0, max: LARGEST_COUNT }),
);

/**
 * A genome that is well-formed in every way except possibly its block count:
 * a valid genome with `blocks` replaced by exactly `count` valid blocks.
 */
function genomeWithBlockCount(count: number): fc.Arbitrary<unknown> {
  return fc
    .tuple(arbAppGenome, fc.array(arbBlock, { minLength: count, maxLength: count }))
    .map(([genome, blocks]) => ({ ...genome, blocks }));
}

/** Checks the property for one genome that has `count` blocks. */
function expectBoundsRule(count: number, genome: unknown): void {
  const result = parseAppGenome(genome);
  const inRange = count >= MIN_BLOCKS && count <= MAX_BLOCKS;

  expect(result.ok).toBe(inRange);

  if (!result.ok) {
    // Only the block count is wrong, so the one reported field is `blocks`.
    expect(result.errors.map((error) => error.path)).toEqual(["blocks"]);
  }
}

describe("app genome block-count bounds", () => {
  // Feature: clayos-foundation, Property 3: Block-count bounds
  // **Validates: Requirements 3.4**
  it("validates exactly when the block count is between 1 and 12", () => {
    fc.assert(
      fc.property(
        arbBlockCount.chain((count) =>
          genomeWithBlockCount(count).map((genome) => ({ count, genome })),
        ),
        ({ count, genome }) => {
          expectBoundsRule(count, genome);
        },
      ),
      { numRuns: 300 },
    );
  });

  // Feature: clayos-foundation, Property 3: Block-count bounds
  // **Validates: Requirements 3.4**
  it.each(Array.from({ length: LARGEST_COUNT + 1 }, (_, count) => count))(
    "holds for a genome with exactly %i blocks",
    (count) => {
      // The random run above may not draw every count, so each of 0 to 20 gets
      // its own run here. That guarantees 0 (too few) and 13 to 20 (too many)
      // are exercised, along with the boundaries 1 and 12.
      fc.assert(
        fc.property(genomeWithBlockCount(count), (genome) => {
          expectBoundsRule(count, genome);
        }),
        { numRuns: 25 },
      );
    },
  );
});
