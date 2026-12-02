import fc from "fast-check";
import { describe, it } from "vitest";
import { buildFixtureWeek } from "./testing/fixture-week";

// Feature: clayos-judges, Property 1: The simulation is deterministic for a seed
describe("runSimulation determinism", () => {
  it(
    "produces byte-identical weeks for the same seed",
    async () => {
      await fc.assert(
        fc.asyncProperty(fc.integer({ min: 0, max: 4_294_967_295 }), async (seed) => {
          const first = await buildFixtureWeek(seed);
          const second = await buildFixtureWeek(seed);
          return JSON.stringify(first) === JSON.stringify(second);
        }),
        { numRuns: 100 },
      );
    },
    300_000,
  );
});
