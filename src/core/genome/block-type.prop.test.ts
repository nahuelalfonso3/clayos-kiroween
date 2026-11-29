import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { AppGenome, Block } from "./schema";
import { parseAppGenome } from "./validate";
import { arbAppGenome, arbBlock, arbNonKitType } from "./testing/arbitraries";

/** Where Requirement 3.3 says the error must be reported for a genome's only block. */
const TYPE_PATH = "blocks.0.type";

/**
 * Strings that are easy to mishandle when they are used as a lookup key or a
 * property name, or that are close to an allowed type without being one. None
 * is an allowed block type. `arbNonKitType` can in principle draw some of these
 * but rarely does, so they are listed to make sure each one is checked.
 */
const ODD_TYPES = [
  "",
  " ",
  "__proto__",
  "constructor",
  "prototype",
  "toString",
  "valueOf",
  "hasOwnProperty",
  "List",
  "CUSTOM",
  " list",
  "list ",
  "list\u0000",
  "lists",
  "piece",
  "type",
] as const;

/**
 * A valid genome whose `blocks` is replaced by one block taken from `arbBlock`
 * and whose `type` is overwritten with `nonKitType`. The block keeps every other
 * field, so a `custom` block still carries its `piece` and a kit block still
 * carries `reads` / `writes` when it had them.
 */
function genomeWithOnlyBlock(genome: AppGenome, block: Block, nonKitType: string): unknown {
  return { ...genome, blocks: [{ ...block, type: nonKitType }] };
}

describe("block types outside the nine allowed values", () => {
  // Feature: clayos-foundation, Property 2: Non-kit block types are rejected
  // **Validates: Requirements 3.3**
  it("rejects a genome whose only block has a type from arbNonKitType, at blocks.0.type", () => {
    fc.assert(
      fc.property(arbAppGenome, arbBlock, arbNonKitType, (genome, block, nonKitType) => {
        // Control: the same genome with the untouched block is valid, so the
        // failure below can only come from the overwritten `type`.
        expect(parseAppGenome({ ...genome, blocks: [block] }).ok).toBe(true);

        const result = parseAppGenome(genomeWithOnlyBlock(genome, block, nonKitType));

        expect(result.ok).toBe(false);
        if (result.ok) return;
        const typeError = result.errors.find((error) => error.path === TYPE_PATH);
        expect(typeError).toBeDefined();
        expect(typeError?.message).not.toBe("");
      }),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 2: Non-kit block types are rejected
  // **Validates: Requirements 3.3**
  it("rejects look-alike and prototype-key strings as a block type, at blocks.0.type", () => {
    fc.assert(
      fc.property(
        arbAppGenome,
        arbBlock,
        fc.constantFrom(...ODD_TYPES),
        (genome, block, oddType) => {
          const result = parseAppGenome(genomeWithOnlyBlock(genome, block, oddType));

          expect(result.ok).toBe(false);
          if (result.ok) return;
          expect(result.errors.map((error) => error.path)).toContain(TYPE_PATH);
        },
      ),
      { numRuns: 100 },
    );
  });
});
