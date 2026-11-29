import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { AppGenome, Block } from "./schema";
import { arbAppGenome, arbBlock, arbCustomBlock, arbKitBlock } from "./testing/arbitraries";
import { parseAppGenome } from "./validate";

/** Where Requirements 3.10 and 3.11 say the error is reported for a genome's only block. */
const PIECE_PATH = "blocks.0.piece";

/**
 * A copy of the block with no `piece` key. The key is omitted, never set to
 * `undefined`: the format has no way to say "present but empty".
 */
function withoutPiece(block: Block): Record<string, unknown> {
  return Object.fromEntries(Object.entries(block).filter(([key]) => key !== "piece"));
}

/** A valid genome with `blocks` replaced by the one given block, which may itself be invalid. */
function genomeWithOnlyBlock(genome: AppGenome, block: unknown): unknown {
  return { ...genome, blocks: [block] };
}

/** The error paths of a failed parse, or a failure if the parse unexpectedly succeeded. */
function failedPaths(genome: unknown): string[] {
  const result = parseAppGenome(genome);
  expect(result.ok).toBe(false);
  return result.ok ? [] : result.errors.map((error) => error.path);
}

describe("the piece reference and the custom block type", () => {
  // Feature: clayos-foundation, Property 5: A piece reference is coupled to the custom type
  // **Validates: Requirements 3.10, 3.11**
  it("rejects a custom block once its piece is removed, at blocks.0.piece", () => {
    fc.assert(
      fc.property(arbAppGenome, arbCustomBlock, (genome, block) => {
        // Control: the generated custom block, with its piece, is valid, so the
        // failure below can only come from removing `piece`.
        expect(parseAppGenome(genomeWithOnlyBlock(genome, block)).ok).toBe(true);

        // Nothing else is wrong, so the one reported field is the missing piece.
        expect(failedPaths(genomeWithOnlyBlock(genome, withoutPiece(block)))).toEqual([PIECE_PATH]);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: clayos-foundation, Property 5: A piece reference is coupled to the custom type
  // **Validates: Requirements 3.10, 3.11**
  it("rejects a kit block once a piece is added, at blocks.0.piece", () => {
    fc.assert(
      fc.property(arbAppGenome, arbKitBlock, fc.string(), (genome, block, piece) => {
        // Control: the generated kit block, without a piece, is valid, so the
        // failure below can only come from adding `piece`.
        expect(parseAppGenome(genomeWithOnlyBlock(genome, block)).ok).toBe(true);

        // Nothing else is wrong, so the one reported field is the extra piece.
        expect(failedPaths(genomeWithOnlyBlock(genome, { ...block, piece }))).toEqual([PIECE_PATH]);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: clayos-foundation, Property 5: A piece reference is coupled to the custom type
  // **Validates: Requirements 3.10, 3.11**
  it("accepts a piece exactly when the block type is custom", () => {
    fc.assert(
      fc.property(
        arbAppGenome,
        arbBlock,
        fc.boolean(),
        fc.string(),
        (genome, block, hasPiece, piece) => {
          // Start from the block with no piece, then toggle the piece on or off,
          // whatever the block had to begin with. That reaches all four
          // combinations of (custom or kit) x (piece or no piece).
          const candidate = hasPiece ? { ...withoutPiece(block), piece } : withoutPiece(block);

          const result = parseAppGenome(genomeWithOnlyBlock(genome, candidate));

          // The coupling is "piece is present if and only if type is custom", so the
          // block is valid when the two agree: a custom block with a piece, or a kit
          // block without one. A custom block without a piece and a kit block with
          // one are the two invalid cases.
          const isCustom = block.type === "custom";
          expect(result.ok).toBe(isCustom === hasPiece);
          if (!result.ok) {
            expect(result.errors.map((error) => error.path)).toEqual([PIECE_PATH]);
          }
        },
      ),
      { numRuns: 400 },
    );
  });
});
