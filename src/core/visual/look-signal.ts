import { z } from "zod";
import { relativeLuminance } from "./contrast";
import type { VisualGenome } from "./schema";

/**
 * What ClayOS remembers about one look change by the user (Requirement 11.2):
 * the instant, how `colors.ground` changed in relative luminance, and how
 * `type.scale` changed. Nothing else.
 */
export const LookSignalSchema = z.strictObject({
  id: z.string().min(1),
  at: z.iso.datetime(),
  /** `relativeLuminance(after.ground) - relativeLuminance(before.ground)` */
  groundLuminanceDelta: z.number(),
  /** `after.type.scale - before.type.scale` */
  scaleDelta: z.number(),
});

export type LookSignal = z.infer<typeof LookSignalSchema>;

/** Builds the signal for a change from `before` to `after`, made at `at`. */
export function lookSignalFor(before: VisualGenome, after: VisualGenome, id: string, at: Date): LookSignal {
  return {
    id,
    at: at.toISOString(),
    groundLuminanceDelta: relativeLuminance(after.colors.ground) - relativeLuminance(before.colors.ground),
    scaleDelta: after.type.scale - before.type.scale,
  };
}
