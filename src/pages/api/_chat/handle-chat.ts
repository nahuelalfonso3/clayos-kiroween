import type { Clock } from "../../../core/time/clock";
import type { AiProvider } from "../_ai/ai-provider";
import { readCapped, respond, typedError } from "../_ai/http";
import { logLine, type LogSink } from "../_ai/log";
import type { ServerEnv } from "../_ai/server-env";
import type { ErrorCode } from "../_birth/birth-answer";
import { checkModelBound } from "../_guard/spend-guard";
import type { UsageStore } from "../_guard/usage-store";
import {
  CHAT_OUTPUT_JSON_SCHEMA,
  ChatAnswerSchema,
  ChatRequestSchema,
  MAX_CHAT_BODY_BYTES,
} from "./chat-request";
import { CHAT_FIXED_PROMPT, buildChatContext } from "./prompt";

export const CHAT_TIMEOUT_MS = 20_000;
export const CHAT_MAX_TOKENS = 700;

export interface ChatHandlerDeps {
  env: ServerEnv;
  clock: Clock;
  usage: UsageStore;
  ai: AiProvider;
  log: LogSink;
  /** The caller's address, used only for the rate limit. */
  ip: string;
  fixedPrompt?: string;
}

const CANT_TALK = "I can't talk right now. Try again in a moment.";

const MESSAGES: Record<ErrorCode, string> = {
  method_not_allowed: "Chat uses POST.",
  too_large: "That conversation is too big to send. Try a shorter message.",
  invalid_input: "I couldn't read that message. Try again.",
  rate_limited: "Too many messages from here for now. Try again in a little while.",
  daily_cap_reached: "That's today's conversations for this profile. Asking for apps still works.",
  cache_only: CANT_TALK,
};

function chatError(
  code: ErrorCode,
  status: number,
  key: string,
  headers: Record<string, string> = {},
): Response {
  return typedError(code, MESSAGES[code], status, key, headers);
}

/**
 * POST /api/chat, with every dependency injected. Order: method, size cap, strict parse,
 * Spend_Guard and Rate_Limiter, then the model. A chat counts as a `mutation` in the
 * Usage_Store. Message content is never logged, only its length.
 */
export async function handleChat(request: Request, deps: ChatHandlerDeps): Promise<Response> {
  const key = deps.env.apiKey;
  const startedAt = deps.clock.now().getTime();
  const finish = (response: Response, outcome: string, bytes?: number): Response => {
    logLine(
      deps.log,
      {
        endpoint: "chat",
        outcome,
        ...(bytes !== undefined ? { bytes } : {}),
        durationMs: Math.max(0, deps.clock.now().getTime() - startedAt),
      },
      key,
    );
    return response;
  };

  if (request.method !== "POST") {
    return finish(chatError("method_not_allowed", 405, key, { allow: "POST" }), "method_not_allowed");
  }

  const bytes = await readCapped(request, MAX_CHAT_BODY_BYTES);
  if (bytes === null) return finish(chatError("too_large", 413, key), "too_large");

  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return finish(chatError("invalid_input", 400, key), "invalid_input");
  }
  const parsed = ChatRequestSchema.safeParse(json);
  if (!parsed.success) return finish(chatError("invalid_input", 400, key), "invalid_input");
  const input = parsed.data;
  const length = input.messages.reduce((sum, m) => sum + m.content.length, 0);

  const now = deps.clock.now();
  const decision = checkModelBound({
    kind: "mutation",
    profileId: input.profileId,
    ip: deps.ip,
    env: deps.env,
    usage: deps.usage,
    now,
  });
  if (decision.kind === "deny") {
    const code = decision.error.code;
    const headers: Record<string, string> =
      decision.retryAfterSeconds !== undefined
        ? { "retry-after": String(decision.retryAfterSeconds) }
        : {};
    return finish(chatError(code, decision.status, key, headers), code, length);
  }

  deps.usage.recordModelBound(input.profileId, deps.ip, now, "mutation");
  let result;
  try {
    result = await deps.ai.complete({
      fixedPrompt: deps.fixedPrompt ?? CHAT_FIXED_PROMPT,
      requestContext: buildChatContext(input),
      jsonSchema: CHAT_OUTPUT_JSON_SCHEMA as unknown as Record<string, unknown>,
      maxTokens: CHAT_MAX_TOKENS,
      timeoutMs: CHAT_TIMEOUT_MS,
    });
  } catch {
    return finish(chatError("cache_only", 503, key), "model_unavailable", length);
  }

  if (result.kind === "failure") {
    if (result.reason === "auth" || result.reason === "spend_limit") {
      deps.usage.enterCacheOnlyUntilEndOfDay(deps.clock.now());
    }
    return finish(chatError("cache_only", 503, key), "model_unavailable", length);
  }

  let answer;
  try {
    answer = ChatAnswerSchema.safeParse(JSON.parse(result.answer.text));
  } catch {
    answer = null;
  }
  if (!answer || !answer.success) {
    return finish(chatError("cache_only", 503, key), "model_unavailable", length);
  }
  deps.usage.setLastAnsweredByFallback(
    deps.env.primaryModel !== undefined && result.answer.model !== deps.env.primaryModel,
  );
  return finish(respond(answer.data, 200, key), "answered", length);
}
