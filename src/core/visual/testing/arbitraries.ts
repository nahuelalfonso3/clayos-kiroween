import fc from "fast-check";
import { FONT_CATALOG, VISUAL_GENE_BOUNDS } from "../gene-bounds";
import type { GeneChange } from "../gene-changes";
import { GENE_PATHS, type GenePath } from "../genes";
import { detectLook } from "../look-detector";
import type { LookSignal } from "../look-signal";
import type { VisualGenome } from "../schema";
import { VISUAL_EVOLUTION_CONFIG } from "../visual-evolution-config";

/**
 * fast-check arbitraries for the visual genome (format 1) and for colors.
 *
 * `arbVisualGenome` and `arbVisualGenomeWithPairs` only produce values that
 * `VisualGenomeSchema` accepts and that survive `JSON.parse(JSON.stringify(v))`
 * unchanged, so property tests can use them for the round trip (Property 6), the
 * "valid input" side of the unknown-field check (Property 4), the AA checker
 * (Property 9) and the CSS variable generator (Property 10).
 *
 * Four details keep that promise:
 *
 * - `name` uses Zod's `exactOptional()`, so a generated genome leaves the key out
 *   when it is absent. It never sets it to `undefined`.
 * - Numbers are finite, and `-0` (which JSON writes as `0`) is normalized to `0`.
 *   `scale` is strictly positive; `radius` and `durationMs` are never negative.
 * - Objects are ordinary objects (`noNullPrototype`), like the ones `JSON.parse`
 *   returns, so a strict deep-equality check against a round-tripped copy holds.
 * - Strings in the metadata and font fields are arbitrary, on purpose: quotes,
 *   backslashes, semicolons and braces are the inputs the CSS generator must
 *   escape (Requirement 9.2).
 *
 * No clock and no randomness outside fast-check's own seeded generator is used.
 * This is test support: nothing outside `*.test.ts` files imports it.
 */

/** A genome's twelve named colors. */
type Colors = VisualGenome["colors"];

/**
 * The six colors that make up the four pairs the AA check looks at
 * (`ink`/`ground`, `ink`/`surface`, `muted`/`surface`, `onAccent`/`accent`).
 */
export type PairColors = Pick<Colors, "ink" | "ground" | "surface" | "muted" | "onAccent" | "accent">;

/**
 * The four required text pairs as `[foreground, background]`. Written out here
 * instead of imported from `contrast.ts`, so the generators never depend on the
 * code under test.
 */
const REQUIRED_PAIRS: readonly (readonly [keyof PairColors, keyof PairColors])[] = [
  ["ink", "ground"],
  ["ink", "surface"],
  ["muted", "surface"],
  ["onAccent", "accent"],
];

/** The one accepted color form. No `g` or `y` flag, so `test` keeps no state between calls. */
const COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

// ---------------------------------------------------------------------------
// Colors
// ---------------------------------------------------------------------------

const HEX_UPPER = [..."0123456789ABCDEF"];
const HEX_LOWER = [..."0123456789abcdef"];

/** A `#RRGGBB` color whose six digits come from `digit`. */
function hexColor(digit: fc.Arbitrary<string>): fc.Arbitrary<string> {
  return fc.string({ unit: digit, minLength: 6, maxLength: 6 }).map((digits) => `#${digits}`);
}

/**
 * A valid `#RRGGBB` color. Most draws are uppercase, like the shipped genomes;
 * some are lowercase or mixed case, which the schema also accepts. Black and white
 * come up on purpose, since they are the contrast extremes (21 and 1).
 */
export const arbColor: fc.Arbitrary<string> = fc.oneof(
  { weight: 3, arbitrary: hexColor(fc.constantFrom(...HEX_UPPER)) },
  { weight: 1, arbitrary: hexColor(fc.constantFrom(...HEX_LOWER)) },
  { weight: 1, arbitrary: hexColor(fc.constantFrom(...HEX_UPPER, ...HEX_LOWER)) },
  { weight: 1, arbitrary: fc.constantFrom("#000000", "#FFFFFF") },
);

