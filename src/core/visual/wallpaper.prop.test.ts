import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { acceptVisual } from "./acceptance";
import { arbWallpaperCandidate } from "./testing/arbitraries";
import type { VisualGenome } from "./schema";
import { PLATE_ALPHA, wallpaperLegibility } from "./wallpaper";

type Rgb = [number, number, number];

const GRADIENT_STEPS = 1024; // 1025 samples
const ALPHA_STEPS = 32; // 33 samples
const LAYERS: Record<string, number> = { none: 0, dots: 1, lines: 1, grain: 2, topography: 2 };

const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/** Blends `over` onto `under` at `alpha`, rounding each channel to 8 bits. */
const blend = (under: Rgb, over: Rgb, alpha: number): Rgb =>
  under.map((c, i) => Math.round(c + (over[i] - c) * alpha)) as Rgb;

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function ratio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function color(genome: VisualGenome, value: string): Rgb {
  if (value.startsWith("#")) return toRgb(value);
  return toRgb(genome.colors[value as keyof VisualGenome["colors"]]);
}

/** Every backdrop color the wallpaper can produce, computed without the code under test. */
function backdrop(genome: VisualGenome): Rgb[] {
  const wp = genome.wallpaper;
  if (wp === undefined || wp.kind === "none") return [toRgb(genome.colors.ground)];
  const ink = toRgb(genome.colors.ink);
  const from = color(genome, wp.from);
  const to = wp.kind === "gradient" ? color(genome, wp.to) : from;
  const alphaMax = 1 - (1 - 0.06) ** LAYERS[wp.pattern];
  const points: Rgb[] = [];
  for (let i = 0; i <= GRADIENT_STEPS; i += 1) {
    const base = blend(from, to, i / GRADIENT_STEPS);
    for (let j = 0; j <= ALPHA_STEPS; j += 1) points.push(blend(base, ink, (alphaMax * j) / ALPHA_STEPS));
  }
  return points;
}

describe("wallpaper legibility", () => {
  // Feature: clayos-os-layer, Property 3: Accepted looks keep ink legible over the wallpaper
  it("keeps ink at 4.5:1 over every backdrop color of an accepted look", () => {
    let accepted = 0;
    let plated = 0;
    fc.assert(
      fc.property(arbWallpaperCandidate, ({ current, candidate }) => {
        const result = acceptVisual(current, candidate);
        if (result.kind !== "accepted") return;
        accepted += 1;
        const genome = result.genome;
        const onPlate = wallpaperLegibility(genome).kind === "plate";
        if (onPlate) plated += 1;
        const surface = toRgb(genome.colors.surface);
        const ink = toRgb(genome.colors.ink);
        let worst = Number.POSITIVE_INFINITY;
        for (const point of backdrop(genome)) {
          const shown = onPlate ? blend(point, surface, PLATE_ALPHA) : point;
          worst = Math.min(worst, ratio(ink, shown));
        }
        expect(worst).toBeGreaterThanOrEqual(4.5);
      }),
      { numRuns: 200 },
    );
    expect(accepted).toBeGreaterThan(0);
    expect(plated).toBeGreaterThan(0);
  }, 120_000);
});
