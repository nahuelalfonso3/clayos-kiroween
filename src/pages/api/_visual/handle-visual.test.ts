import { describe, expect, it } from "vitest";
import { DEMO_PROFILE_ID } from "../../../core/store";
import { fixedClock } from "../../../core/time/clock";
import { createRandom } from "../../../core/time/random";
import { DEFAULT_VISUAL_GENOME } from "../../../core/visual/default";
import type { ProviderResult } from "../_ai/ai-provider";
import type { ServerEnv } from "../_ai/server-env";
import { FakeAiProvider } from "../_ai/testing/fake-ai-provider";
import { TypedErrorSchema } from "../_birth/birth-answer";
import { DEMO_DAILY_CEILING, MUTATION_DAILY_CAP } from "../_guard/spend-guard";
import { endOfUtcDay, InMemoryUsageStore } from "../_guard/usage-store";
import { handleVisual, type VisualHandlerDeps } from "./handle-visual";
import { FIXTURE_VISUAL_CACHE } from "./testing/fixture-visual-cache";
import { VisualAnswerSchema } from "./visual-answer";
import { VISUAL_DEMO_REQUEST } from "./visual-cache";
import { MAX_VISUAL_BODY_BYTES } from "./visual-request";

// Example tests for the visual endpoint (Requirements 7.1, 7.2, 7.4-7.15, 8.10, 9.9).
// Fakes and in-test fixtures only: no network, no .env, no src/demo/cache.

const NOW = new Date("2026-02-03T10:00:00.000Z");
const OWN_PROFILE = "own-0123456789abcdef";
const IP = "203.0.113.7";
const KEY = "test-key-not-real";
const ENV: ServerEnv = {
  apiKey: KEY,
  primaryModel: "primary",
  fallbackModel: "fallback",
  cacheOnly: false,
};
const GENOME = DEFAULT_VISUAL_GENOME;
const OWN_REQUEST = "secret-request-text warmer please";

const okResult: ProviderResult = {
  kind: "answer",
  answer: {
    model: "primary",
    text: JSON.stringify({
      changes: [{ path: "colors.accent", value: "#8A3F1E" }],
      name: "Deeper clay",
      reason: "A deeper accent reads warmer.",
    }),
  },
};

