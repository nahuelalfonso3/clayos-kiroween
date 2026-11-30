import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arbAppGenome } from "../../core/genome/testing/arbitraries";
import { fixedClock } from "../../core/time/clock";
import { createRandom } from "../../core/time/random";
import { GenomeRenderer } from "./GenomeRenderer";
import { createStubStore } from "./testing/stub-store";

describe("GenomeRenderer properties", () => {
  // Feature: clayos-desktop, Property 3: Every valid genome renders without throwing
  it("renders any valid genome to non-empty markup without throwing", () => {
    // **Validates: Requirements 20.14**
    fc.assert(
      fc.property(arbAppGenome, fc.integer(), (genome, seed) => {
        const markup = renderToStaticMarkup(
          createElement(GenomeRenderer, {
            input: genome,
            store: createStubStore(),
            profileId: "demo",
            clock: fixedClock(new Date("2026-11-24T09:12:00Z")),
            random: createRandom(seed),
            sink: () => undefined,
          }),
        );
        expect(markup.length).toBeGreaterThan(0);
      }),
      { numRuns: 100 },
    );
  });
});
