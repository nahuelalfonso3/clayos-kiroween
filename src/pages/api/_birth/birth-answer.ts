import { z } from "zod";
import { AppGenomeSchema } from "../../../core/genome";
import { CollectionSchemaSchema } from "../../../core/store";

export const CLASSIFICATIONS = ["buildable", "partly buildable", "not yet"] as const;
export type Classification = (typeof CLASSIFICATIONS)[number];

export const ANSWER_ORIGINS = ["model", "fallback-model", "cache", "fallback-template"] as const;
export type AnswerOrigin = (typeof ANSWER_ORIGINS)[number];

export const ERROR_CODES = [
  "method_not_allowed",
  "too_large",
  "invalid_input",
  "rate_limited",
  "daily_cap_reached",
  "cache_only",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const SENTENCE_MAX = 200;
export const CLOSEST_REQUEST_MAX = 120;

/** One non-empty line with no line break, at most `max` characters. */
function line(max: number) {
  return z
    .string()
    .min(1)
    .max(max)
    .refine((value) => !/[\r\n\u2028\u2029]/.test(value), "must be one line");
}

const Sentence = line(SENTENCE_MAX);

/** A Typed_Error body: a code from the fixed list and a friendly message. */
export const TypedErrorSchema = z.strictObject({
  code: z.enum(ERROR_CODES),
  message: z.string().min(1),
});
export type TypedError = z.infer<typeof TypedErrorSchema>;

export const BornAnswerSchema = z
  .strictObject({
    classification: z.enum(["buildable", "partly buildable"]),
    genome: AppGenomeSchema,
    newCollection: CollectionSchemaSchema.exactOptional(),
    missing: Sentence.exactOptional(),
    origin: z.enum(ANSWER_ORIGINS),
  })
  .superRefine((answer, ctx) => {
    const partly = answer.classification === "partly buildable";
    if (partly && answer.missing === undefined) {
      ctx.addIssue({ code: "custom", path: ["missing"], message: "required when partly buildable" });
    }
    if (!partly && answer.missing !== undefined) {
      ctx.addIssue({ code: "custom", path: ["missing"], message: "only allowed when partly buildable" });
    }
  });
export type BornAnswer = z.infer<typeof BornAnswerSchema>;

export const NotYetAnswerSchema = z.strictObject({
  classification: z.literal("not yet"),
  explanation: Sentence,
  needs: Sentence,
  closest: line(CLOSEST_REQUEST_MAX),
  origin: z.enum(ANSWER_ORIGINS).refine((origin) => origin !== "fallback-template", {
    message: "a not-yet answer never comes from a fallback template",
  }),
});
export type NotYetAnswer = z.infer<typeof NotYetAnswerSchema>;

/** Both answer shapes. The two object schemas are tried in turn (no shared discriminator literal). */
export const BirthAnswerSchema = z.union([BornAnswerSchema, NotYetAnswerSchema]);
export type BirthAnswer = z.infer<typeof BirthAnswerSchema>;
