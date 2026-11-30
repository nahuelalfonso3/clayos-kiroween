import { afterEach, describe, expect, it, vi } from "vitest";
import { genomeContentKey } from "../../../core/evolution/content-key";
import type { AppGenome } from "../../../core/genome";
import { fixedClock } from "../../../core/time/clock";
import { createRandom } from "../../../core/time/random";
import { DEMO_GENOMES } from "../../../demo/genomes";
import { DEMO_STORE_SCHEMA } from "../../../demo/store-schema";
import type { AiProvider, ProviderResult } from "../_ai/ai-provider";
import { FakeAiProvider } from "../_ai/testing/fake-ai-provider";
import { MutationAnswerSchema } from "./mutation-answer";
import {
  runMutation,
  type MutationDeps,
  type MutationInput,
} from "./mutation-pipeline";
import { buildMutationContext, MUTATION_FIXED_PROMPT } from "./prompt";
import { FIXTURE_MUTATION_CACHE } from "./testing/fixture-mutation-cache";

// Example tests for the mutation ladder (Requirements 8.2-8.9). Fixtures only: no network,
// no .env, no src/demo/cache files.

const NOW = new Date("2026-02-03T04:05:06.000Z");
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

const INPUT: MutationInput = {
  genome: SPENDING,
  fitness: FITNESS,
  collections: DEMO_STORE_SCHEMA,
  nextVersion: 2,
};

function deps(ai: AiProvider, extra: Partial<MutationDeps> = {}): MutationDeps {
  return {
    ai,
    clock: fixedClock(NOW),
    random: createRandom(1),
    cache: [],
    fixedPrompt: "fixed prompt",
    ...extra,
  };
}

/** The wire form of the fixture's accepted changeProp for the spending demo genome. */
const fixtureEntry = FIXTURE_MUTATION_CACHE.find(
  (e) => e.contentKey === genomeContentKey(SPENDING),
);
if (!fixtureEntry || fixtureEntry.proposal.operator.op !== "changeProp") {
  throw new Error("fixture changeProp entry for the spending genome is missing");
}
const op = fixtureEntry.proposal.operator;

function wire(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    operator: {
      op: "changeProp",
      blockId: op.blockId,
      key: op.key,
      valueJson: JSON.stringify(op.value),
    },
    hypothesis: "A small change to one prop should save a step.",
    nickname: "Fixture tweak",
    ...overrides,
  };
}

function answer(output: unknown, model = "primary"): ProviderResult {
  return {
    kind: "answer",
    answer: { text: typeof output === "string" ? output : JSON.stringify(output), model },
  };
}

