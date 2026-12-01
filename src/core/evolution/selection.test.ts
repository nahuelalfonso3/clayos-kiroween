import { describe, expect, it } from "vitest";
import type { AppGenome } from "../genome/schema";
import { createRandom } from "../time/random";
import { systemClock } from "../time/clock";
import { FITNESS_CONFIG } from "./fitness-config";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { baseThreshold, decide, select, survivalReason, survivalSentence, undoSelection } from "./selection";
import type { EngineContext, EvolutionState, FitnessSummary, Specimen, TaskRecord, Trial } from "./types";

const t: EngineContext["t"] = (key, v) => `${key}|${v?.survivor}|${v?.other}`;

function ctx(over: Partial<EngineContext> = {}): EngineContext {
  return {
    clock: systemClock,
    random: createRandom(1),
    config: FITNESS_CONFIG,
    runMode: "interactive",
    fitnessMode: "focused",
    schema: [],
    t,
    ...over,
  };
}

const sum = (over: Partial<FitnessSummary> = {}): FitnessSummary => ({
  taskCount: 5,
  medianSeconds: 10,
  medianSteps: 4,
  abandonRate: 0,
  undoRate: 0,
  reopenRate: 0,
  searchRate: 0,
  ...over,
});

let recSeq = 0;
function rec(genomeId: string, over: Partial<TaskRecord> = {}): TaskRecord {
  return {
    id: `t${++recSeq}`,
    genomeId,
    species: "demo",
    startedAt: "2026-11-24T09:00:00Z",
    durationMs: 10_000,
    steps: 4,
    outcome: "finished",
    undos: 0,
    reopened: false,
    searched: false,
    trialId: "trial-1",
    ...over,
  };
}

const many = (genomeId: string, n: number, over: Partial<TaskRecord> = {}) =>
  Array.from({ length: n }, () => rec(genomeId, over));

const trial = (mode: Trial["mode"] = "pilot"): Trial => ({
  id: "trial-1",
  mode,
  incumbentId: "demo-v1",
  candidateId: "demo-v2",
  startedAt: "2026-11-24T09:00:00Z",
  hypothesis: "h",
});

function specimen(id: string, over: Partial<Specimen> = {}): Specimen {
  return {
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
  };
}

function state(): EvolutionState {
  return {
    specimens: [specimen("demo-v1"), specimen("demo-v2", { status: "on trial", incumbentSince: null, trial: trial() })],
    tasks: [],
    openTasks: {},
    selections: [],
    pilotMode: false,
    nextSpecimenNumber: 3,
    lastClosed: {},
    pendingAsk: {},
  };
}

const at = new Date("2026-11-25T10:00:00Z");
const run = (records: TaskRecord[], c = ctx(), opts: { dayLimit?: boolean; mode?: Trial["mode"] } = {}) =>
  select(trial(opts.mode), records, c, { state: state(), at, dayLimit: opts.dayLimit });

describe("decide", () => {
  it("picks the candidate only on a strictly lower score", () => {
    expect(decide(sum(), sum({ medianSteps: 2 }), FITNESS_CONFIG)).toBe("candidate");
    expect(decide(sum(), sum(), FITNESS_CONFIG)).toBe("incumbent");
    expect(decide(sum(), sum({ taskCount: 0 }), FITNESS_CONFIG)).toBe("incumbent");
  });
  it("ignores duration in free mode", () => {
    const slower = sum({ medianSeconds: 99, medianSteps: 2 });
    expect(decide(sum(), slower, FITNESS_CONFIG, "focused")).toBe("incumbent");
    expect(decide(sum(), slower, FITNESS_CONFIG, "free")).toBe("candidate");
  });
});

