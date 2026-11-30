import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEMO_PROFILE_ID } from "../../../core/store";
import { fixedClock } from "../../../core/time/clock";
import { createRandom } from "../../../core/time/random";
import { FakeAiProvider } from "../_ai/testing/fake-ai-provider";
import type { ServerEnv } from "../_ai/server-env";
import { BIRTH_DAILY_CAP, DEMO_DAILY_CEILING } from "../_guard/spend-guard";
import { InMemoryUsageStore } from "../_guard/usage-store";
import { handleBirth } from "./handle-birth";
import {
  MAX_BODY_BYTES,
  MAX_COLLECTIONS,
  MAX_FIELDS,
  MAX_FIELD_NAME_CHARS,
  MAX_TEXT_CHARS,
} from "./birth-request";

// Feature: clayos-birth, Property 1: Over-size and over-cap requests never reach the model
// **Validates: Requirements 7.6**

const NOW = new Date("2026-03-04T10:00:00.000Z");
const ENV: ServerEnv = {
  apiKey: "test-key-not-real",
  primaryModel: "fake-primary",
  fallbackModel: "fake-fallback",
  cacheOnly: false,
};
const OWN_PROFILE = "own-0123456789abcdef";

interface Expected {
  code: string;
  status: number;
}
interface Case {
  profileId: string;
  body: string;
  usage: InMemoryUsageStore;
  expected: Expected;
}

const arbWord = fc.stringMatching(/^[a-z][a-z0-9]{0,11}$/);
const arbOwnProfile = fc.stringMatching(/^[0-9a-f]{16}$/).map((hex) => `own-${hex}`);
const arbProfile = fc.oneof(fc.constant(DEMO_PROFILE_ID), arbOwnProfile);

function collection(index: number, fields: string[]) {
  return { name: `c${index}`, fields, systemSource: false };
}

const arbOkFields = fc.array(arbWord, { maxLength: 4 });

function bodyOf(profileId: string, text: string, collections: unknown[]): string {
  return JSON.stringify({ text, profileId, collections });
}

/** One Size_Cap bound broken per case. The usage store is empty, so only the size cap can deny. */
const arbOverSizeRequest: fc.Arbitrary<Case> = fc.oneof(
  // body over 16 384 bytes
  fc
    .tuple(arbProfile, fc.integer({ min: MAX_BODY_BYTES, max: MAX_BODY_BYTES + 4000 }))
    .map(([profileId, n]): Case => ({
      profileId,
      body: bodyOf(profileId, "a".repeat(n), []),
      usage: new InMemoryUsageStore(),
      expected: { code: "too_large", status: 413 },
    })),
  // text empty after trimming
  fc
    .tuple(arbProfile, fc.array(fc.constantFrom(" ", "\t", "\n"), { maxLength: 8 }))
    .map(([profileId, blanks]): Case => ({
      profileId,
      body: bodyOf(profileId, blanks.join(""), []),
      usage: new InMemoryUsageStore(),
      expected: { code: "invalid_input", status: 400 },
    })),
  // text over 500 characters after trimming
  fc
    .tuple(arbProfile, fc.integer({ min: MAX_TEXT_CHARS + 1, max: MAX_TEXT_CHARS + 300 }))
    .map(([profileId, n]): Case => ({
      profileId,
      body: bodyOf(profileId, "b".repeat(n), []),
      usage: new InMemoryUsageStore(),
      expected: { code: "invalid_input", status: 400 },
    })),
  // more than 32 collections
  fc
    .tuple(arbProfile, fc.integer({ min: MAX_COLLECTIONS + 1, max: MAX_COLLECTIONS + 8 }))
    .map(([profileId, n]): Case => ({
      profileId,
      body: bodyOf(
        profileId,
        "track my reading",
        Array.from({ length: n }, (_, i) => collection(i, ["entry"])),
      ),
      usage: new InMemoryUsageStore(),
      expected: { code: "invalid_input", status: 400 },
    })),
  // a collection with more than 16 fields
  fc
    .tuple(arbProfile, fc.integer({ min: MAX_FIELDS + 1, max: MAX_FIELDS + 8 }))
    .map(([profileId, n]): Case => ({
      profileId,
      body: bodyOf(profileId, "track my reading", [
        collection(0, Array.from({ length: n }, (_, i) => `f${i}`)),
      ]),
      usage: new InMemoryUsageStore(),
      expected: { code: "invalid_input", status: 400 },
    })),
  // a field name over 40 characters
  fc
    .tuple(arbProfile, fc.integer({ min: MAX_FIELD_NAME_CHARS + 1, max: MAX_FIELD_NAME_CHARS + 30 }), arbOkFields)
    .map(([profileId, n, others]): Case => ({
      profileId,
      body: bodyOf(profileId, "track my reading", [collection(0, [...others, "x".repeat(n)])]),
      usage: new InMemoryUsageStore(),
      expected: { code: "invalid_input", status: 400 },
    })),
);

/** A valid request (no fixture entry matches its text) from a profile past its cap. */
const arbOverCapUsage: fc.Arbitrary<Case> = fc.oneof(
  fc
    .tuple(arbOwnProfile, fc.integer({ min: BIRTH_DAILY_CAP, max: BIRTH_DAILY_CAP + 15 }), arbWord)
    .map(([profileId, used, word]): Case => {
      const usage = new InMemoryUsageStore();
      for (let i = 0; i < used; i += 1) usage.recordProfile(profileId, NOW);
      return {
        profileId,
        body: bodyOf(profileId, `uncached request ${word}`, [collection(0, ["entry"])]),
        usage,
        expected: { code: "daily_cap_reached", status: 429 },
      };
    }),
  fc
    .tuple(fc.integer({ min: DEMO_DAILY_CEILING, max: DEMO_DAILY_CEILING + 15 }), arbWord)
    .map(([used, word]): Case => {
      const usage = new InMemoryUsageStore();
      for (let i = 0; i < used; i += 1) usage.recordProfile(DEMO_PROFILE_ID, NOW);
      return {
        profileId: DEMO_PROFILE_ID,
        body: bodyOf(DEMO_PROFILE_ID, `uncached request ${word}`, [collection(0, ["entry"])]),
        usage,
        expected: { code: "cache_only", status: 503 },
      };
    }),
);

async function run(testCase: Case): Promise<{ response: Response; ai: FakeAiProvider }> {
  const ai = FakeAiProvider.throwing();
  const response = await handleBirth(
    new Request("https://clayos.test/api/birth", { method: "POST", body: testCase.body }),
    {
      env: ENV,
      clock: fixedClock(NOW),
      random: createRandom(1),
      usage: testCase.usage,
      ai,
      cache: [],
      log: () => undefined,
      ip: "203.0.113.7",
    },
  );
  return { response, ai };
}

describe("Property 1: over-size and over-cap requests never reach the model", () => {
  it.each([
    ["over-size", arbOverSizeRequest],
    ["over-cap", arbOverCapUsage],
  ] as const)("answers a %s request with its Typed_Error and zero model calls", async (_name, arb) => {
    await fc.assert(
      fc.asyncProperty(arb, async (testCase) => {
        const { response, ai } = await run(testCase);
        const body = (await response.json()) as { code?: string };
        expect(response.status).toBe(testCase.expected.status);
        expect(body.code).toBe(testCase.expected.code);
        expect(ai.calls).toHaveLength(0);
      }),
      { numRuns: 100 },
    );
  });
});