describe("runMutation", () => {
  it("answers an accepted proposal with origin model", async () => {
    const ai = new FakeAiProvider([answer(wire())]);
    const { answer: a, failures } = await runMutation(INPUT, deps(ai, { primaryModel: "primary" }));
    expect(MutationAnswerSchema.safeParse(a).success).toBe(true);
    expect(a.kind).toBe("mutated");
    if (a.kind === "mutated") {
      expect(a.origin).toBe("model");
      expect(a.candidate.parents).toEqual([SPENDING.id]);
    }
    expect(failures).toEqual([]);
    expect(ai.calls).toHaveLength(1);
  });

  it("reports origin fallback-model when another model answered", async () => {
    const ai = new FakeAiProvider([answer(wire(), "fallback")]);
    const { answer: a } = await runMutation(INPUT, deps(ai, { primaryModel: "primary" }));
    expect(a.kind === "mutated" && a.origin).toBe("fallback-model");
  });

  it("repairs invalid JSON once, carrying the reason", async () => {
    const ai = new FakeAiProvider([answer("not json"), answer(wire())]);
    const { answer: a } = await runMutation(INPUT, deps(ai));
    expect(ai.calls).toHaveLength(2);
    expect(ai.calls[1]?.requestContext).toContain("rejected");
    expect(ai.calls[1]?.requestContext).toContain("not valid JSON");
    expect(ai.calls[1]?.requestContext).toContain("not json");
    expect(a.kind === "mutated" && a.origin).toBe("model");
  });

  it("repairs a schema failure once, carrying the reason", async () => {
    const ai = new FakeAiProvider([answer({ bogus: true }), answer(wire())]);
    const { answer: a } = await runMutation(INPUT, deps(ai));
    expect(ai.calls).toHaveLength(2);
    expect(ai.calls[1]?.requestContext).toContain("Problems:");
    expect(a.kind).toBe("mutated");
  });

  it("repairs a discarded proposal once, carrying the discard reason", async () => {
    const discarded = wire({
      operator: { op: "removeBlock", blockId: "no-such-block" },
    });
    const ai = new FakeAiProvider([answer(discarded), answer(wire())]);
    const { answer: a } = await runMutation(INPUT, deps(ai));
    expect(ai.calls).toHaveLength(2);
    expect(ai.calls[1]?.requestContext).toContain("discarded");
    expect(a.kind).toBe("mutated");
  });

  it("falls to an accepted fixture entry when the repair fails too", async () => {
    const ai = new FakeAiProvider([answer("nope"), answer("still nope")]);
    const { answer: a } = await runMutation(INPUT, deps(ai, { cache: FIXTURE_MUTATION_CACHE }));
    expect(ai.calls).toHaveLength(2);
    expect(a.kind === "mutated" && a.origin).toBe("cache");
  });

  it("answers none when the repair fails and the cache has no entry", async () => {
    const ai = new FakeAiProvider([answer("nope"), answer("still nope")]);
    const { answer: a } = await runMutation(INPUT, deps(ai));
    expect(a).toEqual({ kind: "none" });
    expect(ai.calls).toHaveLength(2);
  });

  it("never makes more than two calls, even with a script of failures", async () => {
    const ai = new FakeAiProvider([answer("a"), answer("b"), answer(wire()), answer(wire())]);
    await runMutation(INPUT, deps(ai));
    expect(ai.calls.length).toBeLessThanOrEqual(2);
  });

  it("treats a 201-character Hypothesis as invalid", async () => {
    const ai = new FakeAiProvider([answer(wire({ hypothesis: "h".repeat(201) })), answer("x")]);
    const { answer: a } = await runMutation(INPUT, deps(ai));
    expect(a).toEqual({ kind: "none" });
    expect(ai.calls[1]?.requestContext).toContain("hypothesis");
  });

  it("accepts a 200-character Hypothesis", async () => {
    const ai = new FakeAiProvider([answer(wire({ hypothesis: "h".repeat(200) }))]);
    const { answer: a } = await runMutation(INPUT, deps(ai));
    expect(a.kind).toBe("mutated");
  });

  it("treats a 25-character Nickname as invalid", async () => {
    const ai = new FakeAiProvider([answer(wire({ nickname: "n".repeat(25) })), answer("x")]);
    const { answer: a } = await runMutation(INPUT, deps(ai));
    expect(a).toEqual({ kind: "none" });
    expect(ai.calls[1]?.requestContext).toContain("nickname");
  });

  it("records a Provider_Failure and falls to none without repairing", async () => {
    const ai = new FakeAiProvider([{ kind: "failure", reason: "auth", message: "bad key" }]);
    const { answer: a, failures } = await runMutation(INPUT, deps(ai));
    expect(a).toEqual({ kind: "none" });
    expect(failures).toEqual(["auth"]);
    expect(ai.calls).toHaveLength(1);
  });
});

describe("runMutation timeout", () => {
  afterEach(() => vi.useRealTimers());

  it("cuts a provider that never resolves at 45 seconds", async () => {
    vi.useFakeTimers();
    const ai: AiProvider = { complete: () => new Promise<ProviderResult>(() => {}) };
    let settled = false;
    const pending = runMutation(INPUT, deps(ai)).then((r) => {
      settled = true;
      return r;
    });
    await vi.advanceTimersByTimeAsync(44_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const { answer: a, failures } = await pending;
    expect(a).toEqual({ kind: "none" });
    expect(failures).toEqual(["timeout"]);
  });
});

describe("mutation prompt", () => {
  it("holds only the genome, the fitness and the collections", () => {
    const context = buildMutationContext({
      genome: SPENDING,
      fitness: FITNESS,
      collections: [
        ...DEMO_STORE_SCHEMA,
        { name: "specimens", fields: ["secret"], systemSource: false },
      ],
    });
    expect(context).toContain(SPENDING.id);
    expect(context).toContain("Fitness_Summary:");
    expect(context).toContain("Store_Schema:");
    expect(context).not.toContain("specimens");
    expect(context).not.toContain("secret");
    expect(context).not.toMatch(/profileId|ipAddress|"records"/);
  });

  it("keeps MUTATION_FIXED_PROMPT identical across two context builds", () => {
    const before = MUTATION_FIXED_PROMPT;
    buildMutationContext(INPUT);
    buildMutationContext({ ...INPUT, fitness: { ...FITNESS, taskCount: 9 } });
    expect(MUTATION_FIXED_PROMPT).toBe(before);
  });

  it("passes the fixed prompt through to the provider unchanged", async () => {
    const ai = new FakeAiProvider([answer(wire())]);
    await runMutation(INPUT, deps(ai, { fixedPrompt: MUTATION_FIXED_PROMPT }));
    expect(ai.calls[0]?.fixedPrompt).toBe(MUTATION_FIXED_PROMPT);
    expect(ai.calls[0]?.requestContext).not.toContain(MUTATION_FIXED_PROMPT);
  });
});
