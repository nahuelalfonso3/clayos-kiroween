import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createRandom } from "../time/random";
import { FITNESS_CONFIG } from "./fitness-config";
import { applyTaskInput, type TaskContext } from "./tasks";
import type { EvolutionInput, EvolutionState, KitInputType, Specimen } from "./types";

const ctx = (): TaskContext => ({ random: createRandom(1), config: FITNESS_CONFIG });
const T0 = Date.UTC(2026, 10, 24, 9, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1000);

function specimen(id: string, species: string, status: Specimen["status"], trialId?: string): Specimen {
  return {
    id,
    species,
    status,
    ...(trialId ? { trial: { id: trialId } } : {}),
  } as unknown as Specimen;
}

function stateOf(specimens: Specimen[]): EvolutionState {
  return {
    specimens,
    tasks: [],
    openTasks: {},
    selections: [],
    pilotMode: false,
    nextSpecimenNumber: specimens.length + 1,
    lastClosed: {},
    pendingAsk: {},
  };
}

const kit = (type: KitInputType, genomeId: string, seconds: number): EvolutionInput => ({
  kind: "kit",
  type,
  genomeId,
  at: at(seconds),
});
const win = (action: "opened" | "closed", genomeId: string, species: string, seconds: number): EvolutionInput => ({
  kind: "window",
  action,
  genomeId,
  species,
  at: at(seconds),
});

function run(state: EvolutionState, inputs: EvolutionInput[], c = ctx()): EvolutionState {
  return inputs.reduce((s, input) => applyTaskInput(s, input, c), state);
}

const base = () => stateOf([specimen("spending-v1", "spending", "alive")]);

describe("tasks", () => {
  it("opens, extends and finishes a Task", () => {
    const s = run(base(), [
      kit("taskStarted", "spending-v1", 0),
      kit("step", "spending-v1", 2),
      kit("step", "spending-v1", 3),
      kit("undo", "spending-v1", 4),
      kit("search", "spending-v1", 5),
      kit("taskFinished", "spending-v1", 9),
    ]);
    expect(s.openTasks).toEqual({});
    expect(s.tasks).toHaveLength(1);
    expect(s.tasks[0]).toMatchObject({
      genomeId: "spending-v1",
      species: "spending",
      durationMs: 9000,
      steps: 2,
      undos: 1,
      searched: true,
      outcome: "finished",
      reopened: false,
      trialId: null,
    });
  });

  it("ends an abandoned Task with the duration to the event", () => {
    const s = run(base(), [kit("taskStarted", "spending-v1", 0), kit("abandoned", "spending-v1", 4)]);
    expect(s.tasks[0]).toMatchObject({ outcome: "abandoned", durationMs: 4000 });
  });

  it("ignores the other five events with no open Task, and a second start", () => {
    const types: KitInputType[] = ["step", "undo", "search", "taskFinished", "abandoned"];
    const s = run(base(), types.map((t, i) => kit(t, "spending-v1", i)));
    expect(s.tasks).toEqual([]);
    expect(s.openTasks).toEqual({});
    const started = run(base(), [kit("taskStarted", "spending-v1", 0), kit("taskStarted", "spending-v1", 5)]);
    expect(started.openTasks["spending-v1"]!.startedAt).toBe(at(0).toISOString());
  });

  it("tags Tasks of either version with the running Trial", () => {
    const s = stateOf([specimen("spending-v1", "spending", "alive"), specimen("spending-v2", "spending", "on trial", "trial-1")]);
    const out = run(s, [
      kit("taskStarted", "spending-v1", 0),
      kit("taskFinished", "spending-v1", 1),
      kit("taskStarted", "spending-v2", 2),
      kit("taskFinished", "spending-v2", 3),
    ]);
    expect(out.tasks.map((t) => t.trialId)).toEqual(["trial-1", "trial-1"]);
  });

  it("abandons an idle Task at its last event: 9:59 stays open, 10:00 ends", () => {
    const start = [kit("taskStarted", "spending-v1", 0), kit("step", "spending-v1", 30)];
    const before = run(base(), [...start, { kind: "tick", at: at(30 + 599) }]);
    expect(before.tasks).toEqual([]);
    const after = run(base(), [...start, { kind: "tick", at: at(30 + 600) }]);
    expect(after.tasks[0]).toMatchObject({ outcome: "abandoned", durationMs: 30_000, steps: 1 });
    expect(after.openTasks).toEqual({});
  });

  it("ends an idle Task before a new start opens a fresh one", () => {
    const s = run(base(), [kit("taskStarted", "spending-v1", 0), kit("taskStarted", "spending-v1", 700)]);
    expect(s.tasks).toHaveLength(1);
    expect(s.openTasks["spending-v1"]!.startedAt).toBe(at(700).toISOString());
  });

  it("marks the last ended Task Reopened at 1:59 but not at 2:01", () => {
    const flow = (reopenAt: number) =>
      run(base(), [
        kit("taskStarted", "spending-v1", 0),
        kit("taskFinished", "spending-v1", 5),
        win("closed", "spending-v1", "spending", 10),
        win("opened", "spending-v2", "spending", reopenAt),
      ]);
    expect(flow(10 + 119).tasks[0]!.reopened).toBe(true);
    expect(flow(10 + 121).tasks[0]!.reopened).toBe(false);
  });

  it("does not change its input state", () => {
    const s = base();
    const frozen = JSON.stringify(s);
    run(s, [kit("taskStarted", "spending-v1", 0), kit("taskFinished", "spending-v1", 1)]);
    expect(JSON.stringify(s)).toBe(frozen);
  });
});

describe("tasks (properties)", () => {
  /** **Validates: Requirements 4.3, 4.7, 4.8, 4.9, 4.11** */
  it("never leaves a negative duration or a record without its start, whatever the event order", () => {
    const arbEvent = fc.record({
      type: fc.constantFrom<KitInputType>("taskStarted", "step", "undo", "search", "taskFinished", "abandoned"),
      gap: fc.integer({ min: 0, max: 900 }),
    });
    fc.assert(
      fc.property(fc.array(arbEvent, { maxLength: 40 }), (events) => {
        let t = 0;
        const inputs = events.map((e) => kit(e.type, "spending-v1", (t += e.gap)));
        const s = run(base(), inputs);
        const ids = new Set(s.tasks.map((r) => r.id));
        return ids.size === s.tasks.length && s.tasks.every((r) => r.durationMs >= 0 && r.steps >= 0);
      }),
    );
  });
});
