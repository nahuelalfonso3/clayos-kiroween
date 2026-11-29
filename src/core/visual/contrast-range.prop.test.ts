import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { contrastRatio, InvalidColorError } from "./contrast";
import { arbColor, arbColorPair, arbMalformedColor } from "./testing/arbitraries";

/**
 * A malformed color in the first position, the second, or both, always next to a
 * valid color when only one side is bad. The `where` label makes a counterexample
 * easy to read.
 */
const arbMalformedPair: fc.Arbitrary<{ where: "first" | "second" | "both"; a: string; b: string }> = fc.oneof(
  fc.tuple(arbMalformedColor, arbColor).map(([a, b]) => ({ where: "first" as const, a, b })),
  fc.tuple(arbColor, arbMalformedColor).map(([a, b]) => ({ where: "second" as const, a, b })),
  fc.tuple(arbMalformedColor, arbMalformedColor).map(([a, b]) => ({ where: "both" as const, a, b })),
);

describe("contrastRatio range", () => {
  // Feature: clayos-foundation, Property 8: Contrast is bounded to [1, 21]
  // **Validates: Requirements 7.3**
  it("returns a finite ratio from 1 to 21 for any two valid colors", () => {
    fc.assert(
      fc.property(arbColorPair, ([a, b]) => {
        const ratio = contrastRatio(a, b);
        expect(Number.isFinite(ratio)).toBe(true);
        expect(ratio).toBeGreaterThanOrEqual(1);
        expect(ratio).toBeLessThanOrEqual(21);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: clayos-foundation, Property 8: Contrast is bounded to [1, 21]
  // **Validates: Requirements 7.3**
  it("throws InvalidColorError instead of returning a number when either color is malformed", () => {
    fc.assert(
      fc.property(arbMalformedPair, ({ a, b }) => {
        expect(() => contrastRatio(a, b)).toThrow(InvalidColorError);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: clayos-foundation, Property 8: Contrast is bounded to [1, 21]
  // **Validates: Requirements 7.3**
  it("returns exactly 1 for a color against itself, whatever the color", () => {
    fc.assert(
      fc.property(arbColor, (color) => {
        expect(contrastRatio(color, color)).toBe(1);
      }),
      { numRuns: 100 },
    );
  });

  describe("extremes", () => {
    it("black against white is exactly 21, in either order", () => {
      expect(contrastRatio("#000000", "#FFFFFF")).toBe(21);
      expect(contrastRatio("#FFFFFF", "#000000")).toBe(21);
    });

    it("treats hex digits case-insensitively at the extremes", () => {
      expect(contrastRatio("#000000", "#ffffff")).toBe(21);
      expect(contrastRatio("#FfFfFf", "#000000")).toBe(21);
    });

    it("the same color is exactly 1", () => {
      expect(contrastRatio("#000000", "#000000")).toBe(1);
      expect(contrastRatio("#FFFFFF", "#FFFFFF")).toBe(1);
      expect(contrastRatio("#A85A33", "#a85a33")).toBe(1);
    });
  });
});