/** Two valid colors, in either order. */
export const arbColorPair: fc.Arbitrary<[string, string]> = fc.tuple(arbColor, arbColor);

/** A character that is not a hex digit. */
const arbNonHexChar: fc.Arbitrary<string> = fc.constantFrom(
  ..."gGzZxX-_ #!?.,:;()\n\té".split(""),
);

/** Six hex digits, as the body of a color. */
const arbHexBody: fc.Arbitrary<string> = fc.string({
  unit: fc.constantFrom(...HEX_UPPER, ...HEX_LOWER),
  minLength: 6,
  maxLength: 6,
});

/**
 * A string that is not a valid `#RRGGBB` color, covering the usual ways to get one
 * wrong: no `#`, the wrong number of digits (including the `#RGB` shorthand and
 * `#RRGGBBAA`), a non-hex character in an otherwise good color, padding around a
 * good color, other CSS color forms, the empty string and arbitrary text.
 *
 * The final filter uses the same pattern as the schema, so a draw that happens to
 * be valid (for example the arbitrary text branch landing on a real color) is
 * dropped instead of leaking through.
 */
export const arbMalformedColor: fc.Arbitrary<string> = fc
  .oneof(
    // Six hex digits without the `#`.
    arbHexBody,
    // A `#` and 0 to 10 digits: shorthand (3), alpha (8), too short, too long. Six is filtered out below.
    fc.string({ unit: fc.constantFrom(...HEX_UPPER, ...HEX_LOWER), maxLength: 10 }).map((digits) => `#${digits}`),
    // A good color with one character replaced by a non-hex character.
    fc
      .tuple(arbHexBody, fc.integer({ min: 0, max: 5 }), arbNonHexChar)
      .map(([body, index, char]) => `#${body.slice(0, index)}${char}${body.slice(index + 1)}`),
    // A good color with something before or after it.
    fc
      .tuple(arbColor, fc.constantFrom(" ", "\n", "\t", "#", "0x"), fc.boolean())
      .map(([color, extra, before]) => (before ? `${extra}${color}` : `${color}${extra}`)),
    // Other ways to write a color, and the empty string.
    fc.constantFrom("", "#", "red", "transparent", "rgb(0, 0, 0)", "hsl(0 0% 0%)", "#GGGGGG", "##FFFFFF", "FFFFFF"),
    // Anything at all.
    fc.string(),
  )
  .filter((value) => !COLOR_PATTERN.test(value));

// ---------------------------------------------------------------------------
// Visual genome
// ---------------------------------------------------------------------------

/** Rewrites `-0` as `0`: JSON writes `-0` as `0`, so a round trip would change it. */
function withoutNegativeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

/** `visual-<slug>` most of the time, since that is the documented form; any string otherwise. */
const arbVisualId: fc.Arbitrary<string> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc
      .string({ unit: fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz0123456789-".split("")), minLength: 1, maxLength: 12 })
      .map((slug) => `visual-${slug}`),
  },
  { weight: 1, arbitrary: fc.string() },
);

/** A font family: a real name most of the time, arbitrary text (quotes, `;`, `{`) otherwise. */
const arbFontFamily: fc.Arbitrary<string> = fc.oneof(
  { weight: 2, arbitrary: fc.constantFrom("Instrument Serif", "Geist", "Geist Mono", "Georgia", "system-ui") },
  { weight: 1, arbitrary: fc.string() },
);

/**
 * A type scale multiplier: usually 0.5 to 2, sometimes anything above zero, down to
 * the smallest positive double. The lower bound is `Number.MIN_VALUE` and not an
 * excluded 0, because fast-check can still return `-0` for `{ min: 0, minExcluding: true }`,
 * which is not greater than zero.
 */
