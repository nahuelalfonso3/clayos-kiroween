import { describe, expect, it } from "vitest";
import { DEMO_PROFILE_ID } from "../../../core/store";
import { createRandom } from "../../../core/time/random";
import { fixedClock } from "../../../core/time/clock";
import type { ProviderResult } from "../_ai/ai-provider";
import type { ServerEnv } from "../_ai/server-env";
import { FakeAiProvider } from "../_ai/testing/fake-ai-provider";
import { endOfUtcDay, InMemoryUsageStore } from "../_guard/usage-store";
import { DEMO_DAILY_CEILING } from "../_guard/spend-guard";
import { BirthAnswerSchema, TypedErrorSchema } from "./birth-answer";
import { MAX_BODY_BYTES } from "./birth-request";
import { handleBirth, type BirthHandlerDeps } from "./handle-birth";
import type { ResponseCache } from "./response-cache";
import { BIRTH_TEMPLATES } from "./birth-templates";

// Example tests for the birth endpoint (Requirements 2.5, 5.1, 5.2, 5.4, 5.5, 5.8, 6.1-6.3,
// 7.2-7.5, 7.8-7.11). Fakes and in-test fixtures only: no network, no .env, no src/demo/cache.

const NOW = new Date("2026-02-03T10:00:00.000Z");
const OWN_PROFILE = "own-0123456789abcdef";
const ENV: ServerEnv = {
  apiKey: "test-key-not-real",
  primaryModel: "primary",
  fallbackModel: "fallback",
  cacheOnly: false,
};

const CACHED_TEXT = "Log my workouts";
const FIXTURE_CACHE: ResponseCache = [
  {
    requests: [CACHED_TEXT],
    answer: {
      classification: "buildable",
      genome: BIRTH_TEMPLATES.log,
      origin: "model",
    },
    recordedWith: "fixture-model",
    recordedAt: "2026-01-01T00:00:00.000Z",
  },
];

const buildableOutput = JSON.stringify({
  classification: "buildable",
  template: "log",
  species: "spending",
  purpose: "Log an expense and see the list",
  blocks: [
    {
      id: "log",
      type: "form",
      propsJson: JSON.stringify({ fields: [{ name: "note", kind: "free-text" }] }),
      writes: "expenses",
    },
    { id: "list", type: "list", propsJson: "{}", reads: "expenses" },
  ],
});
const okResult: ProviderResult = { kind: "answer", answer: { text: buildableOutput, model: "primary" } };

const COLLECTIONS = [{ name: "expenses", fields: ["amount", "note"], systemSource: false }];

function post(body: unknown, init: RequestInit = {}): Request {
  return new Request("http://localhost/api/birth", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    ...init,
  });
}

function valid(text: string, profileId = DEMO_PROFILE_ID): Request {
  return post({ text, profileId, collections: COLLECTIONS });
}

function setup(over: Partial<BirthHandlerDeps> = {}) {
  const usage = new InMemoryUsageStore();
  const ai = new FakeAiProvider(Array.from({ length: 400 }, () => okResult));
  const deps: BirthHandlerDeps = {
    env: ENV,
    clock: fixedClock(NOW),
    random: createRandom(1),
    usage,
    ai,
    cache: FIXTURE_CACHE,
    log: () => undefined,
    ip: "203.0.113.7",
    ...over,
  };
  return { deps, usage, ai };
}

async function code(response: Response): Promise<string> {
  return TypedErrorSchema.parse(await response.json()).code;
}

describe("handleBirth request validation", () => {
  it("answers 405 for GET", async () => {
    const { deps } = setup();
    const res = await handleBirth(new Request("http://localhost/api/birth"), deps);
    expect(res.status).toBe(405);
    expect(await code(res)).toBe("method_not_allowed");
  });

  it("answers 413 for an oversized body before parsing it", async () => {
    const { deps, ai } = setup({ ai: FakeAiProvider.throwing() });
    // Not JSON at all: a 400 would mean it was parsed first.
    const res = await handleBirth(post("x".repeat(MAX_BODY_BYTES + 1)), deps);
    expect(res.status).toBe(413);
    expect(await code(res)).toBe("too_large");
    expect(ai.calls).toHaveLength(0);
  });

  it("answers 400 for an unknown field", async () => {
    const { deps } = setup();
    const res = await handleBirth(
      post({ text: "Track what I spend", profileId: DEMO_PROFILE_ID, collections: [], extra: 1 }),
      deps,
    );
    expect(res.status).toBe(400);
    expect(await code(res)).toBe("invalid_input");
  });

  it("answers 400 for a bad profileId and for non-JSON", async () => {
    const { deps } = setup();
    expect((await handleBirth(valid("Track what I spend", "someone-else"), deps)).status).toBe(400);
    expect((await handleBirth(post("{nope"), deps)).status).toBe(400);
  });
});

