import { afterEach, describe, expect, it, vi } from "vitest";
import type { CollectionSchema } from "../../../core/store";
import { createRandom } from "../../../core/time/random";
import { fixedClock } from "../../../core/time/clock";
import type { AiProvider, ProviderResult } from "../_ai/ai-provider";
import { FakeAiProvider } from "../_ai/testing/fake-ai-provider";
import { BirthAnswerSchema } from "./birth-answer";
import { runBirth, type BirthDeps } from "./birth-pipeline";
import { BIRTH_TEMPLATES } from "./birth-templates";
import type { ResponseCache } from "./response-cache";
import { stamp } from "./stamping";

// Example tests for the classification paths (Requirements 2.6, 8.1-8.3, 9.3, 9.4, 9.6, 9.7,
// 10.1, 10.2, 11.1, 11.2, 12.2). Fixtures only: no network, no .env, no src/demo/cache files.

const SCHEMA: CollectionSchema[] = [
  { name: "expenses", fields: ["amount", "note"], systemSource: false },
  { name: "news", fields: ["title", "summary", "source", "url"], systemSource: true },
];

const NOW = new Date("2026-02-03T04:05:06.000Z");

function deps(ai: AiProvider, extra: Partial<BirthDeps> = {}): BirthDeps {
  return {
    ai,
    clock: fixedClock(NOW),
    random: createRandom(1),
    cache: [],
    fixedPrompt: "fixed prompt",
    ...extra,
  };
}

const blocks = [
  {
    id: "log",
    type: "form",
    propsJson: JSON.stringify({ fields: [{ name: "note", kind: "free-text" }] }),
    writes: "expenses",
  },
  { id: "list", type: "list", propsJson: "{}", reads: "expenses" },
];

const built = {
  template: "log",
  species: "spending",
  purpose: "Log an expense and see the list",
  blocks,
};

const buildable = { classification: "buildable", ...built };
const partly = { classification: "partly buildable", ...built, missing: "I have no bank connection." };
const notYet = {
  classification: "not yet",
  explanation: "I'd need a messaging piece for that.",
  needs: "A messaging piece.",
  closest: "A contact list with quick-call buttons.",
};

function answer(output: unknown, model = "primary"): ProviderResult {
  return { kind: "answer", answer: { text: typeof output === "string" ? output : JSON.stringify(output), model } };
}