const arbScale: fc.Arbitrary<number> = fc.oneof(
  { weight: 3, arbitrary: fc.double({ min: 0.5, max: 2, noNaN: true, noDefaultInfinity: true }) },
  {
    weight: 1,
    arbitrary: fc.double({ min: Number.MIN_VALUE, max: 1000, noNaN: true, noDefaultInfinity: true }),
  },
);

/** A corner radius in px: whole numbers most of the time, never negative. */
const arbRadius: fc.Arbitrary<number> = fc.oneof(
  { weight: 3, arbitrary: fc.integer({ min: 0, max: 64 }) },
  { weight: 1, arbitrary: fc.double({ min: 0, max: 100, noNaN: true, noDefaultInfinity: true }).map(withoutNegativeZero) },
);

/** A duration in ms: whole numbers most of the time, never negative. */
const arbDurationMs: fc.Arbitrary<number> = fc.oneof(
  { weight: 3, arbitrary: fc.integer({ min: 0, max: 2000 }) },
  { weight: 1, arbitrary: fc.double({ min: 0, max: 5000, noNaN: true, noDefaultInfinity: true }).map(withoutNegativeZero) },
);

/** A locked gene path: a documented one (`type`, `shape.radius`) or any string. */
const arbLockedPath: fc.Arbitrary<string> = fc.oneof(
  { weight: 2, arbitrary: fc.constantFrom("type", "shape.radius", "colors.accent", "motion", "shape") },
  { weight: 1, arbitrary: fc.string() },
);

/** The twelve named colors, each a valid `#RRGGBB`. The key set is exactly the schema's. */
const arbColors: fc.Arbitrary<Colors> = fc.record(
  {
    ground: arbColor,
    surface: arbColor,
    ink: arbColor,
    muted: arbColor,
    accent: arbColor,
    onAccent: arbColor,
    border: arbColor,
    life: arbColor,
    lifeSoft: arbColor,
    fossil: arbColor,
    field: arbColor,
    accentSoft: arbColor,
  },
  { noNullPrototype: true },
);

/**
 * A valid visual genome: twelve hex colors, `type`, `shape` and `motion` objects,
 * `name` present or absent, 0 to 2 parents, 0 to 4 locked paths and a reason.
 *
 * The colors are unconstrained, so most draws fail the AA check. Use
 * {@link arbVisualGenomeAaMixed} when a property needs both outcomes.
 */
export const arbVisualGenome: fc.Arbitrary<VisualGenome> = fc.record(
  {
    format: fc.constant(1 as const),
    id: arbVisualId,
    name: fc.string(),
    gen: fc.integer({ min: 1, max: 1000 }),
    parents: fc.array(fc.string(), { maxLength: 2 }),
    colors: arbColors,
    type: fc.record(
      { display: arbFontFamily, ui: arbFontFamily, mono: arbFontFamily, scale: arbScale },
      { noNullPrototype: true },
    ),
    shape: fc.record(
      { radius: arbRadius, density: fc.oneof(fc.constantFrom("compact", "comfortable", "spacious"), fc.string()) },
      { noNullPrototype: true },
    ),
    motion: fc.record(
      { style: fc.oneof(fc.constantFrom("organic", "crisp", "calm"), fc.string()), durationMs: arbDurationMs },
      { noNullPrototype: true },
    ),
    locked: fc.array(arbLockedPath, { maxLength: 4 }),
    reason: fc.string(),
  },
  {
    requiredKeys: ["format", "id", "gen", "parents", "colors", "type", "shape", "motion", "locked", "reason"],
    noNullPrototype: true,
  },
);

// ---------------------------------------------------------------------------
// Genomes with chosen text pairs
// ---------------------------------------------------------------------------

/** The four text and background color sets of one theme. */
interface Theme {
  readonly ground: readonly string[];
  readonly surface: readonly string[];
  readonly ink: readonly string[];
  readonly muted: readonly string[];
}

