import { describe, expect, it } from "vitest";
import { GENE_PATHS, isLockedGene, lockGene, unlockGene } from "./genes";

describe("isLockedGene (Requirement 5.4)", () => {
  it("matches an equal path", () => {
    expect(isLockedGene("shape.radius", ["shape.radius"])).toBe(true);
  });

  it("matches a dotted prefix", () => {
    expect(isLockedGene("colors.ink", ["colors"])).toBe(true);
    expect(isLockedGene("type.scale", ["type"])).toBe(true);
  });

  it("does not match a sibling or a partial segment", () => {
    expect(isLockedGene("type.scale", ["type.s"])).toBe(false);
    expect(isLockedGene("colors.ink", ["colors.ground"])).toBe(false);
    expect(isLockedGene("shape.radius", ["shape.density"])).toBe(false);
  });
});

describe("lockGene", () => {
  it("appends a new gene and keeps the order of the others", () => {
    expect(lockGene(["type", "shape.radius"], "colors.ink")).toEqual(["type", "shape.radius", "colors.ink"]);
  });

  it("adds nothing for an already locked gene", () => {
    expect(lockGene(["type", "shape.radius"], "type.scale")).toEqual(["type", "shape.radius"]);
    expect(lockGene(["shape.radius"], "shape.radius")).toEqual(["shape.radius"]);
  });
});

describe("unlockGene", () => {
  it("replaces a wider entry in place by the other genes it covered", () => {
    expect(unlockGene(["type", "shape.radius"], "type.scale")).toEqual([
      "type.display",
      "type.ui",
      "type.mono",
      "shape.radius",
    ]);
  });

  it("removes an exact entry and keeps entries that name no gene", () => {
    expect(unlockGene(["shape.radius", "nonsense"], "shape.radius")).toEqual(["nonsense"]);
  });
});

describe("GENE_PATHS (Requirement 5.2)", () => {
  it("holds 20 distinct paths and no cursor gene", () => {
    expect(GENE_PATHS).toHaveLength(20);
    expect(new Set(GENE_PATHS).size).toBe(20);
    expect(GENE_PATHS.some((path) => path.includes("cursor"))).toBe(false);
  });
});