function post(body: unknown): Request {
  return new Request("http://localhost/api/visual", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function valid(
  profileId: string = DEMO_PROFILE_ID,
  request: string = VISUAL_DEMO_REQUEST,
  extra: Record<string, unknown> = {},
): Request {
  return post({ profileId, genome: GENOME, request, ...extra });
}

function setup(over: Partial<VisualHandlerDeps> = {}) {
  const usage = new InMemoryUsageStore();
  const ai = new FakeAiProvider(Array.from({ length: 400 }, () => okResult));
  const lines: string[] = [];
  const deps: VisualHandlerDeps = {
    env: ENV,
    clock: fixedClock(NOW),
    random: createRandom(1),
    usage,
    ai,
    cache: [],
    log: (line) => lines.push(line),
    ip: IP,
    ...over,
  };
  return { deps, usage, ai, lines };
}

async function code(response: Response): Promise<string> {
  return TypedErrorSchema.parse(await response.json()).code;
}

async function answer(response: Response) {
  return VisualAnswerSchema.parse(await response.json());
}

async function origin(response: Response): Promise<string | undefined> {
  const a = await answer(response);
  return a.kind === "mutated" ? a.origin : undefined;
}

describe("handleVisual request validation", () => {
  it("answers 405 for GET with allow: POST", async () => {
    const { deps } = setup();
    const res = await handleVisual(new Request("http://localhost/api/visual"), deps);
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
    expect(await code(res)).toBe("method_not_allowed");
  });

  it("answers 413 at 16385 bytes before parsing", async () => {
    const { deps, ai } = setup({ ai: FakeAiProvider.throwing() });
    const res = await handleVisual(post("x".repeat(MAX_VISUAL_BODY_BYTES + 1)), deps);
    expect(res.status).toBe(413);
    expect(await code(res)).toBe("too_large");
    expect((ai as FakeAiProvider).calls).toHaveLength(0);
  });

  it("answers 400 for an unknown field, a bad genome and a bad profileId", async () => {
    const { deps } = setup();
    const unknown = await handleVisual(valid(DEMO_PROFILE_ID, VISUAL_DEMO_REQUEST, { extra: 1 }), deps);
    expect(unknown.status).toBe(400);
    expect(await code(unknown)).toBe("invalid_input");

    const badGenome = await handleVisual(
      post({ profileId: DEMO_PROFILE_ID, genome: { ...GENOME, id: 5 }, request: "x" }),
      deps,
    );
    expect(badGenome.status).toBe(400);
    expect((await handleVisual(valid("someone-else"), deps)).status).toBe(400);
  });
});

describe("handleVisual cache and guards", () => {
  it("answers the demo cache under a throwing provider, exhausted usage and Cache_Only_Mode, with no count moved", async () => {
    const { deps, usage } = setup({
      ai: FakeAiProvider.throwing(),
      cache: FIXTURE_VISUAL_CACHE,
      env: { ...ENV, cacheOnly: true },
    });
    for (let i = 0; i < DEMO_DAILY_CEILING; i += 1) usage.recordProfile(DEMO_PROFILE_ID, NOW);
    for (let i = 0; i < 20; i += 1) usage.recordIp(IP, NOW);

    const res = await handleVisual(valid(), deps);
    expect(res.status).toBe(200);
    expect(await origin(res)).toBe("cache");
    expect(usage.countProfileToday(DEMO_PROFILE_ID, NOW)).toBe(DEMO_DAILY_CEILING);
    expect(usage.countIpInLastHour(IP, NOW)).toBe(20);
    expect(usage.countAiRequestsToday(NOW)).toBe(0);
  });

  it("answers a cached request rejected with locked when the genome locks colors.ground", async () => {
    const { deps } = setup({ ai: FakeAiProvider.throwing(), cache: FIXTURE_VISUAL_CACHE });
    const locked = { ...GENOME, locked: [...GENOME.locked, "colors.ground"] };
    const res = await handleVisual(
      post({ profileId: DEMO_PROFILE_ID, genome: locked, request: VISUAL_DEMO_REQUEST }),
      deps,
    );
    expect(res.status).toBe(200);
    const body = await answer(res);
    expect(body.kind).toBe("rejected");
    if (body.kind === "rejected") {
      expect(body.reason.kind).toBe("locked");
      if (body.reason.kind === "locked") expect(body.reason.paths).toContain("colors.ground");
    }
  });

  it("trips the per-IP limit once births, mutations and visuals total 20, with Retry-After", async () => {
    const { deps, usage } = setup();
    for (let i = 0; i < 10; i += 1) {
      usage.recordModelBound(`own-birth${i}`.padEnd(20, "0"), IP, NOW, "birth");
    }
    for (let i = 0; i < 5; i += 1) {
      usage.recordModelBound(`own-mutat${i}`.padEnd(20, "0"), IP, NOW, "mutation");
    }
    for (let i = 0; i < 5; i += 1) {
      expect((await handleVisual(valid(OWN_PROFILE, OWN_REQUEST), deps)).status).toBe(200);
    }
    const blocked = await handleVisual(valid(OWN_PROFILE, OWN_REQUEST), deps);
    expect(blocked.status).toBe(429);
    expect(await code(blocked)).toBe("rate_limited");
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("gives an own profile at 20 mutations daily_cap_reached unless a cache entry matches", async () => {
    const capped = () => {
      const s = setup();
      for (let i = 0; i < MUTATION_DAILY_CAP; i += 1) {
        s.usage.recordModelBound(OWN_PROFILE, `10.0.0.${i}`, NOW, "mutation");
      }
      return s;
    };
    const bare = capped();
    const res = await handleVisual(valid(OWN_PROFILE, OWN_REQUEST), bare.deps);
    expect(res.status).toBe(429);
    expect(await code(res)).toBe("daily_cap_reached");

    const withCache = capped();
    withCache.deps.cache = FIXTURE_VISUAL_CACHE;
    const hit = await handleVisual(valid(OWN_PROFILE), withCache.deps);
    expect(hit.status).toBe(200);
    expect(await origin(hit)).toBe("cache");
  });

  it("answers cache_only 503 at the demo ceiling unless a cache entry matches", async () => {
    const { deps, usage, ai } = setup();
    for (let i = 0; i < DEMO_DAILY_CEILING; i += 1) usage.recordProfile(DEMO_PROFILE_ID, NOW);
    const res = await handleVisual(valid(DEMO_PROFILE_ID, OWN_REQUEST), deps);
    expect(res.status).toBe(503);
    expect(await code(res)).toBe("cache_only");
    expect((ai as FakeAiProvider).calls).toHaveLength(0);
    expect(usage.cacheOnlyUntil()).toBeNull();
  });

  it("answers cache_only 503 in Cache_Only_Mode without a hit and 200 with one", async () => {
    const miss = setup({ env: { ...ENV, cacheOnly: true } });
    const res = await handleVisual(valid(OWN_PROFILE, OWN_REQUEST), miss.deps);
    expect(res.status).toBe(503);
    expect(await code(res)).toBe("cache_only");

    const withCache = setup({ env: { ...ENV, cacheOnly: true }, cache: FIXTURE_VISUAL_CACHE });
    const hit = await handleVisual(valid(OWN_PROFILE), withCache.deps);
    expect(hit.status).toBe(200);
    expect(await origin(hit)).toBe("cache");
    expect((withCache.ai as FakeAiProvider).calls).toHaveLength(0);
    expect((miss.ai as FakeAiProvider).calls).toHaveLength(0);
  });

  it("counts a served call in AI_Requests_Today and the profile's mutation count", async () => {
    const { deps, usage } = setup();
    expect(usage.countAiRequestsToday(NOW)).toBe(0);
    const res = await handleVisual(valid(OWN_PROFILE, OWN_REQUEST), deps);
    expect(res.status).toBe(200);
    expect(await origin(res)).toBe("model");
    expect(usage.countAiRequestsToday(NOW)).toBe(1);
    expect(usage.countProfileToday(OWN_PROFILE, NOW, "mutation")).toBe(1);
  });

  it("enters Cache_Only_Mode until the end of the UTC day after an auth failure", async () => {
    const auth: ProviderResult = { kind: "failure", reason: "auth", message: "bad credentials" };
    const { deps, usage } = setup({ ai: new FakeAiProvider([auth, auth, auth]) });

    const first = await handleVisual(valid(OWN_PROFILE, OWN_REQUEST), deps);
    expect(first.status).toBe(200);
    expect(usage.cacheOnlyUntil()?.getTime()).toBe(endOfUtcDay(NOW).getTime());

    const second = await handleVisual(valid(OWN_PROFILE, OWN_REQUEST), deps);
    expect(second.status).toBe(503);
    expect(await code(second)).toBe("cache_only");
  });
});

describe("handleVisual secrecy", () => {
  it("keeps the key, genome, request text, profile id and IP out of the body and the logs", async () => {
    const leak: ProviderResult = {
      kind: "failure",
      reason: "unknown",
      message: `request failed with ${KEY} while reading ANTHROPIC_API_KEY`,
    };
    const { deps, lines } = setup({ ai: new FakeAiProvider([leak, leak, leak]) });

    const res = await handleVisual(valid(OWN_PROFILE, OWN_REQUEST), deps);
    const everything = [await res.text(), ...lines].join("\n");
    expect(lines.length).toBeGreaterThan(0);
    for (const secret of [
      KEY,
      "ANTHROPIC_API_KEY",
      OWN_REQUEST,
      "secret-request-text",
      OWN_PROFILE,
      IP,
      GENOME.colors.ground,
      GENOME.colors.accent,
    ]) {
      expect(everything).not.toContain(secret);
    }
  });
});
