import { describe, expect, it } from "vitest";
import type { PieceCache } from "../../../core/pieces";
import { PASSING_PIECE, REJECTED_PIECES } from "../../../core/pieces/testing";
import { DEMO_PROFILE_ID } from "../../../core/store";
import { fixedClock, type Clock } from "../../../core/time/clock";
import type { AiProvider, ProviderInput, ProviderResult } from "../_ai/ai-provider";
import type { ServerEnv } from "../_ai/server-env";
import { FakeAiProvider } from "../_ai/testing/fake-ai-provider";
import { PIECE_DAILY_CAP } from "../_guard/spend-guard";
import { endOfUtcDay, InMemoryUsageStore } from "../_guard/usage-store";
import { PIECE_ERROR_CODES, PieceAnswerSchema } from "./piece-answer";
import { handlePiece, type PieceHandlerDeps } from "./handle-piece";
import { PIECE_MAX_BODY_BYTES } from "./piece-request";
import { PIECE_CALL_MS, PIECE_MAX_TOKENS, PIECE_TIMEOUT_MS } from "./piece-pipeline";
import { PIECE_TIMEOUT_MS as CLIENT_PIECE_TIMEOUT_MS } from "../../../ai/piece-client";

// Example tests for the piece endpoint (Requirements 10.1-10.6). Fakes only: no network, no .env.

const NOW = new Date("2026-02-03T10:00:00.000Z");
const OWN_PROFILE = "own-0123456789abcdef";
const FAKE_KEY = "sk-ant-fake-key-for-tests-0123456789";
const ENV: ServerEnv = {
  apiKey: FAKE_KEY,
  primaryModel: "primary",
  fallbackModel: "fallback",
  cacheOnly: false,
};

const CACHED_TEXT = "A sketch pad I can draw on";
const CACHE: PieceCache = [
  {
    requests: [CACHED_TEXT],
    piece: {
      ...PASSING_PIECE,
      recordedWith: "fixture-model",
      recordedAt: "2026-01-01T00:00:00.000Z",
    },
  },
];

const COLLECTIONS = [
  { name: "sketches", fields: ["title", "note"], systemSource: false },
  { name: "news", fields: ["title", "url"], systemSource: true },
];

const reply = (output: unknown, model = "primary"): ProviderResult => ({
  kind: "answer",
  answer: { text: JSON.stringify(output), model },
});
const good = reply({ name: "Sketch pad", html: PASSING_PIECE.html });
const bad = reply({ name: "Sketch pad", html: REJECTED_PIECES["external-load"].html });

function post(body: unknown, init: RequestInit = {}): Request {
  return new Request("http://localhost/api/piece", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    ...init,
  });
}

function valid(text: string, profileId: string = DEMO_PROFILE_ID, collections = COLLECTIONS): Request {
  return post({ text, profileId, needs: "A canvas to draw on", collections });
}

function setup(over: Partial<PieceHandlerDeps> = {}) {
  const usage = new InMemoryUsageStore();
  const ai = new FakeAiProvider([good, good, good]);
  const logs: string[] = [];
  const deps: PieceHandlerDeps = {
    env: ENV,
    clock: fixedClock(NOW),
    usage,
    ai,
    cache: CACHE,
    log: (line) => logs.push(line),
    ip: "203.0.113.7",
    ...over,
  };
  return { deps, usage, ai: deps.ai as FakeAiProvider, logs };
}

async function code(response: Response): Promise<string> {
  const body = (await response.json()) as { code: string; message: string };
  expect(PIECE_ERROR_CODES).toContain(body.code);
  return body.code;
}

describe("handlePiece request validation", () => {
  it("answers 405 for GET", async () => {
    const { deps } = setup();
    const res = await handlePiece(new Request("http://localhost/api/piece"), deps);
    expect(res.status).toBe(405);
    expect(await code(res)).toBe("method_not_allowed");
  });

  it("answers 413 for an oversized body before parsing it", async () => {
    const { deps, ai } = setup({ ai: FakeAiProvider.throwing() });
    const res = await handlePiece(post("x".repeat(PIECE_MAX_BODY_BYTES + 1)), deps);
    expect(res.status).toBe(413);
    expect(await code(res)).toBe("too_large");
    expect(ai.calls).toHaveLength(0);
  });

  it("answers 400 for an unknown field, a missing needs, a bad profile and non-JSON", async () => {
    const { deps } = setup();
    const base = { text: "A sketch", profileId: DEMO_PROFILE_ID, needs: "canvas", collections: [] };
    for (const body of [
      { ...base, extra: 1 },
      { text: base.text, profileId: base.profileId, collections: [] },
      { ...base, profileId: "someone-else" },
      "{nope",
    ]) {
      const res = await handlePiece(post(body), deps);
      expect(res.status).toBe(400);
      expect(await code(res)).toBe("invalid_input");
    }
  });
});