/**
 * Dark text on light backgrounds. Every `ink` reaches 4.5:1 on every `ground` and
 * every `surface`, and every `muted` reaches it on every `surface`, so any mix of
 * values from this theme passes by construction.
 */
const LIGHT_THEME: Theme = {
  ground: ["#FFFFFF", "#F4EFE6", "#FBF8F3", "#F2F2F2"],
  surface: ["#FFFFFF", "#FBF8F3", "#F8F8F8"],
  ink: ["#000000", "#1C1A17", "#222222"],
  muted: ["#595959", "#4D4D4D", "#6B655C"],
};

/** Light text on dark backgrounds, with the same guarantee as {@link LIGHT_THEME}. */
const DARK_THEME: Theme = {
  ground: ["#000000", "#121212", "#1C1A17"],
  surface: ["#000000", "#1C1A17", "#242424"],
  ink: ["#FFFFFF", "#F4EFE6", "#EEEEEE"],
  muted: ["#B0B0B0", "#A39E93", "#C8C8C8"],
};

const THEMES: readonly Theme[] = [LIGHT_THEME, DARK_THEME];

/** `[accent, onAccent]` combinations that each reach 4.5:1. */
const ACCENT_PAIRS: readonly (readonly [string, string])[] = [
  ["#A85A33", "#FFFFFF"],
  ["#000000", "#FFFFFF"],
  ["#1F4E79", "#FFFFFF"],
  ["#FFFFFF", "#000000"],
  ["#F4EFE6", "#1C1A17"],
  ["#FFD166", "#000000"],
];

/** Six unconstrained colors: they almost always fail at least one pair. */
const arbRandomPairColors: fc.Arbitrary<PairColors> = fc.record({
  ink: arbColor,
  ground: arbColor,
  surface: arbColor,
  muted: arbColor,
  onAccent: arbColor,
  accent: arbColor,
});

/**
 * Pair colors for which all four required pairs reach 4.5:1, by construction: the
 * four text/background combinations come from small hand-picked sets that were
 * each checked against the WCAG 2.1 formula, never from a draw that is filtered
 * after the fact.
 */
export const arbPassingPairColors: fc.Arbitrary<PairColors> = fc
  .constantFrom(...THEMES)
  .chain((theme) =>
    fc.record({
      ink: fc.constantFrom(...theme.ink),
      ground: fc.constantFrom(...theme.ground),
      surface: fc.constantFrom(...theme.surface),
      muted: fc.constantFrom(...theme.muted),
      accentPair: fc.constantFrom(...ACCENT_PAIRS),
    }),
  )
  .map(({ accentPair: [accent, onAccent], ...rest }) => ({ ...rest, accent, onAccent }));

/**
 * Pair colors for which at least one required pair is below 4.5:1, by
 * construction: it takes a passing or an unconstrained set and then gives one
 * required pair the same color on both sides, which is a ratio of exactly 1.
 */
export const arbFailingPairColors: fc.Arbitrary<PairColors> = fc
  .tuple(fc.oneof(arbPassingPairColors, arbRandomPairColors), fc.constantFrom(...REQUIRED_PAIRS))
  .map(([colors, [foreground, background]]) => ({ ...colors, [background]: colors[foreground] }));

/**
 * Pair colors that sit on either side of the 4.5:1 line. Everything passes except
 * `muted` on a white `surface` and `onAccent` (white) on `accent`, which use grays
 * from `#707070` to `#7C7C7C`. On white, `#767676` is 4.54:1 and `#777777` is
 * 4.48:1, so a gray at or below `#767676` passes and a lighter one fails.
 */
const arbBoundaryPairColors: fc.Arbitrary<PairColors> = fc
  .tuple(
    fc.constantFrom(...LIGHT_THEME.ground),
    fc.constantFrom(...LIGHT_THEME.ink),
    fc.integer({ min: 0x70, max: 0x7c }),
    fc.integer({ min: 0x70, max: 0x7c }),
  )
  .map(([ground, ink, mutedLevel, accentLevel]) => ({
    ink,
    ground,
    surface: "#FFFFFF",
    muted: gray(mutedLevel),
    onAccent: "#FFFFFF",
    accent: gray(accentLevel),
  }));