describe("runBirth classification paths", () => {
  it("answers a buildable output with origin model", async () => {
    const ai = new FakeAiProvider([answer(buildable)]);
    const { answer: a, failures } = await runBirth({ text: "Track what I spend", schema: SCHEMA }, deps(ai, { primaryModel: "primary" }));
    expect(BirthAnswerSchema.safeParse(a).success).toBe(true);
    expect(a.classification).toBe("buildable");
    expect(a.origin).toBe("model");
    expect(failures).toEqual([]);
    expect(ai.calls).toHaveLength(1);
    if (a.classification !== "not yet") {
      expect(a.genome.id).toBe("spending-v1");
      expect(a.missing).toBeUndefined();
    }
  });

  it("answers a partly buildable output with its missing sentence", async () => {
    const ai = new FakeAiProvider([answer(partly)]);
    const { answer: a } = await runBirth({ text: "Track what I spend", schema: SCHEMA }, deps(ai));
    expect(a.classification).toBe("partly buildable");
    if (a.classification === "partly buildable") expect(a.missing).toBe("I have no bank connection.");
    expect(a.origin).toBe("model");
  });

  it("answers a not yet output with no genome", async () => {
    const ai = new FakeAiProvider([answer(notYet)]);
    const { answer: a } = await runBirth({ text: "Chat with my friends", schema: SCHEMA }, deps(ai));
    expect(a.classification).toBe("not yet");
    expect("genome" in a).toBe(false);
    if (a.classification === "not yet") expect(a.closest).toBe("A contact list with quick-call buttons.");
    expect(a.origin).toBe("model");
  });

  it("reports origin fallback-model when another model answered", async () => {
    const ai = new FakeAiProvider([answer(buildable, "fallback")]);
    const { answer: a } = await runBirth({ text: "Track what I spend", schema: SCHEMA }, deps(ai, { primaryModel: "primary" }));
    expect(a.origin).toBe("fallback-model");
  });

  it("repairs a partly buildable output without missing, once", async () => {
    const { missing: _m, ...bad } = partly;
    const ai = new FakeAiProvider([answer({ ...bad }), answer(partly)]);
    const { answer: a } = await runBirth({ text: "Track what I spend", schema: SCHEMA }, deps(ai));
    expect(ai.calls).toHaveLength(2);
    expect(ai.calls[1]?.requestContext).toContain("rejected");
    expect(a.classification).toBe("partly buildable");
    expect(a.origin).toBe("model");
  });

  it("repairs a not yet output without closest, once", async () => {
    const { closest: _c, ...bad } = notYet;
    const ai = new FakeAiProvider([answer(bad), answer(notYet)]);
    const { answer: a } = await runBirth({ text: "Chat with my friends", schema: SCHEMA }, deps(ai));
    expect(ai.calls).toHaveLength(2);
    expect(a.classification).toBe("not yet");
  });

  it("falls to the template when a custom block is proposed and the repair is invalid", async () => {
    const custom = { ...buildable, blocks: [{ id: "x", type: "custom", propsJson: "{}" }] };
    const ai = new FakeAiProvider([answer(custom), answer("not json")]);
    const { answer: a } = await runBirth({ text: "Track what I spend", schema: SCHEMA }, deps(ai));
    expect(ai.calls).toHaveLength(2);
    expect(a.origin).toBe("fallback-template");
    expect(a.classification).toBe("buildable");
    if (a.classification !== "not yet") expect(a.genome.species).toBe("track-what-i-spend");
  });

  it("answers from a matching cache entry when the provider fails", async () => {
    const genome = stamp(BIRTH_TEMPLATES.log, { request: "Track what I spend", now: NOW });
    const cache: ResponseCache = [
      {
        requests: ["track what i spend."],
        answer: { classification: "buildable", genome, origin: "model" },
        recordedWith: "fixture-model",
        recordedAt: "2026-01-01T00:00:00.000Z",
      },
    ];
    const ai = new FakeAiProvider([{ kind: "failure", reason: "overloaded", message: "busy" }]);
    const { answer: a, failures } = await runBirth({ text: "Track what I spend!", schema: SCHEMA }, deps(ai, { cache }));
    expect(a.origin).toBe("cache");
    expect(failures).toEqual(["overloaded"]);
    expect(ai.calls).toHaveLength(1);
  });

  it("includes a proposed New_Collection", async () => {
    const newCollection = { name: "workouts", fields: ["minutes"], systemSource: false };
    const out = {
      ...buildable,
      newCollection,
      blocks: [
        { id: "log", type: "form", propsJson: JSON.stringify({ fields: [{ name: "minutes", kind: "free-text" }] }), writes: "workouts" },
        { id: "list", type: "list", propsJson: "{}", reads: "workouts" },
      ],
    };
    const ai = new FakeAiProvider([answer(out)]);
    const { answer: a } = await runBirth({ text: "Log my workouts", schema: SCHEMA }, deps(ai));
    expect(a.origin).toBe("model");
    if (a.classification !== "not yet") expect(a.newCollection).toEqual(newCollection);
  });
});

describe("runBirth timeout", () => {
  afterEach(() => vi.useRealTimers());

  it("cuts a provider that never resolves at 45 seconds", async () => {
    vi.useFakeTimers();
    const ai: AiProvider = { complete: () => new Promise<ProviderResult>(() => {}) };
    let settled = false;
    const pending = runBirth({ text: "Track what I spend", schema: SCHEMA }, deps(ai)).then((r) => {
      settled = true;
      return r;
    });
    await vi.advanceTimersByTimeAsync(44_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const { answer: a, failures } = await pending;
    expect(a.origin).toBe("fallback-template");
    expect(failures).toEqual(["timeout"]);
  });
});
