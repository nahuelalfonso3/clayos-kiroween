import type { VisualGenome } from "./schema";

/**
 * WCAG 2.1 contrast and the AA check over the required text pairs
 * (Requirements 7.1 to 7.3 and 8.1 to 8.3). The rules come from
 * `.kiro/steering/genome-format.md`: `ink`/`ground`, `ink`/`surface`,
 * `muted`/`surface` and `onAccent`/`accent` must reach 4.5:1.
 *
 * Pure and deterministic: no DOM, no clock, no randomness.
 */

/** A color written as `#RRGGBB`. Hex digits are case-insensitive. */
export type Color = string;

/** The twelve named colors of a visual genome. */
export type Colors = VisualGenome["colors"];

/** The WCAG 2.1 minimum contrast ratio for normal text at level AA. */
const AA_MIN_RATIO = 4.5;

/** The only accepted color form, the same one `VisualGenomeSchema` accepts. */
const HEX_COLOR = /^#([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})$/;

/** Writes a rejected value for an error message without ever throwing. */
function describeValue(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  try {
    return String(value);
  } catch {
    // An object without a usable `toString` (for example `Object.create(null)`).
    return `a value of type ${typeof value}`;
  }
}

/**
 * Thrown by {@link contrastRatio} when a color is not `#RRGGBB`. A wrong answer
 * (a made-up ratio) would let an unreadable theme ship, so malformed input
 * fails loudly instead.
 */
export class InvalidColorError extends Error {
  /** The rejected input, exactly as it was passed in. */
  readonly value: unknown;

  constructor(value: unknown) {
    super(`Invalid color ${describeValue(value)}: expected a color written as #RRGGBB`);
    this.name = "InvalidColorError";
    this.value = value;
  }
}

/** Converts one 8-bit sRGB channel to its linear value (WCAG 2.1 definition). */
function linearize(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2.1 relative luminance of a `#RRGGBB` color, in `[0, 1]`. */
export function relativeLuminance(color: unknown): number {
  const match = typeof color === "string" ? HEX_COLOR.exec(color) : null;
  if (match === null) throw new InvalidColorError(color);
  const red = linearize(Number.parseInt(match[1] as string, 16));
  const green = linearize(Number.parseInt(match[2] as string, 16));
  const blue = linearize(Number.parseInt(match[3] as string, 16));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/**
 * The WCAG 2.1 contrast ratio between two `#RRGGBB` colors:
 * `(lighter + 0.05) / (darker + 0.05)` over relative luminance.
 *
 * - Exactly symmetric: `contrastRatio(a, b) === contrastRatio(b, a)`. The
 *   lighter and darker luminance come from `Math.max` and `Math.min`, so the
 *   division sees the same two numbers whichever order the colors arrive in.
 * - Always in `[1, 21]`. The result is clamped, so floating-point drift can
 *   never produce 21.000000000000004 or 0.9999999999999999.
 *
 * @throws {InvalidColorError} when either color is not `#RRGGBB`.
 */
export function contrastRatio(a: Color, b: Color): number {
  const luminanceA = relativeLuminance(a);
  const luminanceB = relativeLuminance(b);
  const lighter = Math.max(luminanceA, luminanceB);
  const darker = Math.min(luminanceA, luminanceB);
  const ratio = (lighter + 0.05) / (darker + 0.05);
  return Math.min(21, Math.max(1, ratio));
}

/**
 * The pairs of colors that carry text and so must meet AA, as
 * `[foreground, background]`, in the order `checkAa` reports them.
 */
export const REQUIRED_TEXT_PAIRS: readonly [keyof Colors, keyof Colors][] = [
  ["ink", "ground"],
  ["ink", "surface"],
  ["muted", "surface"],
  ["onAccent", "accent"],
];

/** The result of {@link checkAa}. */
export type AaResult =
  | { pass: true }
  | { pass: false; failing: { pair: [string, string]; ratio: number }[] };

/**
 * Checks a visual genome against WCAG AA for exactly the
 * {@link REQUIRED_TEXT_PAIRS}. A pair passes when its ratio is at least 4.5.
 *
 * On failure, `failing` lists every pair below 4.5 with its ratio, in
 * `REQUIRED_TEXT_PAIRS` order. Passing pairs are not listed.
 *
 * @throws {InvalidColorError} when one of the four colors is not `#RRGGBB`.
 * A genome that came through `parseVisualGenome` never triggers this.
 */
export function checkAa(genome: VisualGenome): AaResult {
  const failing: { pair: [string, string]; ratio: number }[] = [];
  for (const [foreground, background] of REQUIRED_TEXT_PAIRS) {
    const ratio = contrastRatio(genome.colors[foreground], genome.colors[background]);
    if (ratio < AA_MIN_RATIO) failing.push({ pair: [foreground, background], ratio });
  }
  return failing.length === 0 ? { pass: true } : { pass: false, failing };
}