/** `#RRGGBB` for a gray level from 0 to 255. */
function gray(level: number): string {
  const hex = level.toString(16).toUpperCase().padStart(2, "0");
  return `#${hex}${hex}${hex}`;
}

/**
 * Pair colors that produce both AA outcomes. Each draw picks one of four sources
 * with equal probability:
 *
 * - {@link arbPassingPairColors}: always passes;
 * - {@link arbFailingPairColors}: always fails;
 * - a boundary set around 4.5:1: passes or fails depending on the gray chosen;
 * - six unconstrained colors: nearly always fails, and sometimes passes.
 *
 * So a quarter of the draws are guaranteed passes and a quarter are guaranteed
 * failures; over the 100 runs a property gets, the chance of never seeing either
 * outcome is below one in a trillion.
 */
export const arbPairColorsMixed: fc.Arbitrary<PairColors> = fc.oneof(
  arbPassingPairColors,
  arbFailingPairColors,
  arbBoundaryPairColors,
  arbRandomPairColors,
);

/**
 * A valid visual genome whose six pair colors (`ink`, `ground`, `surface`, `muted`,
 * `onAccent`, `accent`) come from `pairColors`. The other six colors and every other
 * gene are random, as in {@link arbVisualGenome}.
 */
export function arbVisualGenomeWithPairs(pairColors: fc.Arbitrary<PairColors>): fc.Arbitrary<VisualGenome> {
  return fc
    .tuple(arbVisualGenome, pairColors)
    .map(([genome, pair]) => ({ ...genome, colors: { ...genome.colors, ...pair } }));
}

/**
 * A valid visual genome that passes the AA check in some draws and fails it in
 * others; see {@link arbPairColorsMixed} for how both outcomes are guaranteed. Used
 * by Property 9.
 */
export const arbVisualGenomeAaMixed: fc.Arbitrary<VisualGenome> = arbVisualGenomeWithPairs(arbPairColorsMixed);

// ---------------------------------------------------------------------------
// Gene changes, locked lists and candidate change sets
// ---------------------------------------------------------------------------

/** One proposed change to one gene, as the three paths produce it. */
type Change = GeneChange;

const FONT_ROLES = ["display", "ui", "mono"] as const;

/** A font family of the catalog for one role (`type.display`, `type.ui` or `type.mono`). */
function arbCatalogFont(role: (typeof FONT_ROLES)[number]): fc.Arbitrary<string> {
  return fc.constantFrom(...FONT_CATALOG.filter((font) => font.role === role).map((font) => font.family));
}

/** A value inside the bounds for `path` (colors are always valid `#RRGGBB`). */
function arbInBoundsValue(path: GenePath): fc.Arbitrary<string | number> {
  switch (path) {
    case "type.display":
      return arbCatalogFont("display");
    case "type.ui":
      return arbCatalogFont("ui");
    case "type.mono":
      return arbCatalogFont("mono");
    case "type.scale":
      return fc.double({
        min: VISUAL_GENE_BOUNDS.scale.min,
        max: VISUAL_GENE_BOUNDS.scale.max,
        noNaN: true,
        noDefaultInfinity: true,
      });
    case "shape.radius":
      return fc.integer({ min: VISUAL_GENE_BOUNDS.radius.min, max: VISUAL_GENE_BOUNDS.radius.max });
    case "shape.density":
      return fc.constantFrom(...VISUAL_GENE_BOUNDS.density);
    case "motion.style":
      return fc.constantFrom(...VISUAL_GENE_BOUNDS.motionStyle);
    case "motion.durationMs":
      return fc.integer({ min: VISUAL_GENE_BOUNDS.durationMs.min, max: VISUAL_GENE_BOUNDS.durationMs.max });
    default:
      return arbColor;
  }
}

