import { describe, expect, it } from "vitest";
import { DEMO_PROFILE_ID } from "../../../core/store";
import {
  BIRTH_DAILY_CAP,
  checkBirth,
  DEMO_DAILY_CEILING,
  isCacheOnly,
  MUTATION_DAILY_CAP,
  PIECE_DAILY_CAP,
} from "./spend-guard";
import { checkModelBound } from "./spend-guard";
import { checkRateLimit, IP_HOURLY_LIMIT } from "./rate-limiter";
import { endOfUtcDay, HOUR_MS, InMemoryUsageStore } from "./usage-store";

// Example tests for the guards (Requirements 2.5, 6.1, 6.2, 7.2-7.5, 7.8-7.10).

const NOW = new Date("2026-02-03T10:00:00.000Z");
const ENV = { apiKey: "test-key-not-real", cacheOnly: false };
const OWN = "own-0123456789abcdef";
const OTHER = "own-fedcba9876543210";

describe("caps", () => {
  it("has the documented constants", () => {
    expect(BIRTH_DAILY_CAP).toBe(10);
    expect(MUTATION_DAILY_CAP).toBe(20);
    expect(DEMO_DAILY_CEILING).toBe(150);
    expect(IP_HOURLY_LIMIT).toBe(20);
  });
});

describe("rate limiter", () => {
  it("blocks the 21st request in the hour with a Retry-After, and frees it after the hour", () => {
    const usage = new InMemoryUsageStore();
    for (let i = 0; i < 20; i += 1) usage.recordModelBound(DEMO_PROFILE_ID, "1.1.1.1", NOW);
    expect(checkRateLimit("2.2.2.2", NOW, usage)).toEqual({ allowed: true });
    const blocked = checkRateLimit("1.1.1.1", NOW, usage);
    expect(blocked).toEqual({ allowed: false, retryAfterSeconds: 3600 });
    const later = new Date(NOW.getTime() + HOUR_MS + 1);
    expect(checkRateLimit("1.1.1.1", later, usage)).toEqual({ allowed: true });
  });
});

describe("checkBirth", () => {
  it("denies the 11th birth of a Start your own profile and not another profile", () => {
    const usage = new InMemoryUsageStore();
    for (let i = 0; i < 10; i += 1) usage.recordProfile(OWN, NOW);
    const denied = checkBirth({ profileId: OWN, ip: "1.1.1.1", env: ENV, usage, now: NOW });
    expect(denied).toMatchObject({ kind: "deny", status: 429, error: { code: "daily_cap_reached" } });
    expect(checkBirth({ profileId: OTHER, ip: "1.1.1.1", env: ENV, usage, now: NOW }).kind).toBe("allow");
  });

  it("starts a new count on the next UTC day", () => {
    const usage = new InMemoryUsageStore();
    for (let i = 0; i < 10; i += 1) usage.recordProfile(OWN, NOW);
    const next = endOfUtcDay(NOW);
    expect(checkBirth({ profileId: OWN, ip: "1.1.1.1", env: ENV, usage, now: next }).kind).toBe("allow");
  });

  it("denies the 151st demo request with cache_only and changes nothing else", () => {
    const usage = new InMemoryUsageStore();
    for (let i = 0; i < 150; i += 1) usage.recordProfile(DEMO_PROFILE_ID, NOW);
    const denied = checkBirth({ profileId: DEMO_PROFILE_ID, ip: "1.1.1.1", env: ENV, usage, now: NOW });
    expect(denied).toMatchObject({ kind: "deny", status: 503, error: { code: "cache_only" } });
    expect(usage.cacheOnlyUntil()).toBeNull();
    expect(isCacheOnly(ENV, usage, NOW)).toBe(false);
    expect(usage.countProfileToday(OWN, NOW)).toBe(0);
    expect(checkBirth({ profileId: OWN, ip: "1.1.1.1", env: ENV, usage, now: NOW }).kind).toBe("allow");
  });

  it("denies with cache_only 503 in Cache_Only_Mode (switch or empty key)", () => {
    const usage = new InMemoryUsageStore();
    for (const env of [{ apiKey: "k", cacheOnly: true }, { apiKey: "  ", cacheOnly: false }]) {
      expect(checkBirth({ profileId: OWN, ip: "1.1.1.1", env, usage, now: NOW })).toMatchObject({
        kind: "deny",
        status: 503,
        error: { code: "cache_only" },
      });
    }
  });

  it("denies the 21st request of an IP with rate_limited and Retry-After seconds", () => {
    const usage = new InMemoryUsageStore();
    for (let i = 0; i < 20; i += 1) usage.recordModelBound(DEMO_PROFILE_ID, "1.1.1.1", NOW);
    const denied = checkBirth({ profileId: DEMO_PROFILE_ID, ip: "1.1.1.1", env: ENV, usage, now: NOW });
    expect(denied).toMatchObject({ kind: "deny", status: 429, error: { code: "rate_limited" } });
    expect(denied.kind === "deny" && denied.retryAfterSeconds).toBeGreaterThan(0);
  });
});