describe("handlePiece model limits", () => {
  it("asks the provider for the piece output cap and a per-call timeout within the budget", async () => {
    const { deps, ai } = setup();
    const res = await handlePiece(valid("A habit wheel"), deps);
    expect(res.status).toBe(200);
    expect(ai.calls[0]!.maxTokens).toBe(PIECE_MAX_TOKENS);
    expect(ai.calls[0]!.timeoutMs).toBe(PIECE_CALL_MS);
    expect(PIECE_CALL_MS * 2).toBeLessThanOrEqual(PIECE_TIMEOUT_MS);
    expect(PIECE_TIMEOUT_MS).toBeLessThan(CLIENT_PIECE_TIMEOUT_MS);
  });
});
describe("handlePiece cache and guards", () => {
  it("answers a Piece_Cache hit with no provider call and no usage count, even in Cache_Only_Mode", async () => {
    const { deps, usage, ai } = setup({ ai: FakeAiProvider.throwing(), env: { ...ENV, cacheOnly: true } });
    const res = await handlePiece(valid("  a sketch pad I can draw on! "), deps);
    expect(res.status).toBe(200);
    const answer = PieceAnswerSchema.parse(await res.json());
    expect(answer.origin).toBe("cache");
    expect(answer.piece.id).toBe(PASSING_PIECE.id);
    expect(answer.piece).not.toHaveProperty("recordedAt");
    expect(ai.calls).toHaveLength(0);
    expect(usage.countProfileToday(DEMO_PROFILE_ID, NOW)).toBe(0);
  });

  it("answers cache_only 503 on a miss in Cache_Only_Mode", async () => {
    const { deps, ai } = setup({ env: { ...ENV, cacheOnly: true } });
    const res = await handlePiece(valid("A habit wheel"), deps);
    expect(res.status).toBe(503);
    expect(await code(res)).toBe("cache_only");
    expect(ai.calls).toHaveLength(0);
  });

  it("gives the sixth Own_Profile piece of the day daily_cap_reached, without counting births", async () => {
    const { deps, usage, ai } = setup({ ai: new FakeAiProvider(Array.from({ length: 10 }, () => good)) });
    usage.recordProfile(OWN_PROFILE, NOW, "birth");
    for (let i = 0; i < PIECE_DAILY_CAP; i += 1) {
      expect((await handlePiece(valid(`A piece number ${i}`, OWN_PROFILE), deps)).status).toBe(200);
    }
    const res = await handlePiece(valid("A piece number 6", OWN_PROFILE), deps);
    expect(res.status).toBe(429);
    expect(await code(res)).toBe("daily_cap_reached");
    expect(ai.calls).toHaveLength(PIECE_DAILY_CAP);
    expect(usage.countProfileToday(OWN_PROFILE, NOW, "piece")).toBe(PIECE_DAILY_CAP);
    expect(usage.countProfileToday(OWN_PROFILE, NOW, "birth")).toBe(1);
  });

  it("answers cache_only for the demo ceiling without entering Cache_Only_Mode", async () => {
    const { deps, usage, ai } = setup();
    for (let i = 0; i < 150; i += 1) usage.recordProfile(DEMO_PROFILE_ID, NOW);
    const res = await handlePiece(valid("A habit wheel"), deps);
    expect(res.status).toBe(503);
    expect(await code(res)).toBe("cache_only");
    expect(ai.calls).toHaveLength(0);
    expect(usage.cacheOnlyUntil()).toBeNull();
  });

  it("gives the 21st model-bound request from one IP a 429 with Retry-After, while a cache hit still answers", async () => {
    const { deps, usage, ai } = setup();
    for (let i = 0; i < 20; i += 1) usage.recordIp(deps.ip, NOW);
    const res = await handlePiece(valid("A habit wheel"), deps);
    expect(res.status).toBe(429);
    expect(await code(res)).toBe("rate_limited");
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(ai.calls).toHaveLength(0);
    expect((await handlePiece(valid(CACHED_TEXT), deps)).status).toBe(200);
  });
});