/** A finite, non-integer number in `[min, max]`. */
function arbFraction(min: number, max: number): fc.Arbitrary<number> {
  return fc.double({ min, max, noNaN: true, noDefaultInfinity: true }).filter((n) => !Number.isInteger(n));
}

/**
 * A value that is certainly outside the bounds for `path`: a wrong type, a number
 * past either end, a fraction where an integer is required, or a string off the
 * list. For a color gene it is a malformed color or a number (the gate owns colors).
 */
function arbOutOfBoundsValue(path: GenePath): fc.Arbitrary<string | number> {
  switch (path) {
    case "type.display":
    case "type.ui":
    case "type.mono":
      return fc.oneof(
        fc.constantFrom("Comic Sans MS", "Arial", "", "geist", "Geist; color: red"),
        fc.integer(),
        fc.string().filter((s) => !FONT_CATALOG.some((font) => font.family === s)),
      );
    case "type.scale":
      return fc.oneof(
        fc.constantFrom(0, -1, 0.874, 1.501, 100),
        fc.double({ min: -10, max: 0.87, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 1.51, max: 100, noNaN: true, noDefaultInfinity: true }),
        fc.constantFrom("1", "big"),
      );
    case "shape.radius":
      return fc.oneof(
        fc.integer({ min: -100, max: -1 }),
        fc.integer({ min: VISUAL_GENE_BOUNDS.radius.max + 1, max: 1000 }),
        arbFraction(0.1, 27.9),
        fc.constantFrom("18", "round"),
      );
    case "motion.durationMs":
      return fc.oneof(
        fc.integer({ min: -1000, max: -1 }),
        fc.integer({ min: VISUAL_GENE_BOUNDS.durationMs.max + 1, max: 10000 }),
        arbFraction(0.1, 599.9),
        fc.constantFrom("240", "slow"),
      );
    case "shape.density":
      return fc.oneof(
        fc.constantFrom("", "tight", "Compact", "huge"),
        fc.integer(),
        fc.string().filter((s) => !(VISUAL_GENE_BOUNDS.density as readonly string[]).includes(s)),
      );
    case "motion.style":
      return fc.oneof(
        fc.constantFrom("", "calm", "Organic", "bouncy"),
        fc.integer(),
        fc.string().filter((s) => !(VISUAL_GENE_BOUNDS.motionStyle as readonly string[]).includes(s)),
      );
    default:
      return fc.oneof(arbMalformedColor, fc.integer({ min: -1000, max: 0xffffff }));
  }
}

/** Any one of the 20 Gene_Paths. */
const arbGenePath: fc.Arbitrary<GenePath> = fc.constantFrom(...GENE_PATHS);

/** A change at `path`, inside the bounds when `inBounds` is true and outside them otherwise. */
function arbChangeAt(path: GenePath, inBounds: boolean): fc.Arbitrary<Change> {
  return (inBounds ? arbInBoundsValue(path) : arbOutOfBoundsValue(path)).map((value) => ({ path, value }));
}

/** One Gene_Change at any path, in or out of bounds (about half each). */
export const arbGeneChange: fc.Arbitrary<Change> = fc
  .tuple(arbGenePath, fc.boolean())
  .chain(([path, inBounds]) => arbChangeAt(path, inBounds));

/**
 * A locked list for `genome`. Entries are drawn from: the genome's own Gene_Paths,
 * wider paths (`type`, `shape`, `colors`, `motion`, `colors.ground`), paths that name
 * no gene (`cursor`, `type.nope`, `colors.ground.x`) and arbitrary strings.
 */
