import { describe, expect, it } from "vitest";
import { applyGeneChanges, VisualModelOutputSchema } from "./gene-changes";
import { DEFAULT_VISUAL_GENOME } from "./default";
import type { GenePath } from "./genes";

const change = (path: GenePath, value: string | number = 1) => ({ path, value });

describe("applyGeneChanges (Requirement 5.9)", () => {
  it("writes each change at its path and leaves the input unchanged", () => {
    const before = structuredClone(DEFAULT_VISUAL_GENOME);
    const result = applyGeneChanges(DEFAULT_VISUAL_GENOME, [
      change("colors.accent", "#112233"),
      change("shape.radius", 4),
      change("motion.style", "crisp"),
    ]) as typeof before;

    expect(result.colors.accent).toBe("#112233");
    expect(result.shape.radius).toBe(4);
    expect(result.motion.style).toBe("crisp");
    expect(result.colors.ink).toBe(before.colors.ink);
    expect(DEFAULT_VISUAL_GENOME).toEqual(before);
    expect(result).not.toBe(DEFAULT_VISUAL_GENOME);
  });

  it("creates the wallpaper from the defaults on the first wallpaper change", () => {
    const bare = structuredClone(DEFAULT_VISUAL_GENOME) as { wallpaper?: unknown };
    delete bare.wallpaper;
    const result = applyGeneChanges(bare as typeof DEFAULT_VISUAL_GENOME, [
      change("wallpaper.kind", "gradient"),
      change("wallpaper.to", "accentSoft"),
    ]) as { wallpaper?: unknown };
    expect(result.wallpaper).toEqual({ kind: "gradient", from: "ground", to: "accentSoft", angle: 180, pattern: "none" });
  });

  it("returns a number where a color belongs without throwing", () => {
    const result = applyGeneChanges(DEFAULT_VISUAL_GENOME, [change("colors.ink", 7)]) as {
      colors: { ink: unknown };
    };
    expect(result.colors.ink).toBe(7);
  });
});

describe("VisualModelOutputSchema (Requirements 8.4, 15.5)", () => {
  const valid = { changes: [change("shape.radius", 8)], name: "Soft corners", reason: "Rounder corners feel calmer." };

  it("accepts a valid output", () => {
    expect(VisualModelOutputSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects 0 changes and 21 changes", () => {
    expect(VisualModelOutputSchema.safeParse({ ...valid, changes: [] }).success).toBe(false);
    const twentyOne = Array.from({ length: 21 }, (_, i) => change("colors.ink", i));
    expect(VisualModelOutputSchema.safeParse({ ...valid, changes: twentyOne }).success).toBe(false);
  });

  it("rejects a duplicate path", () => {
    const changes = [change("shape.radius", 8), change("shape.radius", 9)];
    expect(VisualModelOutputSchema.safeParse({ ...valid, changes }).success).toBe(false);
  });

  it("rejects a 25-character name", () => {
    expect(VisualModelOutputSchema.safeParse({ ...valid, name: "a".repeat(25) }).success).toBe(false);
  });

  it("rejects a 201-character reason", () => {
    expect(VisualModelOutputSchema.safeParse({ ...valid, reason: `${"a".repeat(200)}.` }).success).toBe(false);
  });
});
