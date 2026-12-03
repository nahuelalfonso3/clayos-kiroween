import { contrastRatio, relativeLuminance } from "./contrast";
import type { CssVariables } from "./css-variables";
import { VISUAL_GENE_BOUNDS } from "./gene-bounds";
import type { VisualGenome } from "./schema";

/** The wallpaper genes' types. The allowed values live in `VISUAL_GENE_BOUNDS.wallpaper`. */
export type Wallpaper = {
  kind: string;
  from: string;
  to: string;
  angle: number;
  pattern: string;
};

/** What a genome without a `wallpaper` reads as: plain `colors.ground`, exactly the old look. */
export const DEFAULT_WALLPAPER: Wallpaper = Object.freeze({
  kind: "none",
  from: "ground",
  to: "ground",
  angle: 180,
  pattern: "none",
});

/** Opacity of one pattern layer: `ink` at 6%. */
export const PATTERN_ALPHA = 0.06;

/** How many pattern layers stack where they overlap. */
export const PATTERN_LAYERS: Record<string, number> = Object.freeze({
  none: 0,
  dots: 1,
  lines: 1,
  grain: 2,
  topography: 2,
});

/** Opacity of the `surface` plate behind labels when `ink` fails over the bare wallpaper. */
export const PLATE_ALPHA = 0.88;

/** The WCAG AA minimum for normal text. */
export const WALLPAPER_AA = 4.5;

const SEGMENT_STEPS = 256; // 257 samples
const ALPHA_STEPS = 16; // 17 samples
/** Largest slope of the WCAG linearization over [0, 1]. */
const MAX_SLOPE = 2.275;

const TOKENS: readonly string[] = [
  "ground",
  "surface",
  "ink",
  "muted",
  "accent",
  "onAccent",
  "border",
  "life",
  "lifeSoft",
  "fossil",
  "field",
  "accentSoft",
];
const HEX = /^#[0-9A-Fa-f]{6}$/;

function isColorValue(value: unknown): value is string {
  return typeof value === "string" && (TOKENS.includes(value) || HEX.test(value));
}

/** The wallpaper with defaults filled in and every out-of-bounds value replaced by its default. */
export function wallpaperOf(genome: VisualGenome): Wallpaper {
  const raw: Partial<Record<keyof Wallpaper, unknown>> = genome.wallpaper ?? {};
  const bounds = VISUAL_GENE_BOUNDS.wallpaper;
  const d = DEFAULT_WALLPAPER;
  const angle = raw.angle;
  return {
    kind: (bounds.kind as readonly unknown[]).includes(raw.kind) ? (raw.kind as string) : d.kind,
    from: isColorValue(raw.from) ? raw.from : d.from,
    to: isColorValue(raw.to) ? raw.to : d.to,
    angle:
      typeof angle === "number" && Number.isInteger(angle) && angle >= bounds.angle.min && angle <= bounds.angle.max
        ? angle
        : d.angle,
    pattern: (bounds.pattern as readonly unknown[]).includes(raw.pattern) ? (raw.pattern as string) : d.pattern,
  };
}

/** A token name or #RRGGBB → #RRGGBB, through the genome's colors. */
export function resolveWallpaperColor(genome: VisualGenome, value: string): string {
  if (HEX.test(value)) return value;
  if (TOKENS.includes(value)) return genome.colors[value as keyof VisualGenome["colors"]];
  return genome.colors.ground;
}

type Rgb = [number, number, number];

function toRgb(hex: string): Rgb {
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;
}