describe("survivalReason", () => {
  it("chooses the largest relative difference", () => {
    const r = survivalReason(sum({ medianSteps: 2, medianSeconds: 9 }), sum({ medianSteps: 5, medianSeconds: 10 }), "focused", "kept");
    expect(r).toEqual({ metric: "steps", survivor: 2, other: 5 });
    const time = survivalReason(sum({ medianSeconds: 2 }), sum({ medianSeconds: 10, medianSteps: 5 }), "focused", "kept");
    expect(time.metric).toBe("time");
  });
  it("breaks ties in the order steps, time, abandoned, regret", () => {
    const r = survivalReason(sum({ medianSteps: 2, medianSeconds: 5 }), sum({ medianSteps: 4, medianSeconds: 10 }), "focused", "kept");
    expect(r.metric).toBe("steps");
  });
  it("skips time in free mode", () => {
    const r = survivalReason(sum({ medianSeconds: 1, medianSteps: 3 }), sum({ medianSeconds: 10, medianSteps: 4 }), "free", "kept");
    expect(r.metric).toBe("steps");
  });
  it("reports abandoned and regret", () => {
    const base = { medianSteps: 4, medianSeconds: 10 };
    expect(survivalReason(sum(base), sum({ ...base, abandonRate: 0.4 }), "focused", "kept")).toEqual({
      metric: "abandoned",
      survivor: 0,
      other: 40,
    });
    expect(survivalReason(sum(base), sum({ ...base, undoRate: 0.2 }), "focused", "kept").metric).toBe("regret");
  });
  it("words each fallback metric through t with the Task counts", () => {
    const a = sum({ taskCount: 4 });
    const b = sum({ taskCount: 2 });
    for (const m of ["untested", "too-few"] as const) {
      expect(survivalReason(a, b, "focused", m)).toEqual({ metric: m, survivor: 4, other: 2 });
    }
    const s = run([...many("demo-v1", 3, { steps: 5 }), ...many("demo-v2", 3, { steps: 5 })]).selection;
    expect(s.sentence).toBe("evolution.survived.kept|3|3");
    expect(run(many("demo-v1", 3)).selection.sentence).toBe("evolution.survived.untested|3|0");
    const few = run([...many("demo-v1", 4), ...many("demo-v2", 4)], ctx(), { dayLimit: true, mode: "real-use" });
    expect(few.selection.sentence).toBe("evolution.survived.too-few|4|4");
  });
  it("shows one more decimal for a close time, then explains the win by another factor", () => {
    const base = { medianSteps: 4 };
    const fast = survivalReason(sum({ ...base, medianSeconds: 0.65 }), sum({ ...base, medianSeconds: 0.74 }), "focused", "kept");
    expect(fast).toEqual({ metric: "time", survivor: 0.65, other: 0.74 });
    const tied = survivalReason(
      sum({ medianSeconds: 0.001, medianSteps: 1 }),
      sum({ medianSeconds: 0.004, medianSteps: 2 }),
      "focused",
      "kept",
    );
    expect(tied).toEqual({ metric: "similar-steps", survivor: 1, other: 2 });
    expect(survivalSentence(tied, createTranslator(en))).toBe("This version survived: about as fast, with 1 step less.");
  });
  it("falls back to kept when nothing favors the survivor", () => {
    expect(survivalReason(sum(), sum(), "focused", "kept")).toEqual({ metric: "kept", survivor: 5, other: 5 });
  });
});

describe("select", () => {
  it("keeps the faster Candidate and records the Selection", () => {
    const records = [...many("demo-v1", 3, { steps: 5 }), ...many("demo-v2", 3, { steps: 2 }), rec("demo-v1", { trialId: null })];
    const { state: next, selection, token } = run(records);
    expect(selection).toMatchObject({
      species: "demo",
      mode: "pilot",
      at: at.toISOString(),
      incumbentId: "demo-v1",
      candidateId: "demo-v2",
      survivorId: "demo-v2",
      fossilId: "demo-v1",
      fitnessMode: "focused",
      reason: { metric: "steps", survivor: 2, other: 5 },
      sentence: "evolution.survived.steps|2|5",
    });
    expect(selection.incumbentSummary.taskCount).toBe(3);
    const v1 = next.specimens.find((s) => s.id === "demo-v1")!;
    const v2 = next.specimens.find((s) => s.id === "demo-v2")!;
    expect(v2).toMatchObject({ status: "alive", incumbentSince: at.toISOString(), askFrom: at.toISOString(), askAfter: 20 });
    expect(v2.trial).toBeUndefined();
    expect(v1).toMatchObject({ status: "fossil", diedAt: at.toISOString(), cause: { kind: "lost", sentence: "evolution.cause.lost|undefined|2" } });
    expect(v1.cause?.sentence).toContain(String(v2.version));
    expect(next.selections).toEqual([selection]);
    expect(token.specimens).toHaveLength(2);
  });

  it("builds evolution.cause.lost with { other } set to the survivor's version", () => {
    const calls: Array<Record<string, unknown> | undefined> = [];
    const spyT: EngineContext["t"] = (key, v) => {
      if (key === "evolution.cause.lost") calls.push(v);
      return t(key, v);
    };
    const records = [...many("demo-v1", 3, { steps: 5 }), ...many("demo-v2", 3, { steps: 2 })];
    const { state: next } = run(records, ctx({ t: spyT }));
    const v2 = next.specimens.find((s) => s.id === "demo-v2")!;
    expect(calls).toHaveLength(1);
    expect(calls[0]?.other).toBe(v2.version);
  });

  it("keeps the Incumbent on a tie", () => {
    const { selection, state: next } = run([...many("demo-v1", 3), ...many("demo-v2", 3)]);
    expect(selection.survivorId).toBe("demo-v1");
    expect(selection.reason.metric).toBe("kept");
    expect(next.specimens.find((s) => s.id === "demo-v2")!.status).toBe("fossil");
  });

  it("ignores duration in free mode", () => {
    const records = [...many("demo-v1", 3, { durationMs: 5_000 }), ...many("demo-v2", 3, { durationMs: 50_000 })];
    expect(run(records).selection.survivorId).toBe("demo-v1");
    const free = run(records, ctx({ fitnessMode: "free" })).selection;
    expect(free.survivorId).toBe("demo-v1");
    expect(free.fitnessMode).toBe("free");
    expect(free.reason.metric).toBe("kept");
  });

  it("is untested when a version has 0 Tasks", () => {
    const s = run(many("demo-v1", 3)).selection;
    expect(s.survivorId).toBe("demo-v1");
    expect(s.reason.metric).toBe("untested");
  });

  it("is too-few at the real-use day limit, and untested wins over too-few", () => {
    const few = run([...many("demo-v1", 4, { steps: 5 }), ...many("demo-v2", 4, { steps: 1 })], ctx(), {
      dayLimit: true,
      mode: "real-use",
    }).selection;
    expect(few.survivorId).toBe("demo-v1");
    expect(few.reason.metric).toBe("too-few");
    const none = run(many("demo-v1", 4), ctx(), { dayLimit: true, mode: "real-use" }).selection;
    expect(none.reason.metric).toBe("untested");
    const enough = run([...many("demo-v1", 5, { steps: 5 }), ...many("demo-v2", 5, { steps: 1 })], ctx(), {
      dayLimit: true,
      mode: "real-use",
    }).selection;
    expect(enough.survivorId).toBe("demo-v2");
  });
});

