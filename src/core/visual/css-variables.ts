import { InvalidColorError } from "./contrast";
import type { Colors } from "./contrast";
import type { VisualGenome } from "./schema";

/**
 * Visual genome to CSS custom properties (Requirements 9.1 to 9.3).
 *
 * Applying a theme only rewrites these `--clay-*` variables, so components
 * never branch on the theme. Each design token (the 20 leaves of `colors`,
 * `type`, `shape` and `motion`) becomes exactly one property named
 * `--clay-<group>-<kebab-token>`, with the groups `color`, `type`, `shape` and
 * `motion`. Metadata (`format`, `id`, `name`, `gen`, `parents`, `locked`,
 * `reason`) produces nothing, and no cursor property is ever emitted.
 *
 * Value safety. A genome can come from the AI or from a file, so its free-text
 * fields (the three font families, `density` and `style`) are treated as
 * hostile. The choice made here: every free-text value is emitted as a CSS
 * quoted string, never as a bare identifier, so no information is lost.
 * Inside the quotes, `"` and `\` get a backslash escape, and every character
 * that could matter outside a string (`;`, `{`, `}`, `<`) or that CSS strings
 * cannot hold raw (control characters, line breaks) is written as a CSS hex
 * escape such as `\3C `. Nothing structural survives, so a value can neither
 * end its declaration or rule, nor produce `</style>` inside a `<style>`
 * element. Colors must be `#RRGGBB` and numbers must be finite; anything else
 * throws instead of being passed through.
 *
 * The output is meant for a `<style>` element or `style.setProperty`, not for
 * an HTML attribute value (it contains `"`).
 *
 * Pure and deterministic: no DOM, no clock, no randomness. The properties come
 * in a fixed order (colors, type, shape, motion), whatever order the input's
 * keys have, and keys outside the format are ignored.
 */

/** CSS custom properties by name, for example `{ "--clay-color-ground": "#F4EFE6" }`. */
export type CssVariables = Record<string, string>;

/**
 * The twelve color tokens. Typed as a record so the compiler rejects a missing
 * or an extra name whenever the schema's colors change.
 */
const COLOR_TOKENS: Record<keyof Colors, null> = {
  ground: null,
  surface: null,
  ink: null,
  muted: null,
  accent: null,
  onAccent: null,
  border: null,
  life: null,
  lifeSoft: null,
  fossil: null,
  field: null,
  accentSoft: null,
};

/** The same `#RRGGBB` form that `VisualGenomeSchema` and `contrastRatio` accept. */
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

/**
 * Characters that never pass through a quoted string raw: `"` and `\` get a
 * backslash escape, the rest a hex escape. With the `u` flag the surrogate
 * range only matches lone surrogates, never a valid pair such as an emoji.
 */
const NEEDS_ESCAPE = /["\\;{}<\u0000-\u001F\u007F\u2028\u2029\uD800-\uDFFF]/gu;

/** `onAccent` becomes `on-accent`, `durationMs` becomes `duration-ms`. */
function toKebab(token: string): string {
  return token.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

/**
 * A CSS hex escape for one code point. The trailing space ends the escape, so a
 * following hex digit cannot be read as part of it. NUL and lone surrogates
 * cannot be represented in CSS and become U+FFFD, as the CSS syntax says.
 */
function hexEscape(codePoint: number): string {
  const valid = codePoint !== 0 && (codePoint < 0xd800 || codePoint > 0xdfff);
  return `\\${(valid ? codePoint : 0xfffd).toString(16).toUpperCase()} `;
}

/** Writes free text as a CSS quoted string that cannot break out of its declaration. */
function quoted(value: unknown, name: string): string {
  if (typeof value !== "string") throw new TypeError(`Design token ${name} must be a string`);
  const escaped = value.replace(NEEDS_ESCAPE, (character) =>
    character === '"' || character === "\\" ? `\\${character}` : hexEscape(character.codePointAt(0) ?? 0),
  );
  return `"${escaped}"`;
}

/** A color written as `#RRGGBB`; anything else throws, so a bad color is never emitted. */
function hexColor(value: unknown): string {
  if (typeof value !== "string" || !HEX_COLOR.test(value)) throw new InvalidColorError(value);
  return value;
}

/** A finite number with an optional unit. `NaN` and the infinities throw. */
function finiteNumber(value: unknown, name: string, unit = ""): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new RangeError(`Design token ${name} must be a finite number`);
  }
  return `${value}${unit}`;
}

/**
 * Turns a visual genome into its CSS custom properties, one per design token
 * (20 in total). Units: `radius` in `px`, `durationMs` in `ms`, `scale`
 * unitless. Font families, `density` and `style` are CSS quoted strings.
 *
 * @throws {InvalidColorError} when a color is not `#RRGGBB`.
 * @throws {RangeError} when a number is not finite.
 * @throws {TypeError} when a free-text field is not a string.
 * A genome that came through `parseVisualGenome` never triggers these.
 */
export function toCssVariables(genome: VisualGenome): CssVariables {
  const variables: CssVariables = {};
  const set = (group: string, token: string, value: string): void => {
    variables[`--clay-${group}-${toKebab(token)}`] = value;
  };

  for (const token of Object.keys(COLOR_TOKENS) as (keyof Colors)[]) {
    set("color", token, hexColor(genome.colors[token]));
  }

  set("type", "display", quoted(genome.type.display, "type.display"));
  set("type", "ui", quoted(genome.type.ui, "type.ui"));
  set("type", "mono", quoted(genome.type.mono, "type.mono"));
  set("type", "scale", finiteNumber(genome.type.scale, "type.scale"));

  set("shape", "radius", finiteNumber(genome.shape.radius, "shape.radius", "px"));
  set("shape", "density", quoted(genome.shape.density, "shape.density"));

  set("motion", "style", quoted(genome.motion.style, "motion.style"));
  set("motion", "durationMs", finiteNumber(genome.motion.durationMs, "motion.durationMs", "ms"));

  return variables;
}

/** Anything that could end a declaration or a rule, or open a tag, or a raw line break. */
const STRUCTURAL = /[;{}<\r\n\f]/;

/** The only property names `toCssVariables` produces. */
const VARIABLE_NAME = /^--clay-[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Writes variables as a `:root { ... }` rule, one declaration per line, for the
 * boot page to inline in a `<style>` element. Expects the output of
 * {@link toCssVariables}.
 *
 * @throws {Error} when a name is not a `--clay-*` name or a value holds a raw
 * `;`, `{`, `}`, `<` or line break, so the rule can never be broken open.
 */
export function cssVariablesToRootRule(variables: CssVariables): string {
  const lines = Object.entries(variables).map(([name, value]) => {
    if (!VARIABLE_NAME.test(name)) throw new Error(`Not a ClayOS CSS variable name: ${JSON.stringify(name)}`);
    if (STRUCTURAL.test(value)) throw new Error(`Unsafe value for ${name}: it holds a raw ; { } < or line break`);
    return `  ${name}: ${value};`;
  });
  return `:root {\n${lines.join("\n")}\n}`;
}
