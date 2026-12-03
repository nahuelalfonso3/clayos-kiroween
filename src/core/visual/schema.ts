import { z } from "zod";
import { ROOT_PATH, toFieldErrors, type ValidationResult } from "../genome/validate";

/**
 * Zod schema for the visual genome, format 1: the design tokens that theme the
 * whole OS. The authoritative description of the format is
 * `.kiro/steering/genome-format.md`.
 *
 * Every object is strict: a key outside the format is rejected, never ignored
 * (Requirement 6.2). There is deliberately no cursor gene at any level, so a
 * `cursor` key is just another unknown key and fails the same way
 * (Requirement 6.3). Every field is JSON-representable and the one optional key
 * uses `exactOptional()`, so an explicit `undefined` (which JSON would silently
 * drop) is rejected and a parsed genome survives `JSON.stringify` /
 * `JSON.parse` unchanged.
 */

/**
 * A color as `#RRGGBB`, the one form every shipped genome uses. Hex digits are
 * case-insensitive. Short (`#RGB`), alpha (`#RRGGBBAA`) and named forms are not
 * part of the format, which keeps the contrast check exact.
 */
const HexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Expected a color written as #RRGGBB");

/** The twelve named colors. Which pairs must meet AA is checked in `contrast.ts`, not here. */
const ColorsSchema = z.strictObject({
  ground: HexColor,
  surface: HexColor,
  ink: HexColor,
  muted: HexColor,
  accent: HexColor,
  onAccent: HexColor,
  border: HexColor,
  life: HexColor,
  lifeSoft: HexColor,
  fossil: HexColor,
  field: HexColor,
  accentSoft: HexColor,
});

/** Font families by role, and one multiplier for the whole type scale. */
const TypeSchema = z.strictObject({
  display: z.string(),
  ui: z.string(),
  mono: z.string(),
  /** A multiplier, so it must be greater than zero. */
  scale: z.number().positive(),
});

/**
 * Corner radius in px and a density name such as `"comfortable"`. The format
 * does not list the density names, so any string is accepted.
 */
const ShapeSchema = z.strictObject({
  radius: z.number().min(0),
  density: z.string(),
});

/**
 * A motion style name such as `"organic"` (the format does not list the names,
 * so any string is accepted) and the default duration in milliseconds.
 */
const MotionSchema = z.strictObject({
  style: z.string(),
  durationMs: z.number().min(0),
});

/**
 * The wallpaper genes. Types are checked here; the allowed values (kinds,
 * patterns, angle range, color form) are checked in `gene-bounds.ts`.
 */
export const WallpaperSchema = z.strictObject({
  kind: z.string(),
  from: z.string(),
  to: z.string(),
  angle: z.number(),
  pattern: z.string(),
});

export const VisualGenomeSchema = z.strictObject({
  format: z.literal(1),
  /** `visual-<name>`, for example `visual-arcilla-viva`. */
  id: z.string(),
  /** A display name such as "Arcilla viva". Optional. */
  name: z.string().exactOptional(),
  gen: z.int().min(1),
  /** Ids of the genomes this one descends from; empty for the first generation. */
  parents: z.array(z.string()),
  colors: ColorsSchema,
  type: TypeSchema,
  shape: ShapeSchema,
  motion: MotionSchema,
  /** Optional; a genome without it reads as `DEFAULT_WALLPAPER`. */
  wallpaper: WallpaperSchema.exactOptional(),
  /** Locked gene paths, for example `type` or `shape.radius`. */
  locked: z.array(z.string()),
  /** One sentence on why this look exists. */
  reason: z.string(),
});

export type VisualGenome = z.infer<typeof VisualGenomeSchema>;

/**
 * Parses and validates a visual genome (format 1).
 *
 * Never throws. On failure it returns every failing field with its reason, in
 * the same shape as `parseAppGenome`. A field outside the format, including any
 * `cursor` key, reports at its own path (`colors.cursor`).
 */
export function parseVisualGenome(input: unknown): ValidationResult<VisualGenome> {
  try {
    const result = VisualGenomeSchema.safeParse(input);
    if (result.success) return { ok: true, value: result.data };
    return { ok: false, errors: toFieldErrors(result.error) };
  } catch (cause) {
    // Hostile input (a throwing getter, a self-referencing object) can make
    // Zod itself throw. Callers still get a result, never an exception.
    const reason = cause instanceof Error ? cause.message : "unknown error";
    return { ok: false, errors: [{ path: ROOT_PATH, message: `The genome could not be checked: ${reason}` }] };
  }
}
