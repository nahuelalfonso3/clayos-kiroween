import type { UiLanguage } from "../i18n";
import { TypedErrorSchema, type TypedError } from "../pages/api/_birth/birth-answer";
import { ChatAnswerSchema, type ChatAnswer } from "../pages/api/_chat/chat-request";
import type { FailedCall } from "./birth-client";

export const CHAT_CLIENT_TIMEOUT_MS = 30_000;

export interface ChatTurn {
  readonly role: "user" | "assistant";
  readonly content: string;
}

export interface ChatClient {
  requestChat(input: {
    profileId: string;
    lang: UiLanguage;
    messages: readonly ChatTurn[];
  }): Promise<ChatAnswer | TypedError | FailedCall>;
}

export interface ChatClientDeps {
  fetch: typeof fetch;
}

/** Calls POST /api/chat only. There is no cache for conversations: failures come back as typed errors. */
export function createChatClient(deps: ChatClientDeps): ChatClient {
  return {
    async requestChat(input) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), CHAT_CLIENT_TIMEOUT_MS);
      try {
        const response = await deps.fetch("/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ profileId: input.profileId, lang: input.lang, messages: input.messages }),
          signal: controller.signal,
        });
        const body: unknown = await response.json();
        if (response.status === 200) {
          const answer = ChatAnswerSchema.safeParse(body);
          return answer.success ? answer.data : { kind: "failed" };
        }
        const error = TypedErrorSchema.safeParse(body);
        return error.success ? error.data : { kind: "failed" };
      } catch {
        return { kind: "failed" };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/** True when the call produced a reply. */
export function isChatAnswer(value: ChatAnswer | TypedError | FailedCall): value is ChatAnswer {
  return "reply" in value;
}