describe("handleBirth guards", () => {
  it("gives the 21st model-bound request from one IP a 429 with Retry-After, while a cache hit still answers", async () => {
    const { deps, ai } = setup();
    for (let i = 0; i < 20; i += 1) {
      const res = await handleBirth(valid(`Track thing number ${i}`), deps);
      expect(res.status).toBe(200);
    }
    expect(ai.calls).toHaveLength(20);

    const blocked = await handleBirth(valid("Track thing number 21"), deps);
    expect(blocked.status).toBe(429);
    expect(await code(blocked)).toBe("rate_limited");
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(ai.calls).toHaveLength(20);

    const hit = await handleBirth(valid("  log my workouts! "), deps);
    expect(hit.status).toBe(200);
    const answer = BirthAnswerSchema.parse(await hit.json());
    expect(answer.origin).toBe("cache");
    expect(ai.calls).toHaveLength(20);
  });

  it("gives the 11th birth of a Start your own profile daily_cap_reached", async () => {
    const { deps } = setup();
    for (let i = 0; i < 10; i += 1) {
      expect((await handleBirth(valid(`Plan item ${i}`, OWN_PROFILE), deps)).status).toBe(200);
    }
    const res = await handleBirth(valid("Plan item 11", OWN_PROFILE), deps);
    expect(res.status).toBe(429);
    expect(await code(res)).toBe("daily_cap_reached");
  });

  it("answers cache_only 503 in Cache_Only_Mode, but still answers a cache hit", async () => {
    const { deps, ai } = setup({ env: { ...ENV, cacheOnly: true } });
    const res = await handleBirth(valid("Track what I spend"), deps);
    expect(res.status).toBe(503);
    expect(await code(res)).toBe("cache_only");
    expect((await handleBirth(valid(CACHED_TEXT), deps)).status).toBe(200);
    expect(ai.calls).toHaveLength(0);
  });

  it("answers cache_only 503 for the 151st demo request and leaves other profiles and the mode alone", async () => {
    const { deps, usage, ai } = setup();
    for (let i = 0; i < DEMO_DAILY_CEILING; i += 1) usage.recordProfile(DEMO_PROFILE_ID, NOW);

    const res = await handleBirth(valid("Track what I spend"), deps);
    expect(res.status).toBe(503);
    expect(await code(res)).toBe("cache_only");
    expect(ai.calls).toHaveLength(0);

    // Cache_Only_Mode was not entered, and another profile's cap is untouched.
    expect(usage.cacheOnlyUntil()).toBeNull();
    expect(usage.countProfileToday(OWN_PROFILE, NOW)).toBe(0);
    const other = await handleBirth(valid("Track what I spend", OWN_PROFILE), deps);
    expect(other.status).toBe(200);
    expect(usage.countProfileToday(OWN_PROFILE, NOW)).toBe(1);
  });

  it("enters Cache_Only_Mode until the end of the UTC day after an auth failure", async () => {
    const auth: ProviderResult = { kind: "failure", reason: "auth", message: "bad credentials" };
    const { deps, usage } = setup({ ai: new FakeAiProvider([auth, auth, auth]) });

    const first = await handleBirth(valid("Track what I spend"), deps);
    expect(first.status).toBe(200); // answered by cache or template, never an error
    expect(usage.cacheOnlyUntil()?.getTime()).toBe(endOfUtcDay(NOW).getTime());

    const second = await handleBirth(valid("Another uncached request"), deps);
    expect(second.status).toBe(503);
    expect(await code(second)).toBe("cache_only");

    // The next UTC day it is over.
    const nextDayAi = new FakeAiProvider([okResult]);
    const tomorrow = setup({ usage, clock: fixedClock(endOfUtcDay(NOW)), ai: nextDayAi });
    const third = await handleBirth(valid("Another uncached request"), tomorrow.deps);
    expect(third.status).toBe(200);
    expect(nextDayAi.calls).toHaveLength(1);
  });
});

describe("handleBirth cached Not_Yet_Answer", () => {
  it("serves a recorded Not_Yet_Answer as it is, with origin cache and no model call", async () => {
    const notYet = {
      classification: "not yet" as const,
      explanation: "I can't grow that one yet.",
      needs: "a drawing piece",
      closest: "a checklist",
    };
    const cache: ResponseCache = [
      {
        requests: ["Let me sketch"],
        answer: { ...notYet, origin: "model" },
        recordedWith: "fixture-model",
        recordedAt: "2026-01-01T00:00:00.000Z",
      },
    ];
    const { deps, ai } = setup({ cache });
    const response = await handleBirth(valid("Let me sketch"), deps);
    expect(response.status).toBe(200);
    expect(BirthAnswerSchema.parse(await response.json())).toEqual({ ...notYet, origin: "cache" });
    expect(ai.calls.length).toBe(0);
  });
});
