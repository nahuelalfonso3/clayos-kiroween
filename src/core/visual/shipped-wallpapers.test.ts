import { describe, expect, it } from "vitest";
import arcillaViva from "../../../genomes/visual/arcilla-viva.json";
import dusk from "../../../genomes/visual/dusk.json";
import library from "../../../genomes/visual/library.json";
import type { VisualGenome } from "./schema";
import { wallpaperLegibility } from "./wallpaper";

/** **Validates: Requirements 5.2** */
describe("shipped wallpapers", () => {
  it.each([
    [arcillaViva, "grain", 160, "accentSoft"],
    [dusk, "topography", 200, "accentSoft"],
    [library, "lines", 180, "lifeSoft"],
  ])("%# has a legible gradient wallpaper", (genome, pattern, angle, to) => {
    const g = genome as VisualGenome;
    expect(g.wallpaper).toEqual({ kind: "gradient", from: "ground", to, angle, pattern });
    expect(wallpaperLegibility(g).kind).toBe("bare");
  });
});