describe("handlePiece pipeline", () => {
  it("answers a good first answer as model, with the id derived from the request", async () => {
    const { deps, ai, usage } = setup();
    const res = await handlePiece(valid("A habit wheel"), deps);
    expect(res.status).toBe(200);
    const answer = PieceAnswerSchema.parse(await res.json());
    expect(answer.origin).toBe("model");
    expect(answer.piece.id.endsWith("-piece")).toBe(true);
    expect(ai.calls).toHaveLength(1);
    expect(usage.countProfileToday(DEMO_PROFILE_ID, NOW, "piece")).toBe(1);
  });

  it("repairs once after a first answer failing pieceCheck, with codes only", async () => {
    const { deps, ai } = setup({ ai: new FakeAiProvider([bad, good]) });
    const res = await handlePiece(valid("A habit wheel"), deps);
    expect(res.status).toBe(200);
    expect(PieceAnswerSchema.parse(await res.json()).origin).toBe("model");
    expect(ai.calls).toHaveLength(2);
    expect(ai.calls[1]?.requestContext).toContain("external-load");
  });

  it("answers piece_rejected after two failing answers", async () => {
    const { deps, ai } = setup({ ai: new FakeAiProvider([bad, bad, good]) });
    const res = await handlePiece(valid("A habit wheel"), deps);
    expect(res.status).toBe(502);
    expect(await code(res)).toBe("piece_rejected");
    expect(ai.calls).toHaveLength(2);
  });

  it("rejects an answer that writes a system source or an unoffered collection", async () => {
    const sys = reply({ name: "X", html: PASSING_PIECE.html, writes: "news" });
    const { deps } = setup({ ai: new FakeAiProvider([sys, sys]) });
    const res = await handlePiece(valid("A habit wheel"), deps);
    expect(await code(res)).toBe("piece_rejected");
  });

  it("does not repair when less than 25 s of the budget remain", async () => {
    let t = NOW.getTime();
    const clock: Clock = { now: () => new Date(t) };
    const inner = new FakeAiProvider([bad, good]);
    const slow: AiProvider = {
      complete: async (input: ProviderInput) => {
        t += PIECE_TIMEOUT_MS - 20_000;
        return inner.complete(input);
      },
    };
    const { deps } = setup({ ai: slow, clock });
    const res = await handlePiece(valid("A habit wheel"), deps);
    expect(await code(res)).toBe("piece_rejected");
    expect(inner.calls).toHaveLength(1);
  });

  it("sends a Request_Context with names and fields only, never record values", async () => {
    const { deps, ai } = setup();
    await handlePiece(valid("A habit wheel"), deps);
    const context = ai.calls[0]?.requestContext ?? "";
    expect(context).toContain("sketches");
    expect(context).toContain("note");
    expect(context).toContain("A habit wheel");
    const withRecords = post({
      text: "A habit wheel",
      profileId: DEMO_PROFILE_ID,
      needs: "x",
      collections: [{ ...COLLECTIONS[0], records: [{ title: "secret" }] }],
    });
    expect((await handlePiece(withRecords, deps)).status).toBe(400);
    expect(context).not.toContain("secret");
  });

  it("answers model_unavailable when the model fails", async () => {
    const fail: ProviderResult = { kind: "failure", reason: "unknown", message: "down" };
    const { deps } = setup({ ai: new FakeAiProvider([fail]) });
    const res = await handlePiece(valid("A habit wheel"), deps);
    expect(res.status).toBe(502);
    expect(await code(res)).toBe("model_unavailable");
  });

  it("enters Cache_Only_Mode until the end of the UTC day after an auth failure", async () => {
    const auth: ProviderResult = { kind: "failure", reason: "auth", message: "bad credentials" };
    const { deps, usage } = setup({ ai: new FakeAiProvider([auth, auth]) });
    expect((await handlePiece(valid("A habit wheel"), deps)).status).toBe(502);
    expect(usage.cacheOnlyUntil()?.getTime()).toBe(endOfUtcDay(NOW).getTime());
    const second = await handlePiece(valid("Another idea"), deps);
    expect(second.status).toBe(503);
    expect(await code(second)).toBe("cache_only");
  });

  it("never shows the key, a stack or the html in a body or a log line", async () => {
    const fail: ProviderResult = {
      kind: "failure",
      reason: "auth",
      message: `Error at stack ${FAKE_KEY}`,
    };
    const { deps, logs } = setup({ ai: new FakeAiProvider([fail]) });
    const bodies: string[] = [];
    for (const req of [
      valid("A habit wheel"),
      valid("A habit wheel"),
      new Request("http://localhost/api/piece"),
      post("{nope"),
    ]) {
      bodies.push(await (await handlePiece(req, deps)).text());
    }
    const hit = await (await handlePiece(valid(CACHED_TEXT), deps)).text();
    for (const text of [...bodies, ...logs]) {
      expect(text).not.toContain(FAKE_KEY);
      expect(text).not.toMatch(/\bat \S+ \(|stack/i);
    }
    expect(hit).not.toContain(FAKE_KEY);
    for (const line of logs) {
      expect(line).not.toContain(PASSING_PIECE.html);
      expect(line).not.toContain("A habit wheel");
    }
    expect(logs.length).toBeGreaterThan(0);
  });
});
