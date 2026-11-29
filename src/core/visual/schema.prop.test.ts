import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseVisualGenome } from "./schema";
import { arbVisualGenome } from "./testing/arbitraries";

describe("visual genome serialization", () => {
  // Feature: clayos-foundation, Property 6: Visual genome serialization round-trip
  // **Validates: Requirements 6.1**
  it("parsing the JSON form of a valid genome yields an equal genome", () => {
    fc.assert(
      fc.property(arbVisualGenome, (genome) => {
        const result = parseVisualGenome(JSON.parse(JSON.stringify(genome)));

        expect(result.ok).toBe(true);
        if (result.ok) {
          expect(result.value).toStrictEqual(genome);
        }
      }),
      { numRuns: 100 },
    );
  });
});
