import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_VISUAL_GENOME } from "./default";

// Unit tests for the default visual genome (Requirement 10.1). The source file
// is read from disk, so the test does not share the JSON import the module uses.

function readArcillaViva(): unknown {
  const path = fileURLToPath(new URL("../../../genomes/visual/arcilla-viva.json", import.meta.url));
  return JSON.parse(readFileSync(path, "utf8"));
}

describe("DEFAULT_VISUAL_GENOME (Requirement 10.1)", () => {
  it("deep-equals genomes/visual/arcilla-viva.json", () => {
    expect(DEFAULT_VISUAL_GENOME).toEqual(readArcillaViva());
  });

  it("is the Arcilla viva species", () => {
    expect(DEFAULT_VISUAL_GENOME.id).toBe("visual-arcilla-viva");
    expect(DEFAULT_VISUAL_GENOME.name).toBe("Arcilla viva");
  });

  it("is frozen all the way down, so a write throws", () => {
    expect(Object.isFrozen(DEFAULT_VISUAL_GENOME)).toBe(true);
    expect(Object.isFrozen(DEFAULT_VISUAL_GENOME.colors)).toBe(true);
    expect(Object.isFrozen(DEFAULT_VISUAL_GENOME.locked)).toBe(true);
    expect(() => Object.assign(DEFAULT_VISUAL_GENOME, { id: "visual-other" })).toThrow(TypeError);
    expect(() => Object.assign(DEFAULT_VISUAL_GENOME.colors, { ground: "#000000" })).toThrow(TypeError);
  });

  it("gives a mutable copy through structuredClone, and leaves the default unchanged", () => {
    const copy = structuredClone(DEFAULT_VISUAL_GENOME);

    expect(copy).toEqual(DEFAULT_VISUAL_GENOME);
    expect(Object.isFrozen(copy)).toBe(false);
    copy.colors.ground = "#000000";
    expect(copy.colors.ground).toBe("#000000");
    expect(DEFAULT_VISUAL_GENOME.colors.ground).toBe("#F4EFE6");
  });
});
