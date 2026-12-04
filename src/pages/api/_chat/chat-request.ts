import { z } from "zod";
import { ProfileId } from "../_birth/birth-request";

/** Largest accepted request body, in bytes (Size_Cap). */
export const MAX_CHAT_BODY_BYTES = 16384;

export const ChatMessageSchema = z.strictObject({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(1000),
});

export const ChatRequestSchema = z
  .strictObject({
    profileId: ProfileId,
    lang: z.enum(["en", "es"]),
    messages: z.array(ChatMessageSchema).min(1).max(8),
  })
  .refine((value) => value.messages[value.messages.length - 1]?.role === "user", {
    message: "the last message must be from the user",
    path: ["messages"],
  });

export type ChatRequest = z.infer<typeof ChatRequestSchema>;

export const ChatAnswerSchema = z.strictObject({
  reply: z.string().min(1),
  suggestApp: z.boolean(),
});
export type ChatAnswer = z.infer<typeof ChatAnswerSchema>;

/** The model's structured output: the reply and whether it suggests making an app. */
export const CHAT_OUTPUT_JSON_SCHEMA = {
  type: "object",
  properties: {
    reply: { type: "string" },
    suggestApp: { type: "boolean" },
  },
  required: ["reply", "suggestApp"],
  additionalProperties: false,
} as const;
