import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "./contrast";
import { arbColorPair } from "./testing/arbitraries";

describe("contrastRatio symmetry", () => {
  // Feature: clayos-foundation, Property 7: Contrast is symmetric
  // **Validates: Requirements 7.2**
  it("returns the same ratio whichever order the two colors arrive in", () => {
    fc.assert(
      fc.property(arbColorPair, ([a, b]) => {
        // Strict equality on purpose: the lighter and darker luminance come from
        // Math.max and Math.min, so both orders divide the same two numbers and
        // the result must match bit for bit.
        expect(contrastRatio(a, b)).toBe(contrastRatio(b, a));
      }),
      { numRuns: 100 },
    );
  });
});
