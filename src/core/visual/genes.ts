import type { VisualGenome } from "./schema";
import { DEFAULT_WALLPAPER } from "./wallpaper";

/**
 * The 25 genes of a visual genome, as dotted paths, in one fixed order. There is
 * deliberately no cursor gene.
 */
export const GENE_PATHS = [
  "colors.ground",
  "colors.surface",
  "colors.ink",
  "colors.muted",
  "colors.accent",
  "colors.onAccent",
  "colors.border",
  "colors.life",
  "colors.lifeSoft",
  "colors.fossil",
  "colors.field",
  "colors.accentSoft",
  "type.display",
  "type.ui",
  "type.mono",
  "type.scale",
  "shape.radius",
  "shape.density",
  "motion.style",
  "motion.durationMs",
  "wallpaper.kind",
  "wallpaper.from",
  "wallpaper.to",
  "wallpaper.angle",
  "wallpaper.pattern",
] as const;

export type GenePath = (typeof GENE_PATHS)[number];
export type GeneValue = string | number;

/** The value of one gene of `genome`. */
export function geneValue(genome: VisualGenome, path: GenePath): GeneValue {
  switch (path) {
    case "colors.ground":
      return genome.colors.ground;
    case "colors.surface":
      return genome.colors.surface;
    case "colors.ink":
      return genome.colors.ink;
    case "colors.muted":
      return genome.colors.muted;
    case "colors.accent":
      return genome.colors.accent;
    case "colors.onAccent":
      return genome.colors.onAccent;
    case "colors.border":
      return genome.colors.border;
    case "colors.life":
      return genome.colors.life;
    case "colors.lifeSoft":
      return genome.colors.lifeSoft;
    case "colors.fossil":
      return genome.colors.fossil;
    case "colors.field":
      return genome.colors.field;
    case "colors.accentSoft":
      return genome.colors.accentSoft;
    case "type.display":
      return genome.type.display;
    case "type.ui":
      return genome.type.ui;
    case "type.mono":
      return genome.type.mono;
    case "type.scale":
      return genome.type.scale;
    case "shape.radius":
      return genome.shape.radius;
    case "shape.density":
      return genome.shape.density;
    case "motion.style":
      return genome.motion.style;
    case "motion.durationMs":
      return genome.motion.durationMs;
    case "wallpaper.kind":
      return (genome.wallpaper ?? DEFAULT_WALLPAPER).kind;
    case "wallpaper.from":
      return (genome.wallpaper ?? DEFAULT_WALLPAPER).from;
    case "wallpaper.to":
      return (genome.wallpaper ?? DEFAULT_WALLPAPER).to;
    case "wallpaper.angle":
      return (genome.wallpaper ?? DEFAULT_WALLPAPER).angle;
    case "wallpaper.pattern":
      return (genome.wallpaper ?? DEFAULT_WALLPAPER).pattern;
  }
}

function covers(entry: string, path: string): boolean {
  return path === entry || path.startsWith(`${entry}.`);
}

/** True when `path` equals a Locked_Path or starts with a Locked_Path followed by a dot. */
export function isLockedGene(path: GenePath, locked: readonly string[]): boolean {
  return locked.some((entry) => covers(entry, path));
}

/** Adds `path` unless it is already a Locked_Gene. The order of the other entries is kept. */
export function lockGene(locked: readonly string[], path: GenePath): string[] {
  return isLockedGene(path, locked) ? [...locked] : [...locked, path];
}

/**
 * Removes `path` if listed, and replaces every wider entry covering it, in
 * place, by the other genes that entry covered. Entries that name no gene are kept.
 */
export function unlockGene(locked: readonly string[], path: GenePath): string[] {
  const result: string[] = [];
  for (const entry of locked) {
    if (!covers(entry, path)) {
      result.push(entry);
      continue;
    }
    for (const gene of GENE_PATHS) {
      if (gene !== path && covers(entry, gene)) result.push(gene);
    }
  }
  return result;
}

export type GeneTileId =
  | "ground"
  | "surface"
  | "ink"
  | "muted"
  | "accent"
  | "onAccent"
  | "border"
  | "life"
  | "lifeSoft"
  | "fossil"
  | "field"
  | "accentSoft"
  | "type"
  | "corners"
  | "motion"
  | "wallpaper";

/** The 12 color tiles, then `type`, `corners`, `motion` and `wallpaper`. */
export const GENE_TILES: readonly { id: GeneTileId; genes: readonly GenePath[] }[] = [
  { id: "ground", genes: ["colors.ground"] },
  { id: "surface", genes: ["colors.surface"] },
  { id: "ink", genes: ["colors.ink"] },
  { id: "muted", genes: ["colors.muted"] },
  { id: "accent", genes: ["colors.accent"] },
  { id: "onAccent", genes: ["colors.onAccent"] },
  { id: "border", genes: ["colors.border"] },
  { id: "life", genes: ["colors.life"] },
  { id: "lifeSoft", genes: ["colors.lifeSoft"] },
  { id: "fossil", genes: ["colors.fossil"] },
  { id: "field", genes: ["colors.field"] },
  { id: "accentSoft", genes: ["colors.accentSoft"] },
  { id: "type", genes: ["type.display", "type.ui", "type.mono", "type.scale"] },
  { id: "corners", genes: ["shape.radius", "shape.density"] },
  { id: "motion", genes: ["motion.style", "motion.durationMs"] },
  {
    id: "wallpaper",
    genes: ["wallpaper.kind", "wallpaper.from", "wallpaper.to", "wallpaper.angle", "wallpaper.pattern"],
  },
];
