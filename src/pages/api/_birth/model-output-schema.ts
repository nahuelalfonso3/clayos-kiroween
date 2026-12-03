import { z } from "zod";
import { CollectionSchemaSchema } from "../../../core/store";
import { ACCENT_TOKENS, KIT_TYPES } from "../../../core/genome";

export const APP_TYPES = ["tracker", "log", "timer", "clock", "checklist", "planner", "digest"] as const;
export type AppType = (typeof APP_TYPES)[number];

/**
 * A genome block as the model writes it. `custom` is absent from the enum, so it can't be proposed.
 * `propsJson` is the block's `props` object serialized as JSON text: structured output rejects
 * recursive schemas, and an open record becomes an empty object once transformed. The pipeline
 * parses it with `JSON.parse` and validates the result when it builds the genome.
 */
const ModelBlock = z.strictObject({
  id: z.string(),
  type: z.enum(KIT_TYPES),
  propsJson: z.string(),
  reads: z.string().exactOptional(),
  writes: z.string().exactOptional(),
});

const ModelCollection = CollectionSchemaSchema;

const ModelEnd = z.strictObject({ when: z.string(), message: z.string() });

const builtShape = {
  /** The Birth_Template the model drew from. Optional: templates are examples, not a mold. */
  template: z.enum(APP_TYPES).exactOptional(),
  /** App accent: a Visual DNA palette token, never a raw color. */
  accent: z.enum(ACCENT_TOKENS).exactOptional(),
  species: z.string(),
  purpose: z.string(),
  blocks: z.array(ModelBlock).min(1).max(12),
  end: ModelEnd.exactOptional(),
  newCollection: ModelCollection.exactOptional(),
};

/**
 * What the model returns for a birth. Length limits and one-line rules are enforced
 * on the built Birth_Answer, not here, because the API drops minLength/maxLength.
 */
export const ModelOutputSchema = z.discriminatedUnion("classification", [
  z.strictObject({ classification: z.literal("buildable"), ...builtShape }),
  z.strictObject({
    classification: z.literal("partly buildable"),
    ...builtShape,
    missing: z.string(),
  }),
  z.strictObject({
    classification: z.literal("not yet"),
    explanation: z.string(),
    needs: z.string(),
    closest: z.string(),
  }),
]);
export type ModelOutput = z.infer<typeof ModelOutputSchema>;

/** Derived once at build time so the schema, and with it the prompt cache, never changes per request. */
export const MODEL_OUTPUT_JSON_SCHEMA = z.toJSONSchema(ModelOutputSchema);