describe("select with modeOf", () => {
  const records = () => [...many("demo-v1", 3, { steps: 5 }), ...many("demo-v2", 3, { steps: 5 })];

  it("stores the per-species mode and leaves other species on ctx.fitnessMode", () => {
    const free = run(records(), ctx({ modeOf: (s) => (s === "demo" ? "free" : "focused") })).selection;
    expect(free.fitnessMode).toBe("free");
    const other = run(records(), ctx({ modeOf: (s) => (s === "other" ? "free" : "focused") })).selection;
    expect(other.fitnessMode).toBe("focused");
  });

  it("keeps today's behavior without modeOf", () => {
    expect(run(records(), ctx({ fitnessMode: "free" })).selection.fitnessMode).toBe("free");
    expect(run(records()).selection.fitnessMode).toBe("focused");
  });
});

describe("undoSelection", () => {
  const winCandidate = () => run([...many("demo-v1", 3, { steps: 5 }), ...many("demo-v2", 3, { steps: 2 })]);
  const undoAt = new Date("2026-11-25T11:00:00Z");

  it("swaps back, removes the record and resets the ask", () => {
    const { state: after, selection } = winCandidate();
    const undone = undoSelection(after, selection.id, undoAt, ctx());
    const v1 = undone.specimens.find((s) => s.id === "demo-v1")!;
    const v2 = undone.specimens.find((s) => s.id === "demo-v2")!;
    expect(v1.status).toBe("alive");
    expect(v1.diedAt).toBeUndefined();
    expect(v1.cause).toBeUndefined();
    expect(v1.askFrom).toBe(undoAt.toISOString());
    expect(v1.askAfter).toBe(baseThreshold(ctx(), false));
    expect(v2.status).toBe("fossil");
    expect(v2.cause?.kind).toBe("lost");
    expect(undone.selections).toEqual([]);
  });

  it("does nothing for an older Selection", () => {
    const { state: after, selection } = winCandidate();
    const newer = { ...selection, id: "sel-newer" };
    const s2 = { ...after, selections: [...after.selections, newer] };
    expect(undoSelection(s2, selection.id, undoAt, ctx())).toBe(s2);
  });

  it("does nothing while a Trial runs", () => {
    const { state: after, selection } = winCandidate();
    const running = {
      ...after,
      specimens: [...after.specimens, specimen("demo-v3", { status: "on trial", trial: trial() })],
    };
    expect(undoSelection(running, selection.id, undoAt, ctx())).toBe(running);
  });

  it("does nothing after a revert or an extinction changed the statuses", () => {
    const { state: after, selection } = winCandidate();
    const reverted = {
      ...after,
      specimens: after.specimens.map((s) =>
        s.id === "demo-v2" ? { ...s, status: "fossil" as const } : s.id === "demo-v1" ? { ...s, status: "alive" as const } : s,
      ),
    };
    expect(undoSelection(reverted, selection.id, undoAt, ctx())).toBe(reverted);
    const extinct = {
      ...after,
      specimens: after.specimens.map((s) =>
        s.id === "demo-v1" ? { ...s, status: "extinct" as const } : s,
      ),
    };
    expect(undoSelection(extinct, selection.id, undoAt, ctx())).toBe(extinct);
    const survivorGone = {
      ...after,
      specimens: after.specimens.map((s) => (s.id === "demo-v2" ? { ...s, status: "extinct" as const } : s)),
    };
    expect(undoSelection(survivorGone, selection.id, undoAt, ctx())).toBe(survivorGone);
  });
});
