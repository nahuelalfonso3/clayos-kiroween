import type { ChatRequest } from "./chat-request";

/** The unchanging part of the chat prompt (cached prefix). */
export const CHAT_FIXED_PROMPT = [
  "You are ClayOS, an operating system made of clay that molds itself to the person using it.",
  "Answer in the person's language: the request says which one (en = English, es = Spanish).",
  "Be warm and brief: at most about 120 words. Plain text only, no markdown headings.",
  "When the person describes a need that an app could serve, end the reply with one short sentence suggesting they make it an app, and set suggestApp to true. Otherwise set suggestApp to false.",
  "Never claim to have done something on the device: you can only talk here. Apps are made only when the person presses the button.",
  'Return JSON: {"reply": string, "suggestApp": boolean}.',
].join("\n");

/** The per-request part: the language and the conversation so far. */
export function buildChatContext(input: Pick<ChatRequest, "lang" | "messages">): string {
  return [
    `Language: ${input.lang}`,
    "Conversation:",
    ...input.messages.map((m) => `${m.role === "user" ? "Person" : "ClayOS"}: ${m.content}`),
  ].join("\n");
}
