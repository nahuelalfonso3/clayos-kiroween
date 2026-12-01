import { afterEach, describe, expect, it, vi } from "vitest";
import { fixedClock } from "../../../core/time/clock";
import { createRandom } from "../../../core/time/random";
import { DEFAULT_VISUAL_GENOME } from "../../../core/visual/default";
import type { ProviderResult } from "../_ai/ai-provider";
import { FakeAiProvider } from "../_ai/testing/fake-ai-provider";
import { VISUAL_FIXED_PROMPT, buildVisualContext } from "./prompt";
import { FIXTURE_VISUAL_CACHE } from "./testing/fixture-visual-cache";
import { VisualAnswerSchema } from "./visual-answer";
import { VISUAL_DEMO_REQUEST } from "./visual-cache";
import { runVisual, type VisualDeps } from "./visual-pipeline";

// Requirements 8.2 to 8.9.

const PRIMARY = "primary-model";
const genome = DEFAULT_VISUAL_GENOME;

const reply = (value: unknown, model = PRIMARY): ProviderResult => ({
  kind: "answer",
  answer: { text: typeof value === "string" ? value : JSON.stringify(value), model },
});

const good = {
  changes: [{ path: "colors.accent", value: "#8A3F1E" }],
  name: "Deeper clay",
  reason: "A deeper accent reads warmer.",
};
const notAGene = { ...good, changes: [{ path: "colors.cursor", value: "#000000" }] };
const schemaFailure = { changes: "nope", name: "x", reason: "y" };
// type is locked on the default genome, so this candidate is rejected as `locked`.
const lockedChange = { ...good, changes: [{ path: "type.scale", value: 1.1 }] };

function makeDeps(ai: FakeAiProvider, over: Partial<VisualDeps> = {}): VisualDeps {
  return {
    ai,
    clock: fixedClock(new Date("2026-11-24T09:00:00Z")),
    random: createRandom(1),
    cache: [],
    fixedPrompt: VISUAL_FIXED_PROMPT,
    primaryModel: PRIMARY,
    ...over,
  };
}

const input = { genome, request: "warmer please" };

afterEach(() => {
  vi.useRealTimers();
});

describe("runVisual", () => {
  it("accepts a first answer with origin model", async () => {
    const ai = new FakeAiProvider([reply(good)]);
    const { answer } = await runVisual(input, makeDeps(ai));
    expect(answer.kind).toBe("mutated");
    if (answer.kind === "mutated") {
      expect(answer.origin).toBe("model");
      expect(answer.candidate.parents).toEqual([genome.id]);
    }
    expect(ai.calls).toHaveLength(1);
  });

  it("reports fallback-model when another model answered", async () => {
    const ai = new FakeAiProvider([reply(good, "backup-model")]);
    const { answer } = await runVisual(input, makeDeps(ai));
    expect(answer.kind === "mutated" && answer.origin).toBe("fallback-model");
  });

  it.each([
    ["invalid JSON", "{not json", "not valid JSON"],
    ["a schema failure", schemaFailure, "changes"],
    ["a non-gene path", notAGene, "colors.cursor is not a gene"],
    ["a rejected candidate", lockedChange, "locked"],
  ])("repairs once after %s, carrying the reason and previous output", async (_n, bad, reason) => {
    const ai = new FakeAiProvider([reply(bad), reply(good)]);
    const { answer } = await runVisual(input, makeDeps(ai));
    expect(ai.calls).toHaveLength(2);
    const repair = ai.calls[1]!.requestContext;
    expect(repair).toContain(reason);
    expect(repair).toContain(typeof bad === "string" ? bad : JSON.stringify(bad));
    expect(answer.kind).toBe("mutated");
  });

  it("falls to a matching fixture entry when the repair fails", async () => {
    const ai = new FakeAiProvider([reply("oops"), reply("oops again")]);
    const { answer } = await runVisual(
      { genome, request: VISUAL_DEMO_REQUEST },
      makeDeps(ai, { cache: FIXTURE_VISUAL_CACHE }),
    );
    expect(ai.calls).toHaveLength(2);
    expect(answer.kind === "mutated" && answer.origin).toBe("cache");
  });

  it("returns a rejected answer with the last reason when nothing is cached", async () => {
    const ai = new FakeAiProvider([reply(lockedChange), reply(lockedChange)]);
    const { answer } = await runVisual(input, makeDeps(ai, { cache: FIXTURE_VISUAL_CACHE }));
    expect(answer.kind).toBe("rejected");
    if (answer.kind === "rejected") expect(answer.reason.kind).toBe("locked");
    expect(ai.calls).toHaveLength(2);
  });

  it("returns no-answer when nothing reached acceptVisual", async () => {
    const ai = new FakeAiProvider([reply("x"), reply(schemaFailure)]);
    const { answer } = await runVisual(input, makeDeps(ai));
    expect(answer).toEqual({ kind: "rejected", reason: { kind: "no-answer" } });
  });

  it("records provider failures and never calls more than twice", async () => {
    const ai = new FakeAiProvider([
      { kind: "failure", reason: "overloaded", message: "busy" },
      reply(good),
    ]);
    const { answer, failures } = await runVisual(input, makeDeps(ai));
    expect(ai.calls).toHaveLength(1);
    expect(failures).toEqual(["overloaded"]);
    expect(answer.kind).toBe("rejected");
  });

  it("cuts a provider that never resolves at 45 seconds", async () => {
    vi.useFakeTimers();
    const ai = new FakeAiProvider();
    ai.complete = () => new Promise<ProviderResult>(() => {});
    const pending = runVisual(input, makeDeps(ai));
    await vi.advanceTimersByTimeAsync(44_999);
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const { answer, failures } = await pending;
    expect(failures).toEqual(["timeout"]);
    expect(answer).toEqual({ kind: "rejected", reason: { kind: "no-answer" } });
  });

  it("every answer passes VisualAnswerSchema", async () => {
    const scripts: ProviderResult[][] = [[reply(good)], [reply("x"), reply("y")], [reply(lockedChange), reply(lockedChange)]];
    for (const script of scripts) {
      const { answer } = await runVisual(input, makeDeps(new FakeAiProvider(script)));
      expect(VisualAnswerSchema.safeParse(answer).success).toBe(true);
    }
  });
});

describe("visual prompt context", () => {
  it("holds only the genome and the request", () => {
    const context = buildVisualContext({ genome, request: "warmer please" });
    expect(context).toContain(genome.id);
    expect(context).toContain("warmer please");
    expect(context).not.toContain(VISUAL_FIXED_PROMPT.slice(0, 80));
  });

  it("keeps VISUAL_FIXED_PROMPT identical across two context builds", () => {
    const before = VISUAL_FIXED_PROMPT;
    buildVisualContext(input);
    buildVisualContext({ genome, request: "other" });
    expect(VISUAL_FIXED_PROMPT).toBe(before);
    const ai = new FakeAiProvider([reply(good), reply(good)]);
    return Promise.all([runVisual(input, makeDeps(ai)), runVisual({ genome, request: "b" }, makeDeps(ai))]).then(() => {
      expect(ai.calls[0]!.fixedPrompt).toBe(ai.calls[1]!.fixedPrompt);
    });
  });
});
