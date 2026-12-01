import { z } from "zod";
import { VisualModelOutputSchema } from "../../../core/visual/gene-changes";
import { GENE_PATHS } from "../../../core/visual/genes";
import { VisualGenomeSchema } from "../../../core/visual/schema";

/** Mirrors `RejectionReason` of `core/visual/acceptance.ts`. */
export const RejectionReasonSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("invalid"),
    fields: z.array(z.strictObject({ path: z.string(), message: z.string() })),
  }),
  z.strictObject({ kind: z.literal("locked"), paths: z.array(z.string()) }),
  z.strictObject({ kind: z.literal("bounds"), paths: z.array(z.enum(GENE_PATHS)) }),
  z.strictObject({
    kind: z.literal("contrast"),
    failing: z.array(
      z.strictObject({ pair: z.tuple([z.string(), z.string()]), ratio: z.number() }),
    ),
  }),
  z.strictObject({ kind: z.literal("no-change") }),
]);

export const VisualMutatedAnswerSchema = z.strictObject({
  kind: z.literal("mutated"),
  candidate: VisualGenomeSchema,
  changes: VisualModelOutputSchema.shape.changes,
  name: VisualModelOutputSchema.shape.name,
  reason: VisualModelOutputSchema.shape.reason,
  origin: z.enum(["model", "fallback-model", "cache"]),
});
export type VisualMutatedAnswer = z.infer<typeof VisualMutatedAnswerSchema>;

export const VisualRejectedAnswerSchema = z.strictObject({
  kind: z.literal("rejected"),
  reason: z.union([RejectionReasonSchema, z.strictObject({ kind: z.literal("no-answer") })]),
});
export type VisualRejectedAnswer = z.infer<typeof VisualRejectedAnswerSchema>;

export const VisualAnswerSchema = z.discriminatedUnion("kind", [
  VisualMutatedAnswerSchema,
  VisualRejectedAnswerSchema,
]);
export type VisualAnswer = z.infer<typeof VisualAnswerSchema>;
