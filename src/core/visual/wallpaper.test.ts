import { describe, expect, it } from "vitest";
import { contrastRatio } from "./contrast";
import { cssVariablesToRootRule, toCssVariables } from "./css-variables";
import { DEFAULT_VISUAL_GENOME } from "./default";
import { applyGeneChanges } from "./gene-changes";
import type { VisualGenome } from "./schema";
import {
  DEFAULT_WALLPAPER,
  toWallpaperVariables,
  wallpaperLegibility,
  wallpaperOf,
  WALLPAPER_AA,
} from "./wallpaper";

/** The default look without its shipped wallpaper: a genome that has none. */
const NO_WALLPAPER = (() => {
  const g = structuredClone(DEFAULT_VISUAL_GENOME) as VisualGenome;
  delete g.wallpaper;
  return g;
})();
type WallpaperInput = NonNullable<VisualGenome["wallpaper"]>;

function withWallpaper(wallpaper: WallpaperInput, colors: Partial<VisualGenome["colors"]> = {}): VisualGenome {
  const genome = structuredClone(DEFAULT_VISUAL_GENOME) as VisualGenome;
  genome.colors = { ...genome.colors, ...colors };
  genome.wallpaper = wallpaper;
  return genome;
}

const solid = (from: string): WallpaperInput => ({ kind: "pattern", from, to: from, angle: 180, pattern: "none" });

describe("wallpaperLegibility (Requirements 5.3, 5.4)", () => {
  it("gives `plate` for a wallpaper near ink", () => {
    const result = wallpaperLegibility(withWallpaper(solid("#2A2825")));
    expect(result.kind).toBe("plate");
    expect(result.ratio).toBeGreaterThanOrEqual(WALLPAPER_AA);
  });

  it("gives `fail` when ink equals the wallpaper and the plate cannot save it", () => {
    // surface is barely legible against ink, so a plate toward ink-colored wallpaper drops below AA
    const genome = withWallpaper(solid("ink"), { surface: "#858585" });
    expect(contrastRatio(genome.colors.ink, genome.colors.surface)).toBeGreaterThanOrEqual(WALLPAPER_AA);
    const result = wallpaperLegibility(genome);
    expect(result.kind).toBe("fail");
    expect(result.ratio).toBeLessThan(WALLPAPER_AA);
  });

  it("gives `bare` for the default look, exactly the ink/ground check", () => {
    const result = wallpaperLegibility(NO_WALLPAPER);
    expect(result.kind).toBe("bare");
    expect(result.ratio).toBe(contrastRatio(NO_WALLPAPER.colors.ink, NO_WALLPAPER.colors.ground));
  });

  it("gives exactly the ground check when the wallpaper is missing or kind is none", () => {
    const none = withWallpaper({ ...DEFAULT_WALLPAPER });
    expect(wallpaperLegibility(none)).toEqual(wallpaperLegibility(NO_WALLPAPER));
    const genome = structuredClone(DEFAULT_VISUAL_GENOME) as VisualGenome;
    genome.colors.ink = genome.colors.ground;
    const result = wallpaperLegibility(genome);
    expect(result.kind).toBe("fail");
    expect(result.ratio).toBeLessThan(WALLPAPER_AA);
  });
});

describe("wallpaper CSS (Requirement 5.1)", () => {
  it.each(["gradient", "pattern"] as const)("has no url( or data: for kind %s and passes cssVariablesToRootRule", (kind) => {
    for (const pattern of ["none", "dots", "grain", "lines", "topography"]) {
      const genome = withWallpaper({ kind, from: "accent", to: "#336699", angle: 45, pattern });
      const variables = { ...toCssVariables(genome), ...toWallpaperVariables(genome) };
      const css = cssVariablesToRootRule(variables);
      expect(css).not.toContain("url(");
      expect(css).not.toContain("data:");
      expect(css).toContain("--clay-wallpaper:");
      expect(css).toContain("--clay-wallpaper-plate:");
    }
  });

  it("writes the plain ground for a missing wallpaper", () => {
    expect(toWallpaperVariables(NO_WALLPAPER)).toEqual({
      "--clay-wallpaper": "var(--clay-color-ground)",
      "--clay-wallpaper-plate": "transparent",
    });
  });
});

describe("wallpaperOf (Requirement 5.1)", () => {
  it("returns the defaults for a genome without a wallpaper", () => {
    expect(wallpaperOf(NO_WALLPAPER)).toEqual(DEFAULT_WALLPAPER);
  });

  it("keeps in-bounds values", () => {
    const wp: WallpaperInput = { kind: "gradient", from: "accent", to: "#336699", angle: 45, pattern: "dots" };
    expect(wallpaperOf(withWallpaper(wp))).toEqual(wp);
  });

  it("replaces every out-of-bounds value with its default", () => {
    const wp: WallpaperInput = { kind: "sparkle", from: "nope", to: "#12", angle: 361, pattern: "stripes" };
    expect(wallpaperOf(withWallpaper(wp))).toEqual(DEFAULT_WALLPAPER);
    expect(wallpaperOf(withWallpaper({ ...DEFAULT_WALLPAPER, angle: 1.5 })).angle).toBe(DEFAULT_WALLPAPER.angle);
  });
});

describe("cached library-at-night look on the shipped Arcilla viva (Requirement 5.4)", () => {
  it("keeps ink legible over the wallpaper without a plate", async () => {
    const { readFileSync } = await import("node:fs");
    const cached = JSON.parse(
      readFileSync(new URL("../../demo/cache/visual/library-at-night.json", import.meta.url), "utf8"),
    ) as { changes: { path: Parameters<typeof applyGeneChanges>[1][number]["path"]; value: string | number }[] };
    const applied = applyGeneChanges(DEFAULT_VISUAL_GENOME as VisualGenome, cached.changes) as VisualGenome;
    expect(wallpaperLegibility(applied).kind).toBe("bare");
  });
});
