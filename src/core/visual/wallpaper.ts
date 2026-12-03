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
