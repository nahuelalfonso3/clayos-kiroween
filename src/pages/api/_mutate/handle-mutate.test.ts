import { describe, expect, it } from "vitest";
import { genomeContentKey } from "../../../core/evolution/content-key";
import type { AppGenome } from "../../../core/genome";
import { DEMO_PROFILE_ID } from "../../../core/store";
import { fixedClock } from "../../../core/time/clock";
import { createRandom } from "../../../core/time/random";
import { DEMO_GENOMES } from "../../../demo/genomes";
import { DEMO_STORE_SCHEMA } from "../../../demo/store-schema";
import type { ProviderResult } from "../_ai/ai-provider";
import type { ServerEnv } from "../_ai/server-env";
import { FakeAiProvider } from "../_ai/testing/fake-ai-provider";
import { TypedErrorSchema } from "../_birth/birth-answer";
import { DEMO_DAILY_CEILING, MUTATION_DAILY_CAP } from "../_guard/spend-guard";
import { endOfUtcDay, InMemoryUsageStore } from "../_guard/usage-store";
import { handleMutate, type MutateHandlerDeps } from "./handle-mutate";
import { MutationAnswerSchema } from "./mutation-answer";
import { MAX_MUTATION_BODY_BYTES } from "./mutation-request";
import { FIXTURE_MUTATION_CACHE } from "./testing/fixture-mutation-cache";

// Example tests for the mutation endpoint (Requirements 7.1, 7.2, 7.4-7.9, 7.11-7.16, 8.11,
// 9.12, 9.13). Fakes and in-test fixtures only: no network, no .env, no src/demo/cache.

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

const SPENDING = DEMO_GENOMES.find((g) => g.species === "spending") as AppGenome;
const FITNESS = {
  taskCount: 5,
  medianSeconds: 12,
  medianSteps: 4,
  abandonRate: 0,
  undoRate: 0.1,
  reopenRate: 0,
  searchRate: 0,
};

const entry = FIXTURE_MUTATION_CACHE.find((e) => e.contentKey === genomeContentKey(SPENDING));
if (!entry || entry.proposal.operator.op !== "changeProp") {
  throw new Error("fixture changeProp entry for the spending genome is missing");
}
const op = entry.proposal.operator;

const okResult: ProviderResult = {
  kind: "answer",
  answer: {
    model: "primary",
    text: JSON.stringify({
      operator: {
        op: "changeProp",
        blockId: op.blockId,
        key: op.key,
        valueJson: JSON.stringify(op.value),
      },
      hypothesis: "A small change to one prop should save a step.",
      nickname: "Fixture tweak",
    }),
  },
};

function post(body: unknown, init: RequestInit = {}): Request {
  return new Request("http://localhost/api/mutate", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    ...init,
  });
}

function valid(profileId: string = DEMO_PROFILE_ID, extra: Record<string, unknown> = {}): Request {
  return post({
    profileId,
    genome: SPENDING,
    fitness: FITNESS,
    collections: DEMO_STORE_SCHEMA,
    nextVersion: 2,
    ...extra,
  });
}