export function arbLockedList(genome: VisualGenome): fc.Arbitrary<string[]> {
  const widerPaths = ["type", "shape", "colors", "motion"];
  const namingNoGene = ["cursor", "colors.nope", "type.scale.x", "shape.", "Type", "locked", ""];
  const entry = fc.oneof(
    { weight: 4, arbitrary: arbGenePath },
    { weight: 3, arbitrary: fc.constantFrom(...widerPaths) },
    { weight: 2, arbitrary: fc.constantFrom(...namingNoGene) },
    { weight: 1, arbitrary: fc.string() },
    // Whatever the genome already locks, so a list can repeat it.
    { weight: 1, arbitrary: genome.locked.length > 0 ? fc.constantFrom(...genome.locked) : arbGenePath },
  );
  return fc.array(entry, { maxLength: 6 });
}

/** A hand edit: exactly one change, in or out of bounds. `genome` is the genome being edited. */
export function arbHandEdit(_genome: VisualGenome): fc.Arbitrary<Change[]> {
  return arbGeneChange.map((change) => [change]);
}

/**
 * What the model may return: 1 to 20 changes at distinct paths, each in bounds or
 * out of bounds with equal chance, so about half are in bounds.
 */
export function arbModelOutput(_genome: VisualGenome): fc.Arbitrary<Change[]> {
  return fc
    .shuffledSubarray([...GENE_PATHS], { minLength: 1, maxLength: 20 })
    .chain((paths) => fc.tuple(...paths.map((path) => fc.boolean().chain((inBounds) => arbChangeAt(path, inBounds)))));
}

/** The instant the generated look signals are measured from. Fixed, so draws replay. */
const LOOK_NOW = new Date("2026-12-10T12:00:00.000Z");
const LOOK_ZONES = ["UTC", "America/Argentina/Buenos_Aires", "Europe/Madrid", "Asia/Tokyo"] as const;
const HOUR_MS = 3_600_000;

/** A Look_Signal inside or just outside the 7-day window, darkening, brightening, enlarging or neutral. */
const arbLookSignal: fc.Arbitrary<LookSignal> = fc
  .record({
    id: fc.uuid(),
    ageHours: fc.integer({ min: 0, max: 9 * 24 }),
    groundLuminanceDelta: fc.constantFrom(-0.4, -0.05, 0, 0.1, 0.3),
    scaleDelta: fc.constantFrom(-0.125, 0, 0.125, 0.25),
  })
  .map(({ ageHours, ...rest }) => ({ ...rest, at: new Date(LOOK_NOW.getTime() - ageHours * HOUR_MS).toISOString() }));

/** The night-dimming change set for `genome` at one of the configured dim factors. */
function arbNightDimming(genome: VisualGenome): fc.Arbitrary<Change[]> {
  return fc.constantFrom(...VISUAL_EVOLUTION_CONFIG.nightDimming.dimFactors).map((factor) => [
    { path: "colors.ground", value: dim(genome.colors.ground, factor) },
    { path: "colors.surface", value: dim(genome.colors.surface, factor) },
  ]);
}

/** The text-enlarging change set: one step up `type.scale`, capped like the detector does. */
function arbTextEnlarging(genome: VisualGenome): fc.Arbitrary<Change[]> {
  const step = VISUAL_EVOLUTION_CONFIG.textEnlarging.step;
  return fc.integer({ min: 1, max: 3 }).map((steps) => [
    { path: "type.scale", value: Math.min(genome.type.scale + step * steps, VISUAL_GENE_BOUNDS.scale.max) },
  ]);
}

