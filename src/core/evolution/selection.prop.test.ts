import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fitnessScore, summarize } from "./fitness";
import { FITNESS_CONFIG } from "./fitness-config";
import { decide, select } from "./selection";
import { arbTaskRecordPair } from "./testing/arbitraries";
import type { AppGenome } from "../genome/schema";
import { systemClock } from "../time/clock";
import { createRandom } from "../time/random";
import type { EngineContext, EvolutionState, Specimen, TaskRecord, Trial } from "./types";

describe("Property 3: Selection keeps the lower score, and ties keep the Incumbent", () => {
  // **Validates: Requirements 11.5**
  it("the Candidate survives exactly when both sets are non-empty and its score is strictly lower", () => {
    fc.assert(
      fc.property(arbTaskRecordPair(), ({ incumbent, candidate }) => {
        const inc = summarize(incumbent);
        const cand = summarize(candidate);
        const a = fitnessScore(inc, FITNESS_CONFIG);
        const b = fitnessScore(cand, FITNESS_CONFIG);
        const expected =
          incumbent.length > 0 && candidate.length > 0 && a !== null && b !== null && b < a
            ? "candidate"
            : "incumbent";
        expect(decide(inc, cand, FITNESS_CONFIG)).toBe(expected);
      }),
      { numRuns: 200 },
    );
  });
});

describe("Property 4: A faster version with more regret can lose", () => {
  const specimen = (id: string, over: Partial<Specimen> = {}): Specimen => ({
    id,
    species: "demo",
    genome: { id } as unknown as AppGenome,
    status: "alive",
    number: 1,
    version: Number(id.slice(-1)),
    nickname: "n",
    enteredAt: "2026-11-24T08:00:00Z",
    incumbentSince: "2026-11-24T08:00:00Z",
    askFrom: "2026-11-24T08:00:00Z",
    askAfter: 20,
    ...over,
  });
  const trial: Trial = {
    id: "trial-1",
    mode: "pilot",
    incumbentId: "demo-v1",
    candidateId: "demo-v2",
    startedAt: "2026-11-24T09:00:00Z",
    hypothesis: "h",
  };
  const state = (): EvolutionState => ({
    specimens: [specimen("demo-v1"), specimen("demo-v2", { status: "on trial", incumbentSince: null, trial })],
    tasks: [],
    openTasks: {},
    selections: [],
    pilotMode: false,
    nextSpecimenNumber: 3,
    lastClosed: {},
    pendingAsk: {},
  });
  const ctx: EngineContext = {
    clock: systemClock,
    random: createRandom(1),
    config: FITNESS_CONFIG,
    runMode: "interactive",
    fitnessMode: "focused",
    schema: [],
    t: (key) => key,
  };

  const make = (genomeId: string, n: number, seconds: number, steps: number, abandoned: number, reopened: number, searched: number) =>
    Array.from({ length: n }, (_, i): TaskRecord => ({
      id: `${genomeId}-${i}`,
      genomeId,
      species: "demo",
      startedAt: "2026-11-24T09:00:00.000Z",
      durationMs: seconds * 1000,
      steps,
      outcome: i < abandoned ? "abandoned" : "finished",
      undos: 0,
      reopened: i < reopened,
      searched: i < searched,
      trialId: "trial-1",
    }));

  // Both sets are non-empty and uniform per version, so the medians are exact.
  const arbCase = fc
    .record({
      n: fc.integer({ min: 1, max: 6 }),
      m: fc.integer({ min: 1, max: 6 }),
      seconds: fc.integer({ min: 10, max: 60 }),
      faster: fc.integer({ min: 1, max: 9 }),
      steps: fc.integer({ min: 2, max: 10 }),
      fewer: fc.integer({ min: 0, max: 2 }),
      incAbandoned: fc.nat(6),
      candAbandoned: fc.nat(6),
      incReopened: fc.nat(6),
      candReopened: fc.nat(6),
      candSearched: fc.nat(6),
    })
    .map((c) => ({
      incumbent: make("demo-v1", c.n, c.seconds, c.steps, Math.min(c.incAbandoned, c.n), Math.min(c.incReopened, c.n), 0),
      candidate: make(
        "demo-v2",
        c.m,
        c.seconds - c.faster,
        c.steps - c.fewer,
        Math.min(c.candAbandoned, c.m),
        Math.min(c.candReopened, c.m),
        Math.min(c.candSearched, c.m),
      ),
    }))
    .filter(({ incumbent, candidate }) => {
      const inc = summarize(incumbent);
      const cand = summarize(candidate);
      const regretCost = FITNESS_CONFIG.regretPenalty * (
        cand.undoRate + cand.reopenRate + cand.searchRate - (inc.undoRate + inc.reopenRate + inc.searchRate));
      const advantage =
        inc.medianSeconds - cand.medianSeconds +
        FITNESS_CONFIG.stepWeight * (inc.medianSteps - cand.medianSteps) +
        FITNESS_CONFIG.abandonPenalty * (inc.abandonRate - cand.abandonRate);
      return cand.medianSeconds < inc.medianSeconds && regretCost > advantage;
    });

  // **Validates: Requirements 11.6**
  it("the Incumbent survives and the Candidate becomes a Fossil", () => {
    fc.assert(
      fc.property(arbCase, ({ incumbent, candidate }) => {
        expect(decide(summarize(incumbent), summarize(candidate), FITNESS_CONFIG)).toBe("incumbent");
        const { state: next, selection } = select(trial, [...incumbent, ...candidate], ctx, {
          state: state(),
          at: new Date("2026-11-25T10:00:00Z"),
        });
        expect(selection.survivorId).toBe("demo-v1");
        expect(next.specimens.find((s) => s.id === "demo-v1")?.status).toBe("alive");
        expect(next.specimens.find((s) => s.id === "demo-v2")?.status).toBe("fossil");
      }),
      { numRuns: 200 },
    );
  });
});
