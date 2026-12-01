import type { Clock } from "../../../core/time/clock";
import type { Random } from "../../../core/time/random";
import { DEMO_PROFILE_ID } from "../../../core/store";
import type { AiProvider } from "../_ai/ai-provider";
import { readCapped, respond, typedError } from "../_ai/http";
import { logLine, type LogSink } from "../_ai/log";
import type { ServerEnv } from "../_ai/server-env";
import type { ErrorCode } from "../_birth/birth-answer";
import { checkModelBound } from "../_guard/spend-guard";
import type { UsageStore } from "../_guard/usage-store";
import { VisualAnswerSchema } from "./visual-answer";
import { lookupVisualCache, type VisualCache } from "./visual-cache";
import { SHIPPED_GENERATION_IDS, runVisual } from "./visual-pipeline";
import { VISUAL_FIXED_PROMPT } from "./prompt";
import { MAX_VISUAL_BODY_BYTES, VisualRequestSchema, type VisualRequest } from "./visual-request";

export interface VisualHandlerDeps {
  env: ServerEnv;
  clock: Clock;
  random: Random;
  usage: UsageStore;
  ai: AiProvider;
  cache: VisualCache;
  log: LogSink;
  /** The caller's address, used only for the rate limit. */
  ip: string;
  fixedPrompt?: string;
}

const MESSAGES: Record<ErrorCode, string> = {
  method_not_allowed: "Visual changes are requested with POST.",
  too_large: "That look is too big to send. Try a smaller one.",
  invalid_input: "I couldn't read that visual request. Try again.",
  rate_limited: "Too many visual requests from here for now. Try again in a little while.",
  daily_cap_reached:
    "That's today's visual changes for this profile. Picking a generation and editing genes by hand still work.",
  cache_only:
    "I'm resting my model for now. Picking a generation and editing genes by hand still work.",
};

function visualError(
  code: ErrorCode,
  status: number,
  key: string,
  headers: Record<string, string> = {},
): Response {
  return typedError(code, MESSAGES[code], status, key, headers);
}

/**
 * POST /api/visual, with every dependency injected. Fixed order: method, size cap, strict
 * parse, Visual_Cache (demo profile), Spend_Guard and Rate_Limiter, then the model.
 * A visual change counts as a `mutation` in the Usage_Store.
 */
export async function handleVisual(request: Request, deps: VisualHandlerDeps): Promise<Response> {
  const key = deps.env.apiKey;
  const startedAt = deps.clock.now().getTime();
  const finish = (
    response: Response,
    outcome: string,
    extra: { origin?: "model" | "fallback-model" | "cache" } = {},
  ): Response => {
    logLine(
      deps.log,
      {
        endpoint: "visual",
        outcome,
        ...extra,
        durationMs: Math.max(0, deps.clock.now().getTime() - startedAt),
      },
      key,
    );
    return response;
  };

  if (request.method !== "POST") {
    return finish(visualError("method_not_allowed", 405, key, { allow: "POST" }), "method_not_allowed");
  }

  const bytes = await readCapped(request, MAX_VISUAL_BODY_BYTES);
  if (bytes === null) return finish(visualError("too_large", 413, key), "too_large");

  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return finish(visualError("invalid_input", 400, key), "invalid_input");
  }
  const parsed = VisualRequestSchema.safeParse(json);
  if (!parsed.success) return finish(visualError("invalid_input", 400, key), "invalid_input");
  const input: VisualRequest = parsed.data;

  /** A cached answer, checked against this request's genome, or null. */
  const cached = (): Response | null => {
    const hit = lookupVisualCache(deps.cache, input.request, input.genome, SHIPPED_GENERATION_IDS);
    if (!hit) return null;
    const answer = VisualAnswerSchema.safeParse(
      hit.result.kind === "accepted"
        ? {
            kind: "mutated",
            candidate: hit.result.genome,
            changes: hit.entry.changes,
            name: hit.entry.name,
            reason: hit.entry.reason,
            origin: "cache",
          }
        : { kind: "rejected", reason: hit.result.reason },
    );
    return answer.success
      ? finish(respond(answer.data, 200, key), "answered", { origin: "cache" })
      : null;
  };

  // The demo profile answers from the cache first: no model, no rate limit, no counter.
  if (input.profileId === DEMO_PROFILE_ID) {
    const hit = cached();
    if (hit) return hit;
  }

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
    if (
      input.profileId !== DEMO_PROFILE_ID &&
      (code === "cache_only" || code === "daily_cap_reached")
    ) {
      const hit = cached();
      if (hit) return hit;
    }
    const headers: Record<string, string> =
      decision.retryAfterSeconds !== undefined
        ? { "retry-after": String(decision.retryAfterSeconds) }
        : {};
    return finish(visualError(code, decision.status, key, headers), code);
  }

  deps.usage.recordModelBound(input.profileId, deps.ip, now, "mutation");
  const result = await runVisual(
    { genome: input.genome, request: input.request },
    {
      ai: deps.ai,
      clock: deps.clock,
      random: deps.random,
      cache: deps.cache,
      fixedPrompt: deps.fixedPrompt ?? VISUAL_FIXED_PROMPT,
      primaryModel: deps.env.primaryModel,
    },
  );
  if (result.failures.some((reason) => reason === "auth" || reason === "spend_limit")) {
    deps.usage.enterCacheOnlyUntilEndOfDay(deps.clock.now());
  }
  if (result.answer.kind === "rejected") {
    return finish(respond(result.answer, 200, key), "rejected");
  }
  const origin = result.answer.origin;
  if (origin === "model" || origin === "fallback-model") {
    deps.usage.setLastAnsweredByFallback(origin === "fallback-model");
  }
  return finish(respond(result.answer, 200, key), "answered", { origin });
}
