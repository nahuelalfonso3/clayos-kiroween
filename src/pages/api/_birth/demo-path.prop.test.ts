import type { BornAnswer } from "./birth-answer";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEMO_PROFILE_ID } from "../../../core/store";
import { fixedClock } from "../../../core/time/clock";
import { createRandom } from "../../../core/time/random";
import type { ServerEnv } from "../_ai/server-env";
import { FakeAiProvider } from "../_ai/testing/fake-ai-provider";
import { InMemoryUsageStore } from "../_guard/usage-store";
import { handleBirth } from "./handle-birth";
import { BornAnswerSchema } from "./birth-answer";
import { stamp } from "./stamping";
import { DEMO_PATH_REQUESTS, FIXTURE_CACHE } from "./testing/fixture-cache";

// Feature: clayos-birth, Property 3: Demo-path requests always answer from the cache
// **Validates: Requirements 13.7**

const NOW = new Date("2026-03-04T10:00:00.000Z");
const IP = "203.0.113.7";

const arbCosmetic = (base: string): fc.Arbitrary<string> =>
  fc
    .record({
      casing: fc.constantFrom("same", "upper", "lower", "alternate"),
      before: fc.stringMatching(/^[ \t\n]{0,5}$/),
      after: fc.stringMatching(/^[ \t\n]{0,5}$/),
      punctuation: fc.stringMatching(/^[.!?]{0,3}$/),
    })
    .map(({ casing, before, after, punctuation }) => {
      const cased =
        casing === "upper"
          ? base.toUpperCase()
          : casing === "lower"
            ? base.toLowerCase()
            : casing === "alternate"
              ? [...base].map((c, i) => (i % 2 === 0 ? c.toUpperCase() : c.toLowerCase())).join("")
              : base;
      return `${before}${cased}${punctuation}${after}`;
    });

const arbRequest = fc
  .integer({ min: 0, max: DEMO_PATH_REQUESTS.length - 1 })
  .chain((index) => arbCosmetic(DEMO_PATH_REQUESTS[index]!).map((text) => ({ index, text })));

const arbProfileId = fc.oneof(
  fc.constant(DEMO_PROFILE_ID),
  fc.stringMatching(/^[0-9a-f]{16}$/).map((hex) => `own-${hex}`),
);

const arbUsageState = fc.record({
  profileUses: fc.integer({ min: 0, max: 160 }),
  otherIpUses: fc.integer({ min: 0, max: 25 }),
  apiKey: fc.constantFrom("", "k-test"),
  cacheOnly: fc.boolean(),
  enteredCacheOnly: fc.boolean(),
});

function snapshot(usage: InMemoryUsageStore, profileId: string) {
  return {
    profile: usage.countProfileToday(profileId, NOW),
    demo: usage.countProfileToday(DEMO_PROFILE_ID, NOW),
    ip: usage.countIpInLastHour(IP, NOW),
    ai: usage.countAiRequestsToday(NOW),
    cacheOnlyUntil: usage.cacheOnlyUntil()?.getTime() ?? null,
  };
}

describe("Property 3: Demo-path requests always answer from the cache", () => {
  it("answers from the Fixture_Cache_Entry, never calls the model and moves no count", async () => {
    await fc.assert(
      fc.asyncProperty(arbRequest, arbProfileId, arbUsageState, async (request, profileId, state) => {
        const usage = new InMemoryUsageStore();
        for (let i = 0; i < state.profileUses; i += 1) usage.recordModelBound(profileId, IP, NOW);
        for (let i = 0; i < state.otherIpUses; i += 1) usage.recordModelBound("other", "198.51.100.1", NOW);
        if (state.enteredCacheOnly) usage.enterCacheOnlyUntilEndOfDay(NOW);
        const before = snapshot(usage, profileId);

        const env: ServerEnv = {
          apiKey: state.apiKey,
          primaryModel: "primary",
          fallbackModel: "fallback",
          cacheOnly: state.cacheOnly,
        };
        const ai = FakeAiProvider.throwing();
        const response = await handleBirth(
          new Request("https://clayos.test/api/birth", {
            method: "POST",
            body: JSON.stringify({ text: request.text, profileId, collections: [] }),
          }),
          {
            env,
            clock: fixedClock(NOW),
            random: createRandom(1),
            usage,
            ai,
            cache: FIXTURE_CACHE,
            log: () => undefined,
            ip: IP,
          },
        );

        expect(response.status).toBe(200);
        const body: unknown = await response.json();
        const entry = FIXTURE_CACHE[request.index]!;
        const expected = JSON.parse(
          JSON.stringify({
            ...entry.answer,
            genome: stamp((entry.answer as BornAnswer).genome, { request: request.text.trim(), now: NOW }),
            origin: "cache",
          }),
        );
        expect(BornAnswerSchema.safeParse(body).success).toBe(true);
        expect(body).toEqual(expected);
        expect(ai.calls).toHaveLength(0);
        expect(snapshot(usage, profileId)).toEqual(before);
      }),
      { numRuns: 100 },
    );
  });

  it("has one fixture entry per Demo_Path_Request", () => {
    expect(FIXTURE_CACHE).toHaveLength(6);
    expect(DEMO_PATH_REQUESTS.every((text) => text.length > 0)).toBe(true);
  });
});
