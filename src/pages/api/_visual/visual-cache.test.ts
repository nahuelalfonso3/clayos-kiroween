import { describe, expect, it } from "vitest";
import { DEFAULT_VISUAL_GENOME } from "../../../core/visual/default";
import type { VisualGenome } from "../../../core/visual/schema";
import { FIXTURE_VISUAL_CACHE } from "./testing/fixture-visual-cache";
import { VISUAL_DEMO_REQUEST, lookupVisualCache } from "./visual-cache";

// Requirements 8.6, 9.7, 9.9.

const taken: ReadonlySet<string> = new Set(["visual-arcilla-viva", "visual-dusk", "visual-library"]);

describe("lookupVisualCache", () => {
  it.each([
    VISUAL_DEMO_REQUEST,
    VISUAL_DEMO_REQUEST.toUpperCase(),
    `  Make   it feel like   a library at night  `,
  ])("hits for the variant %j", (text) => {
    expect(lookupVisualCache(FIXTURE_VISUAL_CACHE, text, DEFAULT_VISUAL_GENOME, taken)).not.toBeNull();
  });

  it("misses on another text", () => {
    expect(lookupVisualCache(FIXTURE_VISUAL_CACHE, "make it neon", DEFAULT_VISUAL_GENOME, taken)).toBeNull();
  });

  it("accepts the fixture on Arcilla viva, stamped", () => {
    const hit = lookupVisualCache(FIXTURE_VISUAL_CACHE, VISUAL_DEMO_REQUEST, DEFAULT_VISUAL_GENOME, taken);
    expect(hit?.result.kind).toBe("accepted");
    if (hit?.result.kind === "accepted") {
      expect(hit.result.genome.parents).toEqual([DEFAULT_VISUAL_GENOME.id]);
      expect(hit.result.genome.gen).toBe(DEFAULT_VISUAL_GENOME.gen + 1);
      expect(hit.result.genome.name).toBe("Library at night");
    }
  });

  it("rejects with locked when colors.ground is locked", () => {
    const genome = structuredClone(DEFAULT_VISUAL_GENOME) as VisualGenome;
    genome.locked = [...genome.locked, "colors.ground"];
    const hit = lookupVisualCache(FIXTURE_VISUAL_CACHE, VISUAL_DEMO_REQUEST, genome, taken);
    expect(hit?.result.kind).toBe("rejected");
    if (hit?.result.kind === "rejected") expect(hit.result.reason.kind).toBe("locked");
  });
});