function toHex(rgb: Rgb): string {
  return `#${rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function maxDiff(a: Rgb, b: Rgb): number {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

export type WallpaperLegibility =
  | { kind: "bare"; ratio: number }
  | { kind: "plate"; ratio: number }
  | { kind: "fail"; ratio: number };

function stackedAlpha(pattern: string): number {
  return 1 - (1 - PATTERN_ALPHA) ** (PATTERN_LAYERS[pattern] ?? 0);
}

/**
 * The ratio of `ink` against the whole luminance range of the sampled backdrop, widened by ε.
 * 1 when `ink` falls inside the range.
 */
function rangeRatio(inkLum: number, points: Rgb[], epsilon: number): number {
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (const p of points) {
    const lum = relativeLuminance(toHex(p));
    if (lum < lo) lo = lum;
    if (lum > hi) hi = lum;
  }
  lo = Math.max(0, lo - epsilon);
  hi = Math.min(1, hi + epsilon);
  if (inkLum >= hi) return Math.min(21, (inkLum + 0.05) / (hi + 0.05));
  if (inkLum <= lo) return Math.min(21, (lo + 0.05) / (inkLum + 0.05));
  return 1;
}

/**
 * The legibility of `ink` over the wallpaper. `bare`: passes without a plate. `plate`: passes only
 * on the plate. `fail`: fails even on the plate; `ratio` is the worst ratio found on the plate.
 */
export function wallpaperLegibility(genome: VisualGenome): WallpaperLegibility {
  const wp = wallpaperOf(genome);
  const ink = genome.colors.ink;
  const surface = toRgb(genome.colors.surface);

  if (wp.kind === "none") {
    const ground = genome.colors.ground;
    const bare = contrastRatio(ink, ground);
    if (bare >= WALLPAPER_AA) return { kind: "bare", ratio: bare };
    const plated = contrastRatio(ink, toHex(mix(toRgb(ground), surface, PLATE_ALPHA)));
    return { kind: plated >= WALLPAPER_AA ? "plate" : "fail", ratio: plated };
  }

  const inkRgb = toRgb(ink);
  const inkLum = relativeLuminance(ink);
  const a = toRgb(resolveWallpaperColor(genome, wp.from));
  const b = wp.kind === "gradient" ? toRgb(resolveWallpaperColor(genome, wp.to)) : a;
  const alphaMax = wp.pattern === "none" ? 0 : stackedAlpha(wp.pattern);

  const points: Rgb[] = [];
  let largestStep = maxDiff(a, b) / SEGMENT_STEPS;
  for (let i = 0; i <= SEGMENT_STEPS; i += 1) {
    const base = mix(a, b, i / SEGMENT_STEPS);
    if (alphaMax === 0) {
      points.push(base);
      continue;
    }
    largestStep = Math.max(largestStep, (maxDiff(base, inkRgb) * alphaMax) / ALPHA_STEPS);
    for (let j = 0; j <= ALPHA_STEPS; j += 1) points.push(mix(base, inkRgb, (alphaMax * j) / ALPHA_STEPS));
  }
  const epsilon = (MAX_SLOPE * (largestStep / 2 + 0.5)) / 255;

  const bare = rangeRatio(inkLum, points, epsilon);
  if (bare >= WALLPAPER_AA) return { kind: "bare", ratio: bare };
  const plated = rangeRatio(
    inkLum,
    points.map((p) => mix(p, surface, PLATE_ALPHA)),
    epsilon,
  );
  return { kind: plated >= WALLPAPER_AA ? "plate" : "fail", ratio: plated };
}

function cssColor(value: string): string {
  return HEX.test(value) ? value.toUpperCase() : `var(--clay-color-${value.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)})`;
}

const P = "color-mix(in srgb, var(--clay-color-ink) 6%, transparent)";

function patternLayers(pattern: string, angle: number): string[] {
  switch (pattern) {
    case "dots":
      return [`radial-gradient(circle, ${P} 1px, transparent 1.5px) 0 0 / 24px 24px`];
    case "lines":
      return [`repeating-linear-gradient(${angle + 90}deg, ${P} 0 1px, transparent 1px 14px)`];
    case "grain":
      return [
        `radial-gradient(circle, ${P} 0.5px, transparent 1px) 0 0 / 3px 3px`,
        `radial-gradient(circle, ${P} 0.5px, transparent 1px) 1px 2px / 5px 7px`,
      ];
    case "topography":
      return [
        `repeating-radial-gradient(circle at 18% 28%, transparent 0 22px, ${P} 22px 23px)`,
        `repeating-radial-gradient(circle at 78% 72%, transparent 0 30px, ${P} 30px 31px)`,
      ];
    default:
      return [];
  }
}

/** `--clay-wallpaper` (a `background` shorthand) and `--clay-wallpaper-plate`. */
export function toWallpaperVariables(genome: VisualGenome): CssVariables {
  const wp = wallpaperOf(genome);
  const from = cssColor(wp.from);
  let background: string;
  if (wp.kind === "none") {
    background = "var(--clay-color-ground)";
  } else {
    const base =
      wp.kind === "gradient" ? `linear-gradient(${wp.angle}deg in srgb, ${from}, ${cssColor(wp.to)}) ${from}` : from;
    background = [...patternLayers(wp.pattern, wp.angle), base].join(", ");
  }
  const plate =
    wallpaperLegibility(genome).kind === "bare"
      ? "transparent"
      : `color-mix(in srgb, var(--clay-color-surface) ${Math.round(PLATE_ALPHA * 100)}%, transparent)`;
  return { "--clay-wallpaper": background, "--clay-wallpaper-plate": plate };
}
