import { describe, expect, it } from "vitest";
import { FITNESS_CONFIG } from "./fitness-config";
import { fitnessScore, summarize } from "./fitness";
import type { TaskRecord } from "./types";

function rec(over: Partial<TaskRecord> = {}): TaskRecord {
  return {
    id: "t",
    genomeId: "a-v1",
    species: "a",
    startedAt: "2026-11-24T09:00:00Z",
    durationMs: 10_000,
    steps: 4,
    outcome: "finished",
    undos: 0,
    reopened: false,
    searched: false,
    trialId: null,
    ...over,
  };
}

describe("summarize", () => {
  it("gives all zeros for an empty set", () => {
    expect(summarize([])).toEqual({
      taskCount: 0,
      medianSeconds: 0,
      medianSteps: 0,
      abandonRate: 0,
      undoRate: 0,
      reopenRate: 0,
      searchRate: 0,
    });
  });

  it("takes the mean of the two middle values for an even count", () => {
    const s = summarize([rec({ durationMs: 10_000, steps: 2 }), rec({ durationMs: 20_000, steps: 5 })]);
    expect(s.medianSeconds).toBe(15);
    expect(s.medianSteps).toBe(3.5);
  });

  it("computes rates in [0, 1]", () => {
    const s = summarize([
      rec({ outcome: "abandoned", undos: 2 }),
      rec({ reopened: true }),
      rec({ searched: true }),
      rec(),
    ]);
    expect(s.abandonRate).toBe(0.25);
    expect(s.undoRate).toBe(0.25);
    expect(s.reopenRate).toBe(0.25);
    expect(s.searchRate).toBe(0.25);
  });
});

describe("fitnessScore", () => {
  it("is null with no Tasks", () => {
    expect(fitnessScore(summarize([]), FITNESS_CONFIG)).toBeNull();
  });

  it("matches the mockup scores 22 and 9", () => {
    expect(fitnessScore(summarize([rec({ durationMs: 14_000, steps: 4 })]), FITNESS_CONFIG)).toBe(22);
    expect(fitnessScore(summarize([rec({ durationMs: 5_000, steps: 2 })]), FITNESS_CONFIG)).toBe(9);
  });

  it("adds the abandon and regret penalties", () => {
    const s = summarize([rec({ outcome: "abandoned", undos: 1, reopened: true, searched: true })]);
    expect(fitnessScore(s, FITNESS_CONFIG)).toBe(10 + 8 + 30 + 60 * 3);
  });

  it("ignores duration in free mode", () => {
    const s = summarize([rec({ durationMs: 100_000, steps: 2 })]);
    expect(fitnessScore(s, FITNESS_CONFIG, "free")).toBe(4);
    expect(fitnessScore(s, FITNESS_CONFIG)).toBe(104);
  });

  it("adds 12 for one regretful Task in five", () => {
    const clean = [rec(), rec(), rec(), rec(), rec()];
    const regretful = [rec({ undos: 1 }), rec(), rec(), rec(), rec()];
    const a = fitnessScore(summarize(clean), FITNESS_CONFIG)!;
    const b = fitnessScore(summarize(regretful), FITNESS_CONFIG)!;
    expect(b - a).toBeCloseTo(12, 10);
  });

  it("matches a hand-computed summary over four records", () => {
    const records = [
      rec({ durationMs: 10_000, steps: 2 }),
      rec({ durationMs: 20_000, steps: 4, outcome: "abandoned" }),
      rec({ durationMs: 30_000, steps: 6, undos: 2 }),
      rec({ durationMs: 40_000, steps: 8, reopened: true, searched: true }),
    ];
    const s = summarize(records);
    expect(s).toEqual({
      taskCount: 4,
      medianSeconds: 25,
      medianSteps: 5,
      abandonRate: 0.25,
      undoRate: 0.25,
      reopenRate: 0.25,
      searchRate: 0.25,
    });
    // 25 + 2*5 + 30*0.25 + 60*0.75
    expect(fitnessScore(s, FITNESS_CONFIG)).toBe(87.5);
  });

  it("takes the median of [1, 2, 3, 10] as 2.5", () => {
    const s = summarize([1, 10, 3, 2].map((n) => rec({ steps: n, durationMs: n * 1000 })));
    expect(s.medianSteps).toBe(2.5);
    expect(s.medianSeconds).toBe(2.5);
  });

  it("changes the score with an injected config", () => {
    const s = summarize([rec({ durationMs: 10_000, steps: 4, outcome: "abandoned", undos: 1 })]);
    expect(fitnessScore(s, { stepWeight: 1, abandonPenalty: 0, regretPenalty: 0 })).toBe(14);
    expect(fitnessScore(s, { stepWeight: 3, abandonPenalty: 10, regretPenalty: 5 })).toBe(10 + 12 + 10 + 5);
  });
});
