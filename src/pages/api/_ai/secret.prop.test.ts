import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEMO_PROFILE_ID } from "../../../core/store";
import { fixedClock } from "../../../core/time/clock";
import { createRandom } from "../../../core/time/random";
import { handleBirth } from "../_birth/handle-birth";
import { InMemoryUsageStore } from "../_guard/usage-store";
import { handleHealth, ReachabilityCache } from "../_health/handle-health";
import { createNewsStore } from "../_news/news-cache";
import type { NewsSnapshot } from "../_news/news-schema";
import type { ProviderFailureReason, ProviderResult } from "./ai-provider";
import type { ServerEnv } from "./server-env";
import { FakeAiProvider } from "./testing/fake-ai-provider";

// Feature: clayos-birth, Property 4: The API key never leaks
// **Validates: Requirements 14.6**

const NOW = new Date("2026-03-04T10:00:00.000Z");
const VAR_NAME = ["ANTHROPIC", "API", "KEY"].join("_");

const REASONS: ProviderFailureReason[] = [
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

/** A secret that cannot collide with ordinary words in a body. */
const arbKey = fc.stringMatching(/^[A-Za-z0-9_-]{16,40}$/).map((s) => `sk-fixture-${s}`);

interface EndpointInput {
  text: string;
  embedKeyInText: boolean;
  own: boolean;
  reason: ProviderFailureReason;
  leadIn: string;
  trailer: string;
  nameInMessage: boolean;
}

const arbEndpointInput: fc.Arbitrary<EndpointInput> = fc.record({
  text: fc.stringMatching(/^[a-z][a-z ]{2,60}$/).map((s) => `zz ${s}`),
  embedKeyInText: fc.boolean(),
  own: fc.boolean(),
  reason: fc.constantFrom(...REASONS),
  leadIn: fc.stringMatching(/^[a-z ]{0,20}$/),
  trailer: fc.stringMatching(/^[a-z ]{0,20}$/),
  nameInMessage: fc.boolean(),
});

function failureMessage(input: EndpointInput, key: string): string {
  const name = input.nameInMessage ? ` ${VAR_NAME}=` : " ";
  return `${input.leadIn}${name}${key}${input.trailer}`;
}

function envFor(key: string): ServerEnv {
  return { apiKey: key, primaryModel: "fake-primary", fallbackModel: "fake-fallback", cacheOnly: false };
}

const SNAPSHOT: NewsSnapshot = {
  fetchedAt: "2026-03-01T00:00:00.000Z",
  stories: [
    { id: "1", title: "Fixture story", summary: "A fixture.", source: "example.test", url: "https://example.test/a" },
  ],
};

function assertClean(label: string, text: string, key: string): void {
  expect(text.includes(key), `${label} contains the key`).toBe(false);
  expect(text.includes(VAR_NAME), `${label} contains the variable name`).toBe(false);
}

describe("Property 4: the API key never leaks", () => {
  it("birth, news and health bodies and log lines never carry the key or its name", async () => {
    await fc.assert(
      fc.asyncProperty(arbKey, arbEndpointInput, async (key, input) => {
        const lines: string[] = [];
        const log = (line: string): void => {
          lines.push(line);
        };
        const message = failureMessage(input, key);
        const clock = fixedClock(NOW);
        const env = envFor(key);

        // Birth: the provider fails with a message that embeds the key.
        const failure: ProviderResult = { kind: "failure", reason: input.reason, message };
        const ai = new FakeAiProvider([failure, failure, failure, failure]);
        const profileId = input.own ? "own-0123456789abcdef" : DEMO_PROFILE_ID;
        const text = input.embedKeyInText ? `${input.text} ${key} ${VAR_NAME}` : input.text;
        const birth = await handleBirth(
          new Request("https://clayos.test/api/birth", {
            method: "POST",
            body: JSON.stringify({ text, profileId, collections: [] }),
          }),
          {
            env,
            clock,
            random: createRandom(7),
            usage: new InMemoryUsageStore(),
            ai,
            cache: [],
            log,
            ip: "203.0.113.7",
          },
        );
        assertClean("birth body", await birth.text(), key);

        // News: the live fetch fails with the key in its message.
        const news = await handleNews(
          new Request("https://clayos.test/api/news"),
          message,
        );
        assertClean("news body", await news.text(), key);

        // Health: the model lookup fails with the key in its message.
        const health = await handleHealth(new Request("https://clayos.test/api/health"), {
          env,
          clock,
          usage: new InMemoryUsageStore(),
          lookup: () => Promise.reject(new Error(message)),
          reachability: new ReachabilityCache(),
        });
        assertClean("health body", await health.text(), key);

        for (const line of lines) assertClean("log line", line, key);
        expect(lines.length).toBeGreaterThan(0);
      }),
      { numRuns: 100 },
    );
  });
});

async function handleNews(request: Request, message: string): Promise<Response> {
  const { handleNews: run } = await import("../_news/handle-news");
  return run(request, {
    clock: fixedClock(NOW),
    fetch: () => Promise.reject(new Error(message)),
    store: createNewsStore(),
    snapshot: SNAPSHOT,
  });
}