describe("Cache_Only_Mode after auth", () => {
  it("lasts until the end of the UTC day", () => {
    const usage = new InMemoryUsageStore();
    usage.enterCacheOnlyUntilEndOfDay(NOW);
    expect(usage.cacheOnlyUntil()?.toISOString()).toBe("2026-02-04T00:00:00.000Z");
    expect(isCacheOnly(ENV, usage, new Date("2026-02-03T23:59:59.999Z"))).toBe(true);
    expect(isCacheOnly(ENV, usage, new Date("2026-02-04T00:00:00.000Z"))).toBe(false);
  });
});

describe("births and mutations are counted apart (Requirements 7.10, 7.12)", () => {
  const args = (usage: InMemoryUsageStore, kind: "birth" | "mutation", profileId = OWN) => ({
    kind,
    profileId,
    ip: "1.1.1.1",
    env: ENV,
    usage,
    now: NOW,
  });

  it("caps births at 10 without touching mutations", () => {
    const usage = new InMemoryUsageStore();
    for (let i = 0; i < 10; i += 1) usage.recordProfile(OWN, NOW, "birth");
    expect(checkModelBound(args(usage, "birth"))).toMatchObject({ kind: "deny", error: { code: "daily_cap_reached" } });
    expect(checkModelBound(args(usage, "mutation")).kind).toBe("allow");
  });

  it("caps mutations at 20 without touching births", () => {
    const usage = new InMemoryUsageStore();
    for (let i = 0; i < 19; i += 1) usage.recordProfile(OWN, NOW, "mutation");
    expect(checkModelBound(args(usage, "mutation")).kind).toBe("allow");
    usage.recordProfile(OWN, NOW, "mutation");
    expect(checkModelBound(args(usage, "mutation"))).toMatchObject({ kind: "deny", status: 429, error: { code: "daily_cap_reached" } });
    expect(checkModelBound(args(usage, "birth")).kind).toBe("allow");
  });

  it("keeps the per-kind counts beside a shared total", () => {
    const usage = new InMemoryUsageStore();
    usage.recordModelBound(OWN, "1.1.1.1", NOW, "birth");
    usage.recordModelBound(OWN, "1.1.1.1", NOW, "mutation");
    usage.recordModelBound(OWN, "1.1.1.1", NOW, "mutation");
    expect(usage.countProfileToday(OWN, NOW, "birth")).toBe(1);
    expect(usage.countProfileToday(OWN, NOW, "mutation")).toBe(2);
    expect(usage.countProfileToday(OWN, NOW)).toBe(3);
  });

  it("shares the total for the demo ceiling across births and mutations", () => {
    const usage = new InMemoryUsageStore();
    for (let i = 0; i < 75; i += 1) usage.recordProfile(DEMO_PROFILE_ID, NOW, "birth");
    for (let i = 0; i < 75; i += 1) usage.recordProfile(DEMO_PROFILE_ID, NOW, "mutation");
    for (const kind of ["birth", "mutation"] as const) {
      expect(checkModelBound(args(usage, kind, DEMO_PROFILE_ID))).toMatchObject({
        kind: "deny",
        status: 503,
        error: { code: "cache_only" },
      });
    }
  });
});

describe("piece kind and custom rate limit", () => {
  const env = { apiKey: "k", cacheOnly: false };

  it("counts pieces apart and denies the sixth Own_Profile piece only", () => {
    const usage = new InMemoryUsageStore();
    expect(PIECE_DAILY_CAP).toBe(5);
    for (let i = 0; i < PIECE_DAILY_CAP; i += 1) usage.recordProfile(OWN, NOW, "piece");
    const args = { profileId: OWN, ip: "9.9.9.9", env, usage, now: NOW };
    const d = checkModelBound({ ...args, kind: "piece" });
    expect(d).toMatchObject({ kind: "deny", status: 429, error: { code: "daily_cap_reached" } });
    expect(checkModelBound({ ...args, kind: "birth" })).toEqual({ kind: "allow" });
    expect(usage.countProfileToday(OWN, NOW, "birth")).toBe(0);
  });

  it("checks the demo Profile against the ceiling, not the piece cap", () => {
    const usage = new InMemoryUsageStore();
    for (let i = 0; i < PIECE_DAILY_CAP + 1; i += 1) usage.recordProfile(DEMO_PROFILE_ID, NOW, "piece");
    expect(
      checkModelBound({ kind: "piece", profileId: DEMO_PROFILE_ID, ip: "9.9.9.9", env, usage, now: NOW }),
    ).toEqual({ kind: "allow" });
  });

  it("uses a custom limit and keeps the default", () => {
    const usage = new InMemoryUsageStore();
    for (let i = 0; i < 3; i += 1) usage.recordIp("3.3.3.3", NOW);
    expect(checkRateLimit("3.3.3.3", NOW, usage, 3)).toMatchObject({ allowed: false });
    expect(checkRateLimit("3.3.3.3", NOW, usage, 4)).toEqual({ allowed: true });
    expect(checkRateLimit("3.3.3.3", NOW, usage)).toEqual({ allowed: true });
  });
});
