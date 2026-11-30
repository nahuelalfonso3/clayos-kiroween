import { DEMO_PROFILE_ID } from "../../../core/store";
import type { ServerEnv } from "../_ai/server-env";
import type { TypedError } from "../_birth/birth-answer";
import { checkRateLimit } from "./rate-limiter";
import type { UsageStore } from "./usage-store";

export const BIRTH_DAILY_CAP = 10;
export const MUTATION_DAILY_CAP = 20;
export const DEMO_DAILY_CEILING = 150;

export type GuardDecision =
  | { kind: "allow" }
  | { kind: "deny"; status: 429 | 503; error: TypedError; retryAfterSeconds?: number };

/** Cache_Only_Mode: no key, the env switch, or an auth/spend failure earlier today (UTC). */
export function isCacheOnly(
  env: Pick<ServerEnv, "apiKey" | "cacheOnly">,
  usage: UsageStore,
  now: Date,
): boolean {
  if (env.apiKey.trim() === "" || env.cacheOnly) return true;
  const until = usage.cacheOnlyUntil();
  return until !== null && now.getTime() < until.getTime();
}

const CACHE_ONLY: GuardDecision = {
  kind: "deny",
  status: 503,
  error: {
    code: "cache_only",
    message: "I'm resting my model for now. The suggestions still give birth.",
  },
};

/**
 * Decides whether an uncached birth may reach the model. Order: Cache_Only_Mode, the demo
 * ceiling or the profile's daily cap, then the per-IP rate limit. Read-only on the store.
 */
export function checkBirth(args: {
  profileId: string;
  ip: string;
  env: Pick<ServerEnv, "apiKey" | "cacheOnly">;
  usage: UsageStore;
  now: Date;
}): GuardDecision {
  const { profileId, ip, env, usage, now } = args;
  if (isCacheOnly(env, usage, now)) return CACHE_ONLY;

  const used = usage.countProfileToday(profileId, now);
  if (profileId === DEMO_PROFILE_ID) {
    // The ceiling only blocks uncached demo requests; Cache_Only_Mode itself is not entered.
    if (used >= DEMO_DAILY_CEILING) return CACHE_ONLY;
  } else if (used >= BIRTH_DAILY_CAP) {
    return {
      kind: "deny",
      status: 429,
      error: {
        code: "daily_cap_reached",
        message: "That's today's births for this profile. The suggestions still give birth.",
      },
    };
  }

  const limit = checkRateLimit(ip, now, usage);
  if (!limit.allowed) {
    return {
      kind: "deny",
      status: 429,
      retryAfterSeconds: limit.retryAfterSeconds,
      error: {
        code: "rate_limited",
        message: "Too many births from here for now. Try again in a little while.",
      },
    };
  }
  return { kind: "allow" };
}
