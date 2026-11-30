import { z } from "zod";
import { MutationProposalSchema } from "../../../core/evolution/proposal";
import { AppGenomeSchema } from "../../../core/genome";

export const MutatedAnswerSchema = z.strictObject({
  kind: z.literal("mutated"),
  proposal: MutationProposalSchema,
  candidate: AppGenomeSchema,
  origin: z.enum(["model", "fallback-model", "cache"]),
});
export type MutatedAnswer = z.infer<typeof MutatedAnswerSchema>;

export const NoMutationAnswerSchema = z.strictObject({ kind: z.literal("none") });
export type NoMutationAnswer = z.infer<typeof NoMutationAnswerSchema>;

export const MutationAnswerSchema = z.discriminatedUnion("kind", [
  MutatedAnswerSchema,
  NoMutationAnswerSchema,
]);
export type MutationAnswer = z.infer<typeof MutationAnswerSchema>;
