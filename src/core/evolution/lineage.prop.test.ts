import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEMO_STORE_SCHEMA } from "../../demo/store-schema";
import { scriptedClock } from "../time/clock";
import { createRandom } from "../time/random";
import { FITNESS_CONFIG } from "./fitness-config";
import { isAcyclic, lineageGraph } from "./lineage";
import { createEvolutionLoop } from "./loop";
import { arbEngineScript } from "./testing/arbitraries";
import { FakeMutationSource } from "./testing/fake-mutation-source";
import type { EngineContext } from "./types";

describe("Lineage_Graph", () => {
  /**
   * Property 5: The lineage is acyclic and every parent exists
   * **Validates: Requirements 15.6**
   */
  it("stays acyclic and every parent names a Specimen after every step", async () => {
    await fc.assert(
      fc.asyncProperty(arbEngineScript, async ({ inputs, instants }) => {
        const ctx: EngineContext = {
          clock: scriptedClock(instants),
          random: createRandom(3),
          config: FITNESS_CONFIG,
          runMode: "interactive",
          fitnessMode: "focused",
          schema: DEMO_STORE_SCHEMA,
          t: (key) => key,
        };
        const loop = createEvolutionLoop(ctx, new FakeMutationSource({ seed: 5 }));
        const steps = await loop.runScript(inputs);
        for (const step of steps) {
          const specimens = step.state.specimens;
          const ids = new Set(specimens.map((s) => s.id));
          const graph = lineageGraph(specimens);
          expect(isAcyclic(graph)).toBe(true);
          for (const node of graph.nodes) {
            for (const parent of node.parents) expect(ids.has(parent)).toBe(true);
          }
        }
      }),
      { numRuns: 100 },
    );
  });
});
