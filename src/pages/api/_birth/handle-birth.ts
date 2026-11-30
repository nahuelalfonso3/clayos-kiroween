import type { Clock } from "../../../core/time/clock";
import type { Random } from "../../../core/time/random";
import type { AiProvider } from "../_ai/ai-provider";
import { logLine, type LogSink } from "../_ai/log";
import { redact } from "../_ai/redact";
import type { ServerEnv } from "../_ai/server-env";
import { checkBirth } from "../_guard/spend-guard";
import type { UsageStore } from "../_guard/usage-store";
import {
  BirthAnswerSchema,
  type BirthAnswer,
  type ErrorCode,
  type TypedError,
} from "./birth-answer";
import { runBirth } from "./birth-pipeline";
import { BirthRequestSchema, MAX_BODY_BYTES } from "./birth-request";
import { FIXED_PROMPT } from "./prompt";
import { lookupCache, type ResponseCache } from "./response-cache";
import { stamp } from "./stamping";

export interface BirthHandlerDeps {
  env: ServerEnv;
  clock: Clock;
  random: Random;
  usage: UsageStore;
  ai: AiProvider;
  cache: ResponseCache;
  log: LogSink;
  /** The caller's address, used only for the rate limit. */
  ip: string;
  fixedPrompt?: string;
}

const MESSAGES: Record<ErrorCode, string> = {
  method_not_allowed: "Births are requested with POST.",
  too_large: "That request is too big. Try a shorter one.",
  invalid_input: "I couldn't read that request. Try asking again in a sentence.",
  rate_limited: "Too many births from here for now. Try again in a little while.",
  daily_cap_reached: "That's today's births for this profile. The suggestions still give birth.",
  cache_only: "I'm resting my model for now. The suggestions still give birth.",
};

/** The one place a response body is made: JSON passed through `redact`. */
function respond(
  body: unknown,
  status: number,
  key: string,
  headers: Record<string, string> = {},
): Response {
  return new Response(redact(JSON.stringify(body), key), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

function typedError(
  code: ErrorCode,
  status: number,
  key: string,
  headers: Record<string, string> = {},
): Response {
  const error: TypedError = { code, message: MESSAGES[code] };
  return respond(error, status, key, headers);
}

/** Reads at most `MAX_BODY_BYTES` bytes. Returns null when the body is larger. */
async function readCapped(request: Request): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null;
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * POST /api/birth, with every dependency injected. Fixed order: method, size cap, strict
 * parse, Response_Cache, Spend_Guard and Rate_Limiter, then the model.
 */
export async function handleBirth(request: Request, deps: BirthHandlerDeps): Promise<Response> {
  const key = deps.env.apiKey;
  const startedAt = deps.clock.now().getTime();
  const finish = (
    response: Response,
    outcome: string,
    extra: { origin?: BirthAnswer["origin"] } = {},
  ): Response => {
    logLine(
      deps.log,
      {
        endpoint: "birth",
        outcome,
        ...extra,
        durationMs: Math.max(0, deps.clock.now().getTime() - startedAt),
      },
      key,
    );
    return response;
  };

  if (request.method !== "POST") {
    return finish(typedError("method_not_allowed", 405, key, { allow: "POST" }), "method_not_allowed");
  }

  const bytes = await readCapped(request);
  if (bytes === null) return finish(typedError("too_large", 413, key), "too_large");

  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return finish(typedError("invalid_input", 400, key), "invalid_input");
  }
  const parsed = BirthRequestSchema.safeParse(json);
  if (!parsed.success) return finish(typedError("invalid_input", 400, key), "invalid_input");
  const input = parsed.data;

  // A cache hit answers for any profile, before anything that could reach the model.
  const hit = lookupCache(deps.cache, input.text);
  if (hit) {
    const genome = stamp(hit.answer.genome, { request: input.text, now: deps.clock.now() });
    const answer = BirthAnswerSchema.safeParse({ ...hit.answer, genome, origin: "cache" });
    if (answer.success) return finish(respond(answer.data, 200, key), "answered", { origin: "cache" });
  }

  const now = deps.clock.now();
  const decision = checkBirth({
    profileId: input.profileId,
    ip: deps.ip,
    env: deps.env,
    usage: deps.usage,
    now,
  });
  if (decision.kind === "deny") {
    const headers: Record<string, string> =
      decision.retryAfterSeconds !== undefined
        ? { "retry-after": String(decision.retryAfterSeconds) }
        : {};
    return finish(
      typedError(decision.error.code, decision.status, key, headers),
      decision.error.code,
    );
  }

  deps.usage.recordModelBound(input.profileId, deps.ip, now);
  const result = await runBirth(
    { text: input.text, schema: input.collections },
    {
      ai: deps.ai,
      clock: deps.clock,
      random: deps.random,
      cache: deps.cache,
      fixedPrompt: deps.fixedPrompt ?? FIXED_PROMPT,
      primaryModel: deps.env.primaryModel,
    },
  );
  if (result.failures.some((reason) => reason === "auth" || reason === "spend_limit")) {
    deps.usage.enterCacheOnlyUntilEndOfDay(deps.clock.now());
  }
  const origin = result.answer.origin;
  if (origin === "model" || origin === "fallback-model") {
    deps.usage.setLastAnsweredByFallback(origin === "fallback-model");
  }
  return finish(respond(result.answer, 200, key), "answered", { origin });
}
