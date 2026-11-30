import { describe, expect, it } from "vitest";
import { DEMO_PROFILE_ID } from "../../../core/store";
import type { Clock } from "../../../core/time/clock";
import type { ServerEnv } from "../_ai/server-env";
import { InMemoryUsageStore } from "../_guard/usage-store";
import {
  handleHealth,
  ReachabilityCache,
  type HealthBody,
  type HealthDeps,
  type ModelLookup,
} from "./handle-health";

// Example tests for the health endpoint (Requirements 17.1-17.4, 17.6, 17.7). No network.

const START = new Date("2026-02-03T10:00:00.000Z");
const ENV: ServerEnv = {
  apiKey: "test-key-not-real",
  primaryModel: "primary-x",
  fallbackModel: "fallback-y",
  cacheOnly: false,
};

function mutableClock(start: Date): Clock & { set(d: Date): void } {
  let current = start;
  return { now: () => new Date(current.getTime()), set: (d) => { current = d; } };
}

function setup(env: ServerEnv = ENV) {
  const clock = mutableClock(START);
  const usage = new InMemoryUsageStore();
  const calls: string[] = [];
  const lookup: ModelLookup = async (model) => {
    calls.push(model);
    return model !== "fallback-y";
  };
  const deps: HealthDeps = { env, clock, usage, lookup, reachability: new ReachabilityCache() };
  return { clock, usage, calls, deps };
}

const get = () => new Request("https://clayos.test/api/health", { method: "GET" });

describe("handleHealth", () => {
  it("answers 405 with Allow: GET for POST", async () => {
    const { deps, calls } = setup();
    const res = await handleHealth(new Request("https://clayos.test/api/health", { method: "POST" }), deps);
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET");
    expect(((await res.json()) as { code: string }).code).toBe("method_not_allowed");
    expect(calls).toHaveLength(0);
  });

  it("reports every field from a seeded Usage_Store", async () => {
    const { deps, usage } = setup();
    usage.recordModelBound(DEMO_PROFILE_ID, "1.1.1.1", START);
    usage.recordModelBound(DEMO_PROFILE_ID, "1.1.1.1", START);
    usage.recordModelBound("own-0123456789abcdef", "2.2.2.2", START);
    usage.setLastAnsweredByFallback(true);

    const res = await handleHealth(get(), deps);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as HealthBody;
    expect(body).toEqual({
      primary: { name: "primary-x", status: "reachable" },
      fallback: { name: "fallback-y", status: "unreachable" },
      lastCallUsedFallback: true,
      cacheOnlyMode: false,
      apiKeyConfigured: true,
      aiRequestsToday: 3,
      demoRequestsToday: 2,
      demoDailyCeiling: 150,
      demoCeilingReached: false,
      countsScope: "this-instance",
    });
    expect(JSON.stringify(body)).not.toContain(ENV.apiKey);
    expect(JSON.stringify(body)).not.toContain("1.1.1.1");
  });

  it("reports the demo ceiling as reached at 150 demo requests", async () => {
    const { deps, usage } = setup();
    for (let i = 0; i < 150; i += 1) usage.recordProfile(DEMO_PROFILE_ID, START);
    const body = (await (await handleHealth(get(), deps)).json()) as HealthBody;
    expect(body.demoRequestsToday).toBe(150);
    expect(body.demoCeilingReached).toBe(true);
  });

  it("looks each model up once within 60 seconds and again after", async () => {
    const { deps, clock, calls } = setup();
    await handleHealth(get(), deps);
    expect(calls.sort()).toEqual(["fallback-y", "primary-x"]);

    clock.set(new Date(START.getTime() + 59_000));
    await handleHealth(get(), deps);
    expect(calls).toHaveLength(2);

    clock.set(new Date(START.getTime() + 60_000));
    await handleHealth(get(), deps);
    expect(calls).toHaveLength(4);
  });

  it("reports not-checked with zero lookups in Cache_Only_Mode", async () => {
    const { deps, calls } = setup({ ...ENV, cacheOnly: true });
    const body = (await (await handleHealth(get(), deps)).json()) as HealthBody;
    expect(body.cacheOnlyMode).toBe(true);
    expect(body.primary.status).toBe("not-checked");
    expect(body.fallback.status).toBe("not-checked");
    expect(calls).toHaveLength(0);
  });

  it("reports Cache_Only_Mode after an auth failure was recorded, without lookups", async () => {
    const { deps, usage, calls } = setup();
    usage.enterCacheOnlyUntilEndOfDay(START);
    const body = (await (await handleHealth(get(), deps)).json()) as HealthBody;
    expect(body.cacheOnlyMode).toBe(true);
    expect(body.primary.status).toBe("not-checked");
    expect(calls).toHaveLength(0);
  });

  it("reports an empty key as not configured, in Cache_Only_Mode with no lookups", async () => {
    const { deps, calls } = setup({ ...ENV, apiKey: "" });
    const body = (await (await handleHealth(get(), deps)).json()) as HealthBody;
    expect(body.apiKeyConfigured).toBe(false);
    expect(body.cacheOnlyMode).toBe(true);
    expect(body.primary.status).toBe("not-checked");
    expect(calls).toHaveLength(0);
  });

  it("treats a failing lookup as unreachable", async () => {
    const { deps } = setup();
    deps.lookup = async () => {
      throw new Error("network down");
    };
    const body = (await (await handleHealth(get(), deps)).json()) as HealthBody;
    expect(body.primary.status).toBe("unreachable");
    expect(body.fallback.status).toBe("unreachable");
  });
});
