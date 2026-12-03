import { GENE_PATHS, geneValue, type GenePath } from "./genes";
import type { VisualGenome } from "./schema";

/** The fonts a visual genome may use. Every family has an OFL package. */
export const FONT_CATALOG = [
  { family: "Instrument Serif", role: "display" },
  { family: "Fraunces", role: "display" },
  { family: "Literata", role: "display" },
  { family: "Geist", role: "ui" },
  { family: "Atkinson Hyperlegible", role: "ui" },
  { family: "Geist Mono", role: "mono" },
  { family: "IBM Plex Mono", role: "mono" },
] as const;

export const VISUAL_GENE_BOUNDS = {
  scale: { min: 0.875, max: 1.5 },
  radius: { min: 0, max: 28, integer: true },
  durationMs: { min: 0, max: 600, integer: true },
  density: ["compact", "comfortable", "spacious"],
  motionStyle: ["organic", "crisp"],
  wallpaper: {
    kind: ["none", "gradient", "pattern"],
    pattern: ["none", "dots", "grain", "lines", "topography"],
    angle: { min: 0, max: 360, integer: true },
    /** A key of `colors` (12 tokens) or #RRGGBB. */
    colors: "a key of `colors` or #RRGGBB",
  },
} as const;

const COLOR_TOKENS: readonly string[] = [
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

function isWallpaperColor(value: unknown): boolean {
  return typeof value === "string" && (COLOR_TOKENS.includes(value) || /^#[0-9A-Fa-f]{6}$/.test(value));
}

function inRange(
  value: unknown,
  range: { readonly min: number; readonly max: number; readonly integer?: boolean },
): boolean {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= range.min &&
    value <= range.max &&
    (range.integer !== true || Number.isInteger(value))
  );
}

function isOneOf(value: unknown, allowed: readonly string[]): boolean {
  return typeof value === "string" && allowed.includes(value);
}

function inBounds(path: GenePath, value: unknown): boolean {
  switch (path) {
    case "type.display":
    case "type.ui":
    case "type.mono":
      return FONT_CATALOG.some((font) => font.family === value);
    case "type.scale":
      return inRange(value, VISUAL_GENE_BOUNDS.scale);
    case "shape.radius":
      return inRange(value, VISUAL_GENE_BOUNDS.radius);
    case "shape.density":
      return isOneOf(value, VISUAL_GENE_BOUNDS.density);
    case "motion.style":
      return isOneOf(value, VISUAL_GENE_BOUNDS.motionStyle);
    case "motion.durationMs":
      return inRange(value, VISUAL_GENE_BOUNDS.durationMs);
    case "wallpaper.kind":
      return isOneOf(value, VISUAL_GENE_BOUNDS.wallpaper.kind);
    case "wallpaper.pattern":
      return isOneOf(value, VISUAL_GENE_BOUNDS.wallpaper.pattern);
    case "wallpaper.angle":
      return inRange(value, VISUAL_GENE_BOUNDS.wallpaper.angle);
    case "wallpaper.from":
    case "wallpaper.to":
      return isWallpaperColor(value);
    default:
      // Colors are never out of bounds here; the schema and the contrast check own them.
      return true;
  }
}

/** Every Gene_Path outside the bounds, in `GENE_PATHS` order. */
export function checkBounds(genome: VisualGenome): GenePath[] {
  return GENE_PATHS.filter((path) => !inBounds(path, geneValue(genome, path)));
}
