export const HOUR_MS = 3_600_000;

export type ModelBoundKind = "birth" | "mutation" | "piece";

/**
 * Counts of Model_Bound_Requests. Every method takes `now`; nothing here reads the wall clock.
 * Counts are per server instance (no shared service).
 */
export interface UsageStore {
  /** Rolling-hour per-IP count (Rate_Limiter). */
  countIpInLastHour(ip: string, now: Date): number;
  /** The oldest request of `ip` still inside the rolling hour, or null. */
  oldestIpInLastHour(ip: string, now: Date): Date | null;
  recordIp(ip: string, now: Date): void;
  /** Per-UTC-day counts by profile id; `kind` omitted returns the total of every kind; the demo profile uses `DEMO_PROFILE_ID`. */
  countProfileToday(profileId: string, now: Date, kind?: ModelBoundKind): number;
  recordProfile(profileId: string, now: Date, kind?: ModelBoundKind): void;
  /** AI_Requests_Today across every profile. */
  countAiRequestsToday(now: Date): number;
  /** Bumps the IP, profile and AI_Requests_Today counters together. Call only when the AiProvider is called. */
  recordModelBound(profileId: string, ip: string, now: Date, kind?: ModelBoundKind): void;
  /** Cache_Only_Mode after an auth or spend-limit failure; null when not set. */
  cacheOnlyUntil(): Date | null;
  enterCacheOnlyUntilEndOfDay(now: Date): void;
  /** Whether the last model call of this instance was answered by the Fallback_Model. */
  lastAnsweredByFallback(): boolean;
  setLastAnsweredByFallback(value: boolean): void;
}

/** The UTC day of an instant, as `YYYY-MM-DD`. */
export function utcDayKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** The first instant of the next UTC day. */
export function endOfUtcDay(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  );
}

export class InMemoryUsageStore implements UsageStore {
  private readonly ipHits = new Map<string, number[]>();
  private readonly profileDays = new Map<string, number>();
  private readonly kindDays: Record<ModelBoundKind, Map<string, number>> = {
    birth: new Map(),
    mutation: new Map(),
    piece: new Map(),
  };
  private readonly aiDays = new Map<string, number>();
  private cacheOnly: Date | null = null;
  private fallbackUsed = false;

  private recentIp(ip: string, now: Date): number[] {
    const since = now.getTime() - HOUR_MS;
    const kept = (this.ipHits.get(ip) ?? []).filter((t) => t > since);
    if (kept.length === 0) this.ipHits.delete(ip);
    else this.ipHits.set(ip, kept);
    return kept;
  }

  countIpInLastHour(ip: string, now: Date): number {
    return this.recentIp(ip, now).length;
  }

  oldestIpInLastHour(ip: string, now: Date): Date | null {
    const hits = this.recentIp(ip, now);
    return hits.length === 0 ? null : new Date(Math.min(...hits));
  }

  recordIp(ip: string, now: Date): void {
    const hits = this.recentIp(ip, now);
    hits.push(now.getTime());
    this.ipHits.set(ip, hits);
  }

  private profileKey(profileId: string, now: Date): string {
    return `${utcDayKey(now)}|${profileId}`;
  }

  countProfileToday(profileId: string, now: Date, kind?: ModelBoundKind): number {
    const key = this.profileKey(profileId, now);
    const map = kind === undefined ? this.profileDays : this.kindDays[kind];
    return map.get(key) ?? 0;
  }

  recordProfile(profileId: string, now: Date, kind: ModelBoundKind = "birth"): void {
    this.pruneOldDays(now);
    const key = this.profileKey(profileId, now);
    this.profileDays.set(key, (this.profileDays.get(key) ?? 0) + 1);
    this.kindDays[kind].set(key, (this.kindDays[kind].get(key) ?? 0) + 1);
  }

  countAiRequestsToday(now: Date): number {
    return this.aiDays.get(utcDayKey(now)) ?? 0;
  }

  recordModelBound(profileId: string, ip: string, now: Date, kind: ModelBoundKind = "birth"): void {
    this.recordIp(ip, now);
    this.recordProfile(profileId, now, kind);
    const day = utcDayKey(now);
    this.aiDays.set(day, (this.aiDays.get(day) ?? 0) + 1);
  }

  cacheOnlyUntil(): Date | null {
    return this.cacheOnly;
  }

  enterCacheOnlyUntilEndOfDay(now: Date): void {
    this.cacheOnly = endOfUtcDay(now);
  }

  lastAnsweredByFallback(): boolean {
    return this.fallbackUsed;
  }

  setLastAnsweredByFallback(value: boolean): void {
    this.fallbackUsed = value;
  }

  /** Drops day counters that are not today's, so the maps stay small. */
  private pruneOldDays(now: Date): void {
    const today = utcDayKey(now);
    for (const key of [...this.profileDays.keys()]) {
      if (!key.startsWith(`${today}|`)) this.profileDays.delete(key);
    }
    for (const map of Object.values(this.kindDays)) {
      for (const key of [...map.keys()]) {
        if (!key.startsWith(`${today}|`)) map.delete(key);
      }
    }
    for (const key of [...this.aiDays.keys()]) {
      if (key !== today) this.aiDays.delete(key);
    }
  }
}
