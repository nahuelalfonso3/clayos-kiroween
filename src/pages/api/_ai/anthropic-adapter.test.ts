import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { transformJSONSchema } from "@anthropic-ai/sdk/lib/transform-json-schema";
import {
  CALL_TIMEOUT_MS,
  createAnthropicAdapter,
  type AnthropicLikeClient,
} from "./anthropic-adapter";
import type { ProviderInput } from "./ai-provider";
import type { ServerEnv } from "./server-env";

const ENV: ServerEnv = {
  apiKey: "sk-test-key",
  primaryModel: "primary-model",
  fallbackModel: "fallback-model",
  cacheOnly: false,
};

const INPUT: ProviderInput = {
  fixedPrompt: "FIXED PROMPT",
  requestContext: "REQUEST CONTEXT",
  jsonSchema: {
    type: "object",
    properties: { name: { type: "string" } },
    required: ["name"],
  },
};

const okResponse = (text = '{"name":"x"}') => ({
  stop_reason: "end_turn",
  content: [{ type: "text", text }],
});

function mockClient(create: ReturnType<typeof vi.fn>): AnthropicLikeClient {
  return {
    messages: { create: create as unknown as AnthropicLikeClient["messages"]["create"] },
  };
}

describe("anthropic adapter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads the env at call time, not at creation", async () => {
    const create = vi.fn().mockResolvedValue(okResponse());
    let env = ENV;
    const adapter = createAnthropicAdapter({ env: () => env, client: mockClient(create) });
    await adapter.complete(INPUT);
    env = { ...ENV, primaryModel: "changed-model" };
    const result = await adapter.complete(INPUT);
    expect(create.mock.calls[0]![0].model).toBe("primary-model");
    expect(create.mock.calls[1]![0].model).toBe("changed-model");
    expect(result).toEqual({
      kind: "answer",
      answer: { text: '{"name":"x"}', model: "changed-model" },
    });
  });

  it("sends the system block with cache_control, then the user turn", async () => {
    const create = vi.fn().mockResolvedValue(okResponse());
    await createAnthropicAdapter({ env: ENV, client: mockClient(create) }).complete(INPUT);
    const body = create.mock.calls[0]![0];
    expect(body.system).toEqual([
      { type: "text", text: "FIXED PROMPT", cache_control: { type: "ephemeral" } },
    ]);
    expect(body.messages).toEqual([{ role: "user", content: "REQUEST CONTEXT" }]);
  });

  it("puts the transformed schema in output_config.format", async () => {
    const create = vi.fn().mockResolvedValue(okResponse());
    await createAnthropicAdapter({ env: ENV, client: mockClient(create) }).complete(INPUT);
    const body = create.mock.calls[0]![0];
    expect(body.output_config.format).toEqual({
      type: "json_schema",
      schema: transformJSONSchema(INPUT.jsonSchema as never),
    });
  });

  it("sends the per-call max_tokens and timeout when given, the old defaults otherwise", async () => {
    const create = vi.fn().mockResolvedValue(okResponse());
    const adapter = createAnthropicAdapter({ env: ENV, client: mockClient(create) });
    await adapter.complete(INPUT);
    await adapter.complete({ ...INPUT, maxTokens: 16_000, timeoutMs: 75_000 });
    expect(create.mock.calls[0]![0].max_tokens).toBe(4096);
    expect(create.mock.calls[0]![1].timeout).toBe(CALL_TIMEOUT_MS);
    expect(create.mock.calls[1]![0].max_tokens).toBe(16_000);
    expect(create.mock.calls[1]![1].timeout).toBe(75_000);
  });
  it("times out at the per-call timeoutMs when given", async () => {
    const create = vi.fn().mockImplementation(() => new Promise(() => {}));
    const pending = createAnthropicAdapter({ env: ENV, client: mockClient(create) }).complete({
      ...INPUT,
      timeoutMs: 30_000,
    });
    await vi.advanceTimersByTimeAsync(30_000);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await pending).toMatchObject({ kind: "failure", reason: "timeout" });
  });
  it("gives timeout when a call exceeds 20 seconds on both models", async () => {
    const create = vi.fn().mockImplementation(() => new Promise(() => {}));
    const pending = createAnthropicAdapter({ env: ENV, client: mockClient(create) }).complete(
      INPUT,
    );
    await vi.advanceTimersByTimeAsync(CALL_TIMEOUT_MS);
    await vi.advanceTimersByTimeAsync(CALL_TIMEOUT_MS);
    const result = await pending;
    expect(CALL_TIMEOUT_MS).toBe(20_000);
    expect(result).toMatchObject({ kind: "failure", reason: "timeout" });
  });

  it("makes one fallback call after an overloaded primary and reports the fallback model", async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("overloaded"), { status: 529 }))
      .mockResolvedValueOnce(okResponse());
    const result = await createAnthropicAdapter({ env: ENV, client: mockClient(create) }).complete(
      INPUT,
    );
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1]![0].model).toBe("fallback-model");
    expect(result).toMatchObject({ kind: "answer", answer: { model: "fallback-model" } });
  });

  it("reports the failure when the fallback also fails", async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("overloaded"), { status: 529 }))
      .mockRejectedValueOnce(Object.assign(new Error("gone"), { status: 404 }));
    const result = await createAnthropicAdapter({ env: ENV, client: mockClient(create) }).complete(
      INPUT,
    );
    expect(create).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ kind: "failure", reason: "model_not_found" });
  });

  it.each([
    ["auth", { status: 401 }, "auth"],
    ["spend_limit", { status: 402 }, "spend_limit"],
  ])("skips the fallback on %s", async (_name, props, reason) => {
    const create = vi.fn().mockRejectedValue(Object.assign(new Error("nope"), props));
    const result = await createAnthropicAdapter({ env: ENV, client: mockClient(create) }).complete(
      INPUT,
    );
    expect(create).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ kind: "failure", reason });
  });

  it("gives empty_output for a refusal", async () => {
    const create = vi.fn().mockResolvedValue({ stop_reason: "refusal", content: [] });
    const result = await createAnthropicAdapter({ env: ENV, client: mockClient(create) }).complete(
      INPUT,
    );
    expect(result).toMatchObject({ kind: "failure", reason: "empty_output" });
  });

  it("as implemented, retries the fallback once on an empty primary answer", async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce({ stop_reason: "refusal", content: [] })
      .mockResolvedValueOnce(okResponse());
    const result = await createAnthropicAdapter({ env: ENV, client: mockClient(create) }).complete(
      INPUT,
    );
    expect(create).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ kind: "answer", answer: { model: "fallback-model" } });
  });

  it("never leaks the API key in failure messages", async () => {
    const create = vi.fn().mockRejectedValue(Object.assign(new Error("bad key sk-test-key"), { status: 401 }));
    const result = await createAnthropicAdapter({ env: ENV, client: mockClient(create) }).complete(
      INPUT,
    );
    expect(JSON.stringify(result)).not.toContain("sk-test-key");
  });
});