function setup(over: Partial<MutateHandlerDeps> = {}) {
  const usage = new InMemoryUsageStore();
  const ai = new FakeAiProvider(Array.from({ length: 400 }, () => okResult));
  const lines: string[] = [];
  const deps: MutateHandlerDeps = {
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

async function origin(response: Response): Promise<string | undefined> {
  const answer = MutationAnswerSchema.parse(await response.json());
  return answer.kind === "mutated" ? answer.origin : undefined;
}

describe("handleMutate request validation", () => {
  it("answers 405 for GET", async () => {
    const { deps } = setup();
    const res = await handleMutate(new Request("http://localhost/api/mutate"), deps);
    expect(res.status).toBe(405);
    expect(await code(res)).toBe("method_not_allowed");
  });

  it("answers 413 for an oversized body before parsing it", async () => {
    const { deps, ai } = setup({ ai: FakeAiProvider.throwing() });
    const res = await handleMutate(post("x".repeat(MAX_MUTATION_BODY_BYTES + 1)), deps);
    expect(res.status).toBe(413);
    expect(await code(res)).toBe("too_large");
    expect((ai as FakeAiProvider).calls).toHaveLength(0);
  });

  it("answers 400 for an unknown field, a bad profileId and non-JSON", async () => {
    const { deps } = setup();
    const unknown = await handleMutate(valid(DEMO_PROFILE_ID, { extra: 1 }), deps);
    expect(unknown.status).toBe(400);
    expect(await code(unknown)).toBe("invalid_input");
    expect((await handleMutate(valid("someone-else"), deps)).status).toBe(400);
    expect((await handleMutate(post("{nope"), deps)).status).toBe(400);
  });
});

describe("handleMutate cache and guards", () => {
  it("answers the demo cache under exhausted usage and Cache_Only_Mode, with no model call and no count", async () => {
    const { deps, usage } = setup({
      ai: FakeAiProvider.throwing(),
      cache: FIXTURE_MUTATION_CACHE,
      env: { ...ENV, cacheOnly: true },
    });
    for (let i = 0; i < DEMO_DAILY_CEILING; i += 1) usage.recordProfile(DEMO_PROFILE_ID, NOW);
    for (let i = 0; i < 20; i += 1) usage.recordIp(IP, NOW);

    const res = await handleMutate(valid(), deps);
    expect(res.status).toBe(200);
    expect(await origin(res)).toBe("cache");
    expect(usage.countProfileToday(DEMO_PROFILE_ID, NOW)).toBe(DEMO_DAILY_CEILING);
    expect(usage.countIpInLastHour(IP, NOW)).toBe(20);
    expect(usage.countAiRequestsToday(NOW)).toBe(0);
  });

  it("shares the IP limit between births and mutations and sends Retry-After", async () => {
    const { deps, usage, ai } = setup();
    for (let i = 0; i < 10; i += 1) usage.recordModelBound(`own-birth${i}`.padEnd(20, "0"), IP, NOW, "birth");
    for (let i = 0; i < 10; i += 1) {
      expect((await handleMutate(valid(), deps)).status).toBe(200);
    }
    expect((ai as FakeAiProvider).calls.length).toBeGreaterThan(0);

    const blocked = await handleMutate(valid(), deps);
    expect(blocked.status).toBe(429);
    expect(await code(blocked)).toBe("rate_limited");
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("gives an own profile's 21st mutation daily_cap_reached, while a cache hit still answers", async () => {
    const { deps, usage } = setup({ cache: FIXTURE_MUTATION_CACHE });
    for (let i = 0; i < MUTATION_DAILY_CAP; i += 1) {
      expect((await handleMutate(valid(OWN_PROFILE), deps)).status).toBe(200);
    }
    expect(usage.countProfileToday(OWN_PROFILE, NOW, "mutation")).toBe(MUTATION_DAILY_CAP);

    const hit = await handleMutate(valid(OWN_PROFILE), deps);
    expect(hit.status).toBe(200);
    expect(await origin(hit)).toBe("cache");

    const { deps: bare, usage: bareUsage } = setup();
    for (let i = 0; i < MUTATION_DAILY_CAP; i += 1) bareUsage.recordModelBound(OWN_PROFILE, `10.0.0.${i}`, NOW, "mutation");
    const res = await handleMutate(valid(OWN_PROFILE), bare);
    expect(res.status).toBe(429);
    expect(await code(res)).toBe("daily_cap_reached");
  });

  it("answers cache_only 503 for the 151st uncached demo request and leaves the mode alone", async () => {
    const { deps, usage, ai } = setup();
    for (let i = 0; i < DEMO_DAILY_CEILING; i += 1) usage.recordProfile(DEMO_PROFILE_ID, NOW);
    const res = await handleMutate(valid(), deps);
    expect(res.status).toBe(503);
    expect(await code(res)).toBe("cache_only");
    expect((ai as FakeAiProvider).calls).toHaveLength(0);
    expect(usage.cacheOnlyUntil()).toBeNull();
  });

  it("answers cache_only 503 in Cache_Only_Mode without a hit and 200 with one", async () => {
    const { deps, ai } = setup({ env: { ...ENV, cacheOnly: true } });
    const miss = await handleMutate(valid(OWN_PROFILE), deps);
    expect(miss.status).toBe(503);
    expect(await code(miss)).toBe("cache_only");

    const withCache = setup({ env: { ...ENV, cacheOnly: true }, cache: FIXTURE_MUTATION_CACHE });
    const hit = await handleMutate(valid(OWN_PROFILE), withCache.deps);
    expect(hit.status).toBe(200);
    expect(await origin(hit)).toBe("cache");
    expect((ai as FakeAiProvider).calls).toHaveLength(0);
    expect((withCache.ai as FakeAiProvider).calls).toHaveLength(0);
  });

  it("counts the mutation in AI_Requests_Today", async () => {
    const { deps, usage } = setup();
    expect(usage.countAiRequestsToday(NOW)).toBe(0);
    const res = await handleMutate(valid(), deps);
    expect(res.status).toBe(200);
    expect(await origin(res)).toBe("model");
    expect(usage.countAiRequestsToday(NOW)).toBe(1);
    expect(usage.countProfileToday(DEMO_PROFILE_ID, NOW, "mutation")).toBe(1);
  });

  it("enters Cache_Only_Mode until the end of the UTC day after an auth failure", async () => {
    const auth: ProviderResult = { kind: "failure", reason: "auth", message: "bad credentials" };
    const { deps, usage } = setup({ ai: new FakeAiProvider([auth, auth, auth]) });

    const first = await handleMutate(valid(), deps);
    expect(first.status).toBe(200); // a No_Mutation_Answer, never an error
    expect(usage.cacheOnlyUntil()?.getTime()).toBe(endOfUtcDay(NOW).getTime());

    const second = await handleMutate(valid(), deps);
    expect(second.status).toBe(503);
    expect(await code(second)).toBe("cache_only");
  });
});

describe("handleMutate secrecy", () => {
  it("never puts the key or its variable name in the body or a log line", async () => {
    const leak: ProviderResult = {
      kind: "failure",
      reason: "unknown",
      message: `request failed with ${KEY} while reading ANTHROPIC_API_KEY`,
    };
    const { deps, lines } = setup({ ai: new FakeAiProvider([leak, leak, leak]) });

    const res = await handleMutate(valid(), deps);
    const body = await res.text();
    const everything = [body, ...lines].join("\n");
    expect(lines.length).toBeGreaterThan(0);
    expect(everything).not.toContain(KEY);
    expect(everything).not.toContain("ANTHROPIC_API_KEY");
  });
});