/** Multiplies each channel of a `#RRGGBB` color by `factor`. */
function dim(color: string, factor: number): string {
  const channel = (start: number) =>
    Math.round(Number.parseInt(color.slice(start, start + 2), 16) * factor)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/**
 * The output of `detectLook` on generated signals (null results are dropped, and the
 * draw falls back to a text-enlarging set so the arbitrary never produces nothing).
 */
function arbDetectedLook(genome: VisualGenome): fc.Arbitrary<Change[]> {
  return fc
    .tuple(fc.array(arbLookSignal, { minLength: 3, maxLength: 12 }), fc.constantFrom(...LOOK_ZONES))
    .chain(([signals, timeZone]) => {
      const proposal = detectLook({ signals, current: genome, past: [], now: LOOK_NOW, timeZone });
      return proposal === null ? arbTextEnlarging(genome) : fc.constant(proposal.changes);
    });
}

/**
 * The change sets a Look_Proposal can carry: night-dimming, text-enlarging, or
 * what `detectLook` returns for generated signals.
 */
export function arbLookProposalChanges(genome: VisualGenome): fc.Arbitrary<Change[]> {
  return fc.oneof(arbNightDimming(genome), arbTextEnlarging(genome), arbDetectedLook(genome));
}

/** The union of the three paths into the gate: a hand edit, a model answer and a Look_Proposal. */
export function arbCandidateChanges(genome: VisualGenome): fc.Arbitrary<Change[]> {
  return fc.oneof(arbHandEdit(genome), arbModelOutput(genome), arbLookProposalChanges(genome));
}

// ---------------------------------------------------------------------------
// Wallpapers (Property 3)
// ---------------------------------------------------------------------------

/** The twelve palette tokens a wallpaper color may name. */
const WALLPAPER_TOKENS = [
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
] as const;

/**
 * A wallpaper color: a palette token or a hex. Hex draws are biased toward the
 * near-threshold zone: light and dark grays, the theme colors the passing palettes use,
 * and anything.
 */
const arbWallpaperColor: fc.Arbitrary<string> = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(...WALLPAPER_TOKENS) },
  { weight: 2, arbitrary: fc.integer({ min: 0, max: 255 }).map(gray) },
  { weight: 2, arbitrary: fc.integer({ min: 0xc0, max: 0xff }).map(gray) },
  { weight: 2, arbitrary: fc.integer({ min: 0x00, max: 0x60 }).map(gray) },
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      ...LIGHT_THEME.ground,
      ...LIGHT_THEME.ink,
      ...DARK_THEME.ground,
      ...DARK_THEME.ink,
      "#E3DBCD",
      "#A39E93",
    ),
  },
  { weight: 1, arbitrary: arbColor },
);

/** A wallpaper (all five genes, any in-bounds value). */
export const arbWallpaper: fc.Arbitrary<NonNullable<VisualGenome["wallpaper"]>> = fc.record({
  kind: fc.constantFrom("none", "gradient", "pattern"),
  from: arbWallpaperColor,
  to: arbWallpaperColor,
  angle: fc.integer({ min: 0, max: 360 }),
  pattern: fc.constantFrom("none", "dots", "grain", "lines", "topography"),
});

/**
 * A current Visual_Genome (passing palette, no locks, no wallpaper or a wallpaper) and a
 * candidate built from it with random palette changes (passing text pairs, random other
 * colors) and a random wallpaper or none. The candidate may or may not be accepted.
 */
export const arbWallpaperCandidate: fc.Arbitrary<{ current: VisualGenome; candidate: VisualGenome }> = fc
  .tuple(
    arbVisualGenomeWithPairs(arbPassingPairColors),
    arbPassingPairColors,
    arbColors,
    fc.option(arbWallpaper, { nil: undefined }),
  )
  .map(([base, pair, others, wallpaper]) => {
    // Non-color genes are fixed inside the bounds, so rejection can only come from colors.
    const current: VisualGenome = {
      ...base,
      type: { display: "Instrument Serif", ui: "Geist", mono: "Geist Mono", scale: 1 },
      shape: { radius: 18, density: "comfortable" },
      motion: { style: "organic", durationMs: 240 },
      locked: [],
    };
    delete (current as { wallpaper?: unknown }).wallpaper;
    const candidate: VisualGenome = { ...current, colors: { ...others, ...pair } };
    if (wallpaper !== undefined) candidate.wallpaper = wallpaper;
    return { current, candidate };
  });
