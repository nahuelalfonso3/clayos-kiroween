import { describe, expect, it } from "vitest";
import { timeRecovered } from "./time-recovered";
import type { EvolutionState, FitnessSummary, ForgottenSelection, Selection, SelectionEntry, Specimen, TaskRecord } from "./types";

const T0 = Date.UTC(2026, 10, 24, 9, 0, 0);
const iso = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();

const summary = (medianSeconds: number): FitnessSummary => ({
  taskCount: 5,
  medianSeconds,
  medianSteps: 3,
  abandonRate: 0,
  undoRate: 0,
  reopenRate: 0,
  searchRate: 0,
});

function selection(
  id: string,
  minutes: number,
  incumbentId: string,
  candidateId: string,
  survivorId: string,
  incMedian: number,
  candMedian: number,
  extra: Partial<Selection> = {},
): Selection {
  return {
    id,
    species: "spending",
    mode: "real-use",
    at: iso(minutes),
    incumbentId,
    candidateId,
    survivorId,
    fossilId: survivorId === candidateId ? incumbentId : candidateId,
    incumbentSummary: summary(incMedian),
    candidateSummary: summary(candMedian),
    fitnessMode: "focused",
    reason: { metric: "time", survivor: 1, other: 2 },
    sentence: "",
    ...extra,
  };
}

let n = 0;
const task = (genomeId: string, minutes: number, outcome: TaskRecord["outcome"] = "finished"): TaskRecord => ({
  id: `t${(n += 1)}`,
  genomeId,
  species: "spending",
  startedAt: iso(minutes),
  durationMs: 1000,
  steps: 1,
  outcome,
  undos: 0,
  reopened: false,
  searched: false,
  trialId: null,
});

const spec = (id: string, diedAt?: string) => ({ id, species: "spending", ...(diedAt ? { diedAt } : {}) }) as unknown as Specimen;

const stateOf = (selections: SelectionEntry[], tasks: TaskRecord[], specimens: Specimen[] = []): EvolutionState => ({
  specimens,
  tasks,
  openTasks: {},
  selections,
  pilotMode: false,
  nextSpecimenNumber: 1,
  lastClosed: {},
  pendingAsk: {},
});

describe("timeRecovered", () => {
  it("is 0 with no Selection", () => {
    expect(timeRecovered(stateOf([], [task("a", 1)]))).toBe(0);
  });

  it("counts only finished survivor Tasks at or after the Selection, each once", () => {
    const s = selection("s1", 10, "v1", "v2", "v2", 14, 5);
    const tasks = [task("v2", 5), task("v2", 10), task("v2", 20), task("v2", 30, "abandoned"), task("v1", 20)];
    expect(timeRecovered(stateOf([s], tasks))).toBe(9000 * 2);
  });

  it("adds nothing when the Incumbent wins, or in free mode, or when the Candidate is slower", () => {
    const kept = selection("s1", 10, "v1", "v2", "v1", 14, 5);
    const free = selection("s2", 11, "v1", "v3", "v3", 14, 5, { fitnessMode: "free" });
    const slower = selection("s3", 12, "v1", "v4", "v4", 5, 14);
    const tasks = [task("v1", 20), task("v3", 20), task("v4", 20)];
    expect(timeRecovered(stateOf([kept, free, slower], tasks))).toBe(0);
  });

  it("is not cut by a Selection that keeps the same survivor", () => {
    const s1 = selection("s1", 10, "v1", "v2", "v2", 14, 5);
    const s2 = selection("s2", 30, "v2", "v3", "v2", 5, 6);
    const tasks = [task("v2", 20), task("v2", 40)];
    expect(timeRecovered(stateOf([s1, s2], tasks))).toBe(9000 * 2);
  });

  it("is cut by the next Selection with a different survivor", () => {
    const s1 = selection("s1", 10, "v1", "v2", "v2", 14, 5);
    const s2 = selection("s2", 30, "v2", "v3", "v3", 5, 4);
    const tasks = [task("v2", 20), task("v2", 30), task("v2", 40), task("v3", 40)];
    // s1: v2 task at 20 only (30 is the cut); s2: v3 task at 40.
    expect(timeRecovered(stateOf([s1, s2], tasks))).toBe(9000 + 1000);
  });

  it("is cut at the survivor's diedAt", () => {
    const s = selection("s1", 10, "v1", "v2", "v2", 14, 5);
    const tasks = [task("v2", 20), task("v2", 40)];
    expect(timeRecovered(stateOf([s], tasks, [spec("v2", iso(30))]))).toBe(9000);
  });

  it("counts each Task once when one survivor wins two Selections in a row (hand-built)", () => {
    const s1 = selection("s1", 10, "v1", "v2", "v2", 14, 5);
    const s2 = selection("s2", 30, "v0", "v2", "v2", 10, 5);
    const tasks = [task("v2", 20), task("v2", 40)];
    // Credited from the first Selection only: 2 Tasks x 9 s.
    expect(timeRecovered(stateOf([s1, s2], tasks))).toBe(9000 * 2);
  });

  it("handles two Selections of one species with the same instant by record order", () => {
    const s1 = selection("s1", 10, "v1", "v2", "v2", 14, 5);
    const s2 = selection("s2", 10, "v2", "v3", "v3", 5, 4);
    const tasks = [task("v2", 10), task("v2", 20), task("v3", 10), task("v3", 20)];
    // s1 is cut at minute 10 by s2, so v2 earns nothing; v3 earns 2 x 1 s.
    expect(timeRecovered(stateOf([s1, s2], tasks))).toBe(2000);
    // Reversed record order: s1 now cuts s2 at minute 10 (v3 earns nothing); s1 is uncut.
    expect(timeRecovered(stateOf([s2, s1], tasks))).toBe(9000 * 2);
  });

  it("adds nothing for a Forgotten_Selection", () => {
    const forgotten: ForgottenSelection = {
      id: "f1",
      species: "spending",
      mode: "real-use",
      at: iso(10),
      incumbentId: "v1",
      candidateId: "v2",
      survivorId: "v2",
      fossilId: "v1",
      fitnessMode: "focused",
      forgotten: true,
      reason: { metric: "time" },
      sentence: "Forgotten.",
    };
    const tasks = [task("v2", 20), task("v2", 40)];
    expect(timeRecovered(stateOf([forgotten], tasks))).toBe(0);
  });

  it("honors since", () => {
    const s = selection("s1", 10, "v1", "v2", "v2", 14, 5);
    const tasks = [task("v2", 20), task("v2", 40)];
    expect(timeRecovered(stateOf([s], tasks), { since: new Date(T0 + 30 * 60_000) })).toBe(9000);
  });
});
