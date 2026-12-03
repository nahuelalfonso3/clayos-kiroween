import { z } from "zod";
import { oneSentence, shortName } from "../evolution/text-rules";
import { GENE_PATHS, type GenePath } from "./genes";
import type { VisualGenome } from "./schema";
import { DEFAULT_WALLPAPER } from "./wallpaper";

/** One proposed change to one gene. The value is checked later, by the acceptance gate. */
export const GeneChangeSchema = z
  .object({
    path: z.enum(GENE_PATHS),
    value: z.union([z.string(), z.number()]),
  })
  .strict();

export type GeneChange = z.infer<typeof GeneChangeSchema>;

/** What the model returns for a visual request: 1 to 20 changes, a name and a reason. */
export const VisualModelOutputSchema = z
  .object({
    changes: z
      .array(GeneChangeSchema)
      .min(1)
      .max(20)
      .refine((changes) => new Set(changes.map((c) => c.path)).size === changes.length, {
        message: "Gene paths must be unique",
      }),
    name: shortName(24),
    reason: oneSentence(200),
  })
  .strict();

export type VisualModelOutput = z.infer<typeof VisualModelOutputSchema>;

/**
 * Returns a deep copy of `current` with each change written at its Gene_Path.
 * The result is typed `unknown` because nothing is validated here: a color gene
 * may hold a number. The acceptance gate validates.
 */
export function applyGeneChanges(
  current: VisualGenome,
  changes: readonly { path: GenePath; value: string | number }[],
): unknown {
  const copy = structuredClone(current) as unknown as Record<string, Record<string, unknown>>;
  for (const change of changes) {
    const [group, key] = change.path.split(".") as [string, string];
    if (group === "wallpaper" && !copy.wallpaper) copy.wallpaper = { ...DEFAULT_WALLPAPER };
    const target = copy[group];
    if (target) target[key] = change.value;
  }
  return copy;
}
