import { z } from "zod";
import { GENE_PATHS } from "../../../core/visual/genes";
import { VisualModelOutputSchema, type VisualModelOutput } from "../../../core/visual/gene-changes";

/**
 * What the model returns for a visual request. `path` is a plain string so a made-up path
 * reaches `toModelOutput` and becomes a repair reason, not a provider-side schema error.
 */
export const VisualWireOutputSchema = z.strictObject({
  changes: z.array(z.strictObject({ path: z.string(), value: z.union([z.string(), z.number()]) })),
  name: z.string(),
  reason: z.string(),
});

export type VisualWireOutput = z.infer<typeof VisualWireOutputSchema>;

/** Derived once at module load so the schema, and with it the prompt cache, never changes per request. */
export const VISUAL_OUTPUT_JSON_SCHEMA = z.toJSONSchema(VisualWireOutputSchema);

const GENE_PATH_SET: ReadonlySet<string> = new Set(GENE_PATHS);

/** Turns the wire form into a `VisualModelOutput`, or lists every problem found. */
export function toModelOutput(
  wire: VisualWireOutput,
): { ok: true; output: VisualModelOutput } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  wire.changes.forEach((change) => {
    if (!GENE_PATH_SET.has(change.path)) errors.push(`${change.path} is not a gene`);
  });

  const parsed = VisualModelOutputSchema.safeParse(wire);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      // An unknown path is already reported by name above.
      if (issue.path[0] === "changes" && issue.path[2] === "path") continue;
      const where = issue.path.length === 0 ? "(root)" : issue.path.join(".");
      errors.push(`${where}: ${issue.message}`);
    }
  }
  if (errors.length > 0 || !parsed.success) return { ok: false, errors };
  return { ok: true, output: parsed.data };
}
