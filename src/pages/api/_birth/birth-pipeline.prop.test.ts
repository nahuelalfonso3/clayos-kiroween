import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { CollectionSchema } from "../../../core/store";
import { fixedClock } from "../../../core/time/clock";
import { createRandom } from "../../../core/time/random";
import type { ProviderFailureReason, ProviderResult } from "../_ai/ai-provider";
import { FakeAiProvider } from "../_ai/testing/fake-ai-provider";
import { isBindableGenome } from "./bindable";
import { BornAnswerSchema, NotYetAnswerSchema } from "./birth-answer";
import { runBirth } from "./birth-pipeline";
import { BIRTH_TEMPLATES } from "./birth-templates";
import { buildFixedPrompt } from "./prompt";
import type { CacheEntry, ResponseCache } from "./response-cache";
import { stamp } from "./stamping";

// Feature: clayos-birth, Property 2: The birth pipeline always returns a valid answer
// **Validates: Requirements 12.3**

const NOW = new Date("2026-03-04T10:00:00.000Z");
const FIXED_PROMPT = buildFixedPrompt();

const arbRequestText = fc
  .string({ minLength: 1, maxLength: 120 })
  .filter((text) => text.trim().length > 0);

const arbName = fc.stringMatching(/^[a-z][a-z0-9]{0,9}$/);

const arbStoreSchema: fc.Arbitrary<CollectionSchema[]> = fc
  .uniqueArray(
    fc.record({
      name: fc.oneof(arbName.map((n) => `c-${n}`), fc.constantFrom("apps", "unborn", "news")),
      fields: fc.array(arbName, { maxLength: 4 }),
      systemSource: fc.boolean(),
    }),
    { selector: (c) => c.name, maxLength: 5 },
  );

const FAILURE_REASONS: ProviderFailureReason[] = [
  "timeout",
  "overloaded",
  "rate_limited",
  "model_not_found",
  "network",
  "auth",
  "spend_limit",
  "empty_output",
  "unknown",
];

function answerOf(text: string): ProviderResult {
  return { kind: "answer", answer: { text, model: "scripted-model" } };
}

const VALID_BORN = JSON.stringify({
  classification: "buildable",
  template: "log",
  species: "scripted-log",
  purpose: "Write something down and find it again",
  blocks: [
    {
      id: "log",
      type: "form",
      propsJson: JSON.stringify({ fields: [{ name: "entry", kind: "free-text" }] }),
      writes: "scripted-notes",
    },
    { id: "list", type: "list", propsJson: JSON.stringify({ groupBy: "day" }), reads: "scripted-notes" },
  ],
  newCollection: { name: "scripted-notes", fields: ["entry"], systemSource: false },
});

const VALID_PARTLY = JSON.stringify({
  ...JSON.parse(VALID_BORN),
  classification: "partly buildable",
  missing: "I have no sharing piece yet.",
});

const VALID_NOT_YET = JSON.stringify({
  classification: "not yet",
  explanation: "I'd need a messaging piece for that.",
  needs: "A messaging piece.",
  closest: "A contact list with quick-call buttons",
});

const arbModelResult: fc.Arbitrary<ProviderResult> = fc.oneof(
  fc.constantFrom(VALID_BORN, VALID_PARTLY, VALID_NOT_YET).map(answerOf),
  fc.constantFrom("{not json", "[", "", "null", "42").map(answerOf),
  fc
    .constantFrom(
      JSON.stringify({ classification: "buildable" }),
      JSON.stringify({ classification: "nope" }),
      JSON.stringify({ ...JSON.parse(VALID_BORN), blocks: [] }),
      JSON.stringify({ ...JSON.parse(VALID_BORN), extra: true }),
      JSON.stringify({ ...JSON.parse(VALID_PARTLY), missing: undefined }),
      JSON.stringify({ ...JSON.parse(VALID_NOT_YET), closest: "two\nlines" }),
      JSON.stringify({
        ...JSON.parse(VALID_BORN),
        blocks: [{ id: "x", type: "form", propsJson: "{broken" }],
      }),
      // Binds to a collection that is neither in the schema nor proposed.
      JSON.stringify({ ...JSON.parse(VALID_BORN), newCollection: undefined }),
    )
    .map(answerOf),
  fc
    .constantFrom(...FAILURE_REASONS)
    .map((reason): ProviderResult => ({ kind: "failure", reason, message: `scripted ${reason}` })),
);

const arbModelScript = fc.tuple(arbModelResult, arbModelResult);

function fixtureEntry(text: string): CacheEntry {
  const genome = stamp(
    { ...BIRTH_TEMPLATES.timer, species: "cached-timer" },
    { request: text, now: NOW },
  );
  return {
    requests: [text],
    answer: BornAnswerSchema.parse({ classification: "buildable", genome, origin: "model" }),
    recordedWith: "fixture-model",
    recordedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("Property 2: The birth pipeline always returns a valid answer", () => {
  it("answers with a valid, bindable Born_Answer or a Not_Yet_Answer in at most two calls", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbRequestText,
        arbStoreSchema,
        arbModelScript,
        fc.boolean(),
        fc.integer({ min: 0, max: 2 ** 31 }),
        async (text, schema, script, withFixture, seed) => {
          const fake = new FakeAiProvider(script);
          const cache: ResponseCache = withFixture ? [fixtureEntry(text)] : [];
          const { answer } = await runBirth(
            { text, schema },
            {
              ai: fake,
              clock: fixedClock(NOW),
              random: createRandom(seed),
              cache,
              fixedPrompt: FIXED_PROMPT,
            },
          );

          expect(fake.calls.length).toBeLessThanOrEqual(2);
          if (answer.classification === "not yet") {
            expect(NotYetAnswerSchema.safeParse(answer).success).toBe(true);
            expect("genome" in answer).toBe(false);
          } else {
            const parsed = BornAnswerSchema.safeParse(answer);
            expect(parsed.success).toBe(true);
            expect(isBindableGenome(answer.genome, schema, answer.newCollection)).toBe(true);
          }
        },
      ),
      { numRuns: 150 },
    );
  });
});
