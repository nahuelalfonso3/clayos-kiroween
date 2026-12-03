import { HOUR_MS, type UsageStore } from "./usage-store";

/** Model_Bound_Requests allowed per IP per rolling hour. */
export const IP_HOURLY_LIMIT = 20;

export type RateLimitDecision =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

/** Reads the Usage_Store; recording happens in `recordModelBound`, only when the model is called. */
export function checkRateLimit(
  ip: string,
  now: Date,
  usage: UsageStore,
  limit: number = IP_HOURLY_LIMIT,
): RateLimitDecision {
  if (usage.countIpInLastHour(ip, now) < limit) return { allowed: true };
  const oldest = usage.oldestIpInLastHour(ip, now);
  const freesAt = (oldest ? oldest.getTime() : now.getTime()) + HOUR_MS;
  const seconds = Math.ceil((freesAt - now.getTime()) / 1000);
  return { allowed: false, retryAfterSeconds: Math.max(1, seconds) };
}
