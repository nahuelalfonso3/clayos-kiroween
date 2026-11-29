import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arbAppGenome } from "./testing/arbitraries";
import { parseAppGenome } from "./validate";

describe("app genome serialization", () => {
  // Feature: clayos-foundation, Property 1: App genome serialization round-trip
  // **Validates: Requirements 4.1, 3.1, 3.2**
  it("parsing the JSON form of a valid genome yields an equal genome", () => {
    fc.assert(
      fc.property(arbAppGenome, (genome) => {
        const result = parseAppGenome(JSON.parse(JSON.stringify(genome)));

        expect(result.ok).toBe(true);
        if (result.ok) {
          expect(result.value).toStrictEqual(genome);
        }
      }),
      { numRuns: 100 },
    );
  });
});
