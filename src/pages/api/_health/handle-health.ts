import { DEMO_PROFILE_ID } from "../../../core/store";
import type { Clock } from "../../../core/time/clock";
import { redact } from "../_ai/redact";
import type { ServerEnv } from "../_ai/server-env";
import { DEMO_DAILY_CEILING, isCacheOnly } from "../_guard/spend-guard";
import type { UsageStore } from "../_guard/usage-store";
import type { TypedError } from "../_birth/birth-answer";

export const REACHABILITY_TTL_MS = 60_000;

export type ModelStatus = "reachable" | "unreachable" | "not-checked";

export interface ModelHealth {
  name: string;
  status: ModelStatus;
}

/** A metadata lookup that generates no tokens (`models.retrieve`). Resolves true when the model exists. */
export type ModelLookup = (model: string) => Promise<boolean>;

/** Holds the last reachability result per model name, reused for 60 seconds. */
export class ReachabilityCache {
  private readonly entries = new Map<string, { at: number; status: ModelStatus }>();

  async check(model: string, lookup: ModelLookup, now: Date): Promise<ModelStatus> {
    const hit = this.entries.get(model);
    if (hit && now.getTime() - hit.at < REACHABILITY_TTL_MS) return hit.status;
    let status: ModelStatus;
    try {
      status = (await lookup(model)) ? "reachable" : "unreachable";
    } catch {
      status = "unreachable";
    }
    this.entries.set(model, { at: now.getTime(), status });
    return status;
  }
}

export interface HealthDeps {
  env: ServerEnv;
  clock: Clock;
  usage: UsageStore;
  lookup: ModelLookup;
  reachability: ReachabilityCache;
}

export interface HealthBody {
  primary: ModelHealth;
  fallback: ModelHealth;
  lastCallUsedFallback: boolean;
  cacheOnlyMode: boolean;
  apiKeyConfigured: boolean;
  aiRequestsToday: number;
  demoRequestsToday: number;
  demoDailyCeiling: number;
  demoCeilingReached: boolean;
  /** Both counts belong to the server instance that answered. */
  countsScope: "this-instance";
}

function respond(
  body: unknown,
  status: number,
  key: string,
  headers: Record<string, string> = {},
): Response {
  return new Response(redact(JSON.stringify(body), key), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });
}

/** GET /api/health, with every dependency injected. */
export async function handleHealth(request: Request, deps: HealthDeps): Promise<Response> {
  const { env, clock, usage, lookup, reachability } = deps;
  if (request.method !== "GET") {
    const error: TypedError = {
      code: "method_not_allowed",
      message: "Health is read with GET.",
    };
    return respond(error, 405, env.apiKey, { allow: "GET" });
  }

  const now = clock.now();
  const cacheOnlyMode = isCacheOnly(env, usage, now);

  let primaryStatus: ModelStatus = "not-checked";
  let fallbackStatus: ModelStatus = "not-checked";
  if (!cacheOnlyMode) {
    [primaryStatus, fallbackStatus] = await Promise.all([
      reachability.check(env.primaryModel, lookup, now),
      reachability.check(env.fallbackModel, lookup, now),
    ]);
  }

  const demoRequestsToday = usage.countProfileToday(DEMO_PROFILE_ID, now);
  const body: HealthBody = {
    primary: { name: env.primaryModel, status: primaryStatus },
    fallback: { name: env.fallbackModel, status: fallbackStatus },
    lastCallUsedFallback: usage.lastAnsweredByFallback(),
    cacheOnlyMode,
    apiKeyConfigured: env.apiKey.trim() !== "",
    aiRequestsToday: usage.countAiRequestsToday(now),
    demoRequestsToday,
    demoDailyCeiling: DEMO_DAILY_CEILING,
    demoCeilingReached: demoRequestsToday >= DEMO_DAILY_CEILING,
    countsScope: "this-instance",
  };
  return respond(body, 200, env.apiKey);
}
