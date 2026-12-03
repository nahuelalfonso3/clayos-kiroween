import { describe, expect, it } from "vitest";
import { DEFAULT_VISUAL_GENOME } from "./default";
import { GENE_PATHS, GENE_TILES, geneValue, isLockedGene, lockGene, unlockGene } from "./genes";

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
  it("holds 25 distinct paths and no cursor gene", () => {
    expect(GENE_PATHS).toHaveLength(25);
    expect(new Set(GENE_PATHS).size).toBe(25);
    expect(GENE_PATHS.some((path) => path.includes("cursor"))).toBe(false);
  });

  it("ends with the five wallpaper paths", () => {
    expect(GENE_PATHS.slice(20)).toEqual([
      "wallpaper.kind",
      "wallpaper.from",
      "wallpaper.to",
      "wallpaper.angle",
      "wallpaper.pattern",
    ]);
  });
});

describe("wallpaper genes (Requirement 5.1)", () => {
  it("reads the defaults when the genome has no wallpaper", () => {
    const bare = structuredClone(DEFAULT_VISUAL_GENOME) as { wallpaper?: unknown };
    delete bare.wallpaper;
    expect(GENE_PATHS.slice(20).map((path) => geneValue(bare as typeof DEFAULT_VISUAL_GENOME, path))).toEqual([
      "none",
      "ground",
      "ground",
      180,
      "none",
    ]);
  });

  it("holds the five genes in one `wallpaper` tile, the last of 16", () => {
    expect(GENE_TILES).toHaveLength(16);
    expect(GENE_TILES[15]).toEqual({ id: "wallpaper", genes: GENE_PATHS.slice(20) });
  });

  it("locks by `wallpaper` and by `wallpaper.<gene>`", () => {
    expect(isLockedGene("wallpaper.angle", ["wallpaper"])).toBe(true);
    expect(isLockedGene("wallpaper.angle", ["wallpaper.angle"])).toBe(true);
    expect(isLockedGene("wallpaper.kind", ["wallpaper.angle"])).toBe(false);
    expect(unlockGene(["wallpaper"], "wallpaper.angle")).toEqual([
      "wallpaper.kind",
      "wallpaper.from",
      "wallpaper.to",
      "wallpaper.pattern",
    ]);
  });
});
