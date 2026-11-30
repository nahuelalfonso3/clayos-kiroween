import type { Clock } from "../../../core/time/clock";
import type { Random } from "../../../core/time/random";
import { DEMO_PROFILE_ID } from "../../../core/store";
import type { AiProvider } from "../_ai/ai-provider";
import { readCapped, respond, typedError } from "../_ai/http";
import { logLine, type LogSink } from "../_ai/log";
import type { ServerEnv } from "../_ai/server-env";
import { INTERNAL_COLLECTIONS } from "../_birth/bindable";
import type { ErrorCode } from "../_birth/birth-answer";
import { checkModelBound } from "../_guard/spend-guard";
import type { UsageStore } from "../_guard/usage-store";
import { MutationAnswerSchema } from "./mutation-answer";
import { lookupMutationCache, type MutationCache } from "./mutation-cache";
import { runMutation } from "./mutation-pipeline";
import { MAX_MUTATION_BODY_BYTES, MutationRequestSchema, type MutationRequest } from "./mutation-request";
import { MUTATION_FIXED_PROMPT } from "./prompt";

export interface MutateHandlerDeps {
  env: ServerEnv;
  clock: Clock;
  random: Random;
  usage: UsageStore;
  ai: AiProvider;
  cache: MutationCache;
  log: LogSink;
  /** The caller's address, used only for the rate limit. */
  ip: string;
  fixedPrompt?: string;
}

const MESSAGES: Record<ErrorCode, string> = {
  method_not_allowed: "Mutations are requested with POST.",
  too_large: "That app is too big to send. Try a smaller one.",
  invalid_input: "I couldn't read that mutation request. Try again.",
  rate_limited: "Too many mutations from here for now. Try again in a little while.",
  daily_cap_reached:
    "That's today's mutations for this profile. The demo apps and the suggested apps can still mutate.",
  cache_only: "I'm resting my model for now. The demo apps and the suggested apps can still mutate.",
};

function mutateError(
  code: ErrorCode,
  status: number,
  key: string,
  headers: Record<string, string> = {},
): Response {
  return typedError(code, MESSAGES[code], status, key, headers);
}

/**
 * POST /api/mutate, with every dependency injected. Fixed order: method, size cap, strict
 * parse, Mutation_Cache (demo profile), Spend_Guard and Rate_Limiter, then the model.
 */
export async function handleMutate(request: Request, deps: MutateHandlerDeps): Promise<Response> {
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
        endpoint: "mutate",
        outcome,
        ...extra,
        durationMs: Math.max(0, deps.clock.now().getTime() - startedAt),
      },
      key,
    );
    return response;
  };

  if (request.method !== "POST") {
    return finish(mutateError("method_not_allowed", 405, key, { allow: "POST" }), "method_not_allowed");
  }

  const bytes = await readCapped(request, MAX_MUTATION_BODY_BYTES);
  if (bytes === null) return finish(mutateError("too_large", 413, key), "too_large");

  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return finish(mutateError("invalid_input", 400, key), "invalid_input");
  }
  const parsed = MutationRequestSchema.safeParse(json);
  if (!parsed.success) return finish(mutateError("invalid_input", 400, key), "invalid_input");
  const input: MutationRequest = parsed.data;

  const schema = input.collections.filter((c) => !INTERNAL_COLLECTIONS.includes(c.name));
  /** A cached proposal, re-checked against this request's genome, as a `cache` answer. */
  const cached = (): Response | null => {
    const hit = lookupMutationCache(deps.cache, input.genome, {
      schema,
      version: input.nextVersion,
      now: deps.clock.now(),
    });
    if (!hit) return null;
    const answer = MutationAnswerSchema.safeParse({
      kind: "mutated",
      proposal: hit.entry.proposal,
      candidate: hit.candidate,
      origin: "cache",
    });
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
    return finish(mutateError(code, decision.status, key, headers), code);
  }

  deps.usage.recordModelBound(input.profileId, deps.ip, now, "mutation");
  const result = await runMutation(
    {
      genome: input.genome,
      fitness: input.fitness,
      collections: input.collections,
      nextVersion: input.nextVersion,
    },
    {
      ai: deps.ai,
      clock: deps.clock,
      random: deps.random,
      cache: deps.cache,
      fixedPrompt: deps.fixedPrompt ?? MUTATION_FIXED_PROMPT,
      primaryModel: deps.env.primaryModel,
    },
  );
  if (result.failures.some((reason) => reason === "auth" || reason === "spend_limit")) {
    deps.usage.enterCacheOnlyUntilEndOfDay(deps.clock.now());
  }
  if (result.answer.kind === "none") {
    return finish(respond(result.answer, 200, key), "no_mutation");
  }
  const origin = result.answer.origin;
  if (origin === "model" || origin === "fallback-model") {
    deps.usage.setLastAnsweredByFallback(origin === "fallback-model");
  }
  return finish(respond(result.answer, 200, key), "answered", { origin });
}
