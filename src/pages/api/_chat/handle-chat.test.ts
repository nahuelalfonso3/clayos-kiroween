import { describe, expect, it } from "vitest";
import { DEMO_PROFILE_ID } from "../../../core/store";
import { fixedClock } from "../../../core/time/clock";
import type { ProviderResult } from "../_ai/ai-provider";
import type { ServerEnv } from "../_ai/server-env";
import { FakeAiProvider } from "../_ai/testing/fake-ai-provider";
import { TypedErrorSchema } from "../_birth/birth-answer";
import { DEMO_DAILY_CEILING, MUTATION_DAILY_CAP } from "../_guard/spend-guard";
import { InMemoryUsageStore } from "../_guard/usage-store";
import { ChatAnswerSchema } from "./chat-request";
import { CHAT_MAX_TOKENS, CHAT_TIMEOUT_MS, handleChat, type ChatHandlerDeps } from "./handle-chat";

// Example tests for the chat endpoint (Requirements 4.3, 8.1). Fakes only: no network, no .env.

const NOW = new Date("2026-02-03T10:00:00.000Z");
const OWN_PROFILE = "own-0123456789abcdef";
const IP = "203.0.113.7";
const KEY = "test-key-not-real";
const ENV: ServerEnv = { apiKey: KEY, primaryModel: "primary", fallbackModel: "fallback", cacheOnly: false };
const SECRET = "secret-message-text about my water";

const okResult: ProviderResult = {
  kind: "answer",
  answer: {
    model: "primary",
    text: JSON.stringify({ reply: "Drink more water. Want to make it an app?", suggestApp: true }),
  },
};

function post(body: unknown): Request {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function valid(profileId: string = OWN_PROFILE, content: string = SECRET): Request {
  return post({ profileId, lang: "en", messages: [{ role: "user", content }] });
}

function setup(over: Partial<ChatHandlerDeps> = {}) {
  const usage = new InMemoryUsageStore();
  const ai = new FakeAiProvider(Array.from({ length: 400 }, () => okResult));
  const lines: string[] = [];
  const deps: ChatHandlerDeps = {
    env: ENV,
    clock: fixedClock(NOW),
    usage,
    ai,
    log: (line) => lines.push(line),
    ip: IP,
    ...over,
  };
  return { deps, usage, ai, lines };
}

async function code(response: Response): Promise<string> {
  return TypedErrorSchema.parse(await response.json()).code;
}

describe("handleChat", () => {
  it("answers a valid request with a reply and calls the model with the set bounds", async () => {
    const { deps, ai } = setup();
    const res = await handleChat(valid(), deps);
    expect(res.status).toBe(200);
    const body = ChatAnswerSchema.parse(await res.json());
    expect(body).toEqual({ reply: "Drink more water. Want to make it an app?", suggestApp: true });
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]!.maxTokens).toBe(CHAT_MAX_TOKENS);
    expect(ai.calls[0]!.timeoutMs).toBe(CHAT_TIMEOUT_MS);
  });

  it("answers 400 for a bad body, an unknown field, an assistant-last thread and too many messages", async () => {
    const { deps, ai } = setup();
    const user = { role: "user", content: "hi" };
    const bad: unknown[] = [
      "not json",
      { profileId: OWN_PROFILE, lang: "en", messages: [user], extra: 1 },
      { profileId: OWN_PROFILE, lang: "fr", messages: [user] },
      { profileId: OWN_PROFILE, lang: "en", messages: [] },
      { profileId: OWN_PROFILE, lang: "en", messages: [{ role: "assistant", content: "hi" }] },
      { profileId: OWN_PROFILE, lang: "en", messages: [{ role: "user", content: "   " }] },
      { profileId: OWN_PROFILE, lang: "en", messages: Array.from({ length: 9 }, () => user) },
      { profileId: "someone-else", lang: "en", messages: [user] },
    ];
    for (const body of bad) {
      const res = await handleChat(post(body), deps);
      expect(res.status).toBe(400);
      expect(await code(res)).toBe("invalid_input");
    }
    expect(ai.calls).toHaveLength(0);
  });

  it("answers 405 for GET", async () => {
    const { deps } = setup();
    const res = await handleChat(new Request("http://localhost/api/chat"), deps);
    expect(res.status).toBe(405);
    expect(await code(res)).toBe("method_not_allowed");
  });

  it("answers a typed cache_only error with no key, without calling the model", async () => {
    const { deps, ai } = setup({ env: { ...ENV, apiKey: "" }, ai: FakeAiProvider.throwing() });
    const res = await handleChat(valid(), deps);
    expect(res.status).toBe(503);
    expect(await code(res)).toBe("cache_only");
    expect((ai as FakeAiProvider).calls).toHaveLength(0);
  });

  it("answers cache_only when the model fails or answers something unreadable", async () => {
    const failing = setup({ ai: new FakeAiProvider([{ kind: "failure", reason: "unknown", message: "x" }]) });
    expect(await code(await handleChat(valid(), failing.deps))).toBe("cache_only");
    const garbled = setup({
      ai: new FakeAiProvider([{ kind: "answer", answer: { model: "primary", text: "{\"nope\":1}" } }]),
    });
    expect(await code(await handleChat(valid(), garbled.deps))).toBe("cache_only");
  });

  it("respects the profile's daily cap and the demo ceiling", async () => {
    const demo = setup();
    for (let i = 0; i < DEMO_DAILY_CEILING; i += 1) demo.usage.recordProfile(DEMO_PROFILE_ID, NOW);
    const res = await handleChat(valid(DEMO_PROFILE_ID), demo.deps);
    expect(res.status).not.toBe(200);
    expect(await code(res)).toBe("cache_only");
    expect(demo.ai.calls).toHaveLength(0);
  });

  it("rejects the profile's next chat with daily_cap_reached from another address", async () => {
    const { deps, usage } = setup();
    for (let i = 0; i < MUTATION_DAILY_CAP; i += 1) {
      usage.recordModelBound(OWN_PROFILE, `10.0.0.${i}`, NOW, "mutation");
    }
    const res = await handleChat(valid(), { ...deps, ip: "10.9.9.9" });
    expect(await code(res)).toBe("daily_cap_reached");
  });

  it("never logs message content or the key, only lengths", async () => {
    const { deps, lines } = setup();
    await handleChat(valid(), deps);
    await handleChat(post({ profileId: OWN_PROFILE, lang: "en", messages: [{ role: "user", content: SECRET }], x: 1 }), deps);
    expect(lines.length).toBeGreaterThan(0);
    const all = lines.join("\n");
    expect(all).not.toContain("secret-message-text");
    expect(all).not.toContain(KEY);
    expect(all).toContain(`"bytes":${SECRET.length}`);
  });
});
