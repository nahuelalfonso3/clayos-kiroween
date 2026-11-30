import { describe, expect, it } from "vitest";
import type { AppGenome } from "../genome/schema";
import {
  checkExtinction,
  extinctionWindowDays,
  removeNewborn,
  restore,
  revert,
  revive,
  type ExtinctionContext,
} from "./extinction";
import { FITNESS_CONFIG } from "./fitness-config";
import type { EvolutionState, Specimen, TaskRecord } from "./types";

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 10, 1, 9, 0, 0);
const at = (ms: number) => new Date(T0 + ms);
const ctx: ExtinctionContext = { config: FITNESS_CONFIG, runMode: "interactive" };

function specimen(id: string, over: Partial<Specimen> = {}, parents: string[] = []): Specimen {
  return {
    id,
    species: "demo",
    genome: { id, parents } as unknown as AppGenome,
    status: "alive",
    number: Number(id.slice(-1)),
    version: Number(id.slice(-1)),
    nickname: `n${id.slice(-1)}`,
    enteredAt: at(0).toISOString(),
    incumbentSince: at(0).toISOString(),
    askFrom: at(0).toISOString(),
    askAfter: 20,
    ...over,
  };
}

const task = (genomeId: string, startMs: number, species = "demo"): TaskRecord => ({
  id: `t-${genomeId}-${startMs}`,
  genomeId,
  species,
  startedAt: at(startMs).toISOString(),
  durationMs: 1000,
  steps: 1,
  outcome: "finished",
  undos: 0,
  reopened: false,
  searched: false,
  trialId: null,
});

const stateOf = (specimens: Specimen[], tasks: TaskRecord[] = [], over: Partial<EvolutionState> = {}): EvolutionState => ({
  specimens,
  tasks,
  openTasks: {},
  selections: [],
  pilotMode: false,
  nextSpecimenNumber: 10,
  lastClosed: {},
  pendingAsk: {},
  ...over,
});

const trial = {
  id: "tr1",
  mode: "real-use" as const,
  incumbentId: "demo-v1",
  candidateId: "demo-v2",
  startedAt: at(0).toISOString(),
  hypothesis: "h",
};

describe("checkExtinction", () => {
  it("uses 14 days in real use", () => {
    expect(extinctionWindowDays({ pilotMode: false }, ctx)).toBe(14);
  });

  it("does not extinguish one millisecond before the window", () => {
    const s = stateOf([specimen("demo-v1")]);
    const r = checkExtinction(s, at(14 * DAY - 1), ctx);
    expect(r.state).toBe(s);
    expect(r.effects).toEqual([]);
  });

  it("extinguishes at exactly the window, with the days in the cause", () => {
    const r = checkExtinction(stateOf([specimen("demo-v1")]), at(14 * DAY), ctx);
    const sp = r.state.specimens[0]!;
    expect(sp.status).toBe("extinct");
    expect(sp.cause).toMatchObject({ kind: "extinct", days: 14 });
    expect(sp.diedAt).toBe(at(14 * DAY).toISOString());
    expect(r.effects).toHaveLength(1);
    expect(r.effects[0]).toMatchObject({ kind: "extinct", species: "demo", formerIncumbentId: "demo-v1", days: 14 });
  });

  it("counts the window from enteredAt, not from an older Task of another species", () => {
    const s = stateOf([specimen("demo-v1", { enteredAt: at(5 * DAY).toISOString(), incumbentSince: null })], [
      task("other-v1", 0, "other"),
    ]);
    expect(checkExtinction(s, at(19 * DAY - 1), ctx).effects).toEqual([]);
    expect(checkExtinction(s, at(19 * DAY), ctx).effects).toHaveLength(1);
  });

  it("counts the window from the last ended Task", () => {
    const s = stateOf([specimen("demo-v1")], [task("demo-v1", 10 * DAY)]);
    expect(checkExtinction(s, at(24 * DAY - 1), ctx).effects).toEqual([]);
    expect(checkExtinction(s, at(24 * DAY + 1000), ctx).effects).toHaveLength(1);
  });

  it("ends a running Trial and makes the Candidate extinct too, and the token restores it", () => {
    const s = stateOf([
      specimen("demo-v1"),
      specimen("demo-v2", { status: "on trial", trial, incumbentSince: null }, ["demo-v1"]),
    ]);
    const r = checkExtinction(s, at(14 * DAY), ctx);
    expect(r.state.specimens.map((x) => x.status)).toEqual(["extinct", "extinct"]);
    expect(r.state.specimens.every((x) => x.trial === undefined)).toBe(true);
    expect(r.token?.endedTrial).toEqual(trial);
    const back = restore(r.state, r.token!);
    expect(back.specimens.map((x) => x.status)).toEqual(["alive", "on trial"]);
    expect(back.specimens[1]!.trial).toEqual(trial);
    expect(back.specimens.every((x) => x.cause === undefined && x.diedAt === undefined)).toBe(true);
  });
});

describe("revive", () => {
  const fossil = specimen("demo-v1", {
    status: "extinct",
    cause: { kind: "extinct", days: 14, sentence: "x" },
    diedAt: at(14 * DAY).toISOString(),
    incumbentSince: null,
  });

  it("revives a Fossil with no living specimen", () => {
    const r = revive(stateOf([fossil]), "demo-v1", at(15 * DAY), ctx);
    const sp = r.state.specimens[0]!;
    expect(sp.status).toBe("alive");
    expect(sp.cause).toBeUndefined();
    expect(sp.diedAt).toBeUndefined();
    expect(sp.incumbentSince).toBe(at(15 * DAY).toISOString());
    expect(sp.askAfter).toBe(20);
    expect(r.effects).toEqual([expect.objectContaining({ kind: "revived", genomeId: "demo-v1" })]);
  });

  it("replaces the Incumbent and stops a running Trial", () => {
    const s = stateOf([
      fossil,
      specimen("demo-v2", { number: 2 }, ["demo-v1"]),
      specimen("demo-v3", { status: "on trial", trial: { ...trial, incumbentId: "demo-v2", candidateId: "demo-v3" } }, ["demo-v2"]),
    ]);
    const r = revive(s, "demo-v1", at(15 * DAY), ctx);
    const [v1, v2, v3] = r.state.specimens as [Specimen, Specimen, Specimen];
    expect(v1.status).toBe("alive");
    expect(v2).toMatchObject({ status: "fossil", cause: { kind: "replaced", by: "demo-v1" } });
    expect(v3).toMatchObject({ status: "fossil", cause: { kind: "stopped" } });
    expect(v3.trial).toBeUndefined();
    expect(r.effects.map((e) => e.kind)).toEqual(["trialStopped", "revived"]);
    expect(r.state.specimens.filter((x) => x.status === "alive")).toHaveLength(1);
    // Undo.
    const back = restore(r.state, r.token!);
    expect(back.specimens.map((x) => x.status)).toEqual(["extinct", "alive", "on trial"]);
  });

  it("is a no-op for a living or unknown specimen", () => {
    const s = stateOf([specimen("demo-v1")]);
    expect(revive(s, "demo-v1", at(1), ctx).state).toBe(s);
    expect(revive(s, "nope", at(1), ctx).effects).toEqual([]);
  });
});

describe("revert", () => {
  it("revives the Incumbent's Fossil parent", () => {
    const s = stateOf([
      specimen("demo-v1", { status: "fossil", cause: { kind: "lost", sentence: "x" }, diedAt: at(1).toISOString() }),
      specimen("demo-v2", {}, ["demo-v1"]),
    ]);
    const r = revert(s, "demo", at(DAY), ctx);
    expect(r.state.specimens.map((x) => x.status)).toEqual(["alive", "fossil"]);
    expect(r.state.specimens[1]!.cause).toMatchObject({ kind: "replaced", by: "demo-v1" });
  });

  it("does nothing without a Fossil parent or Incumbent", () => {
    const root = stateOf([specimen("demo-v1")]);
    expect(revert(root, "demo", at(1), ctx).state).toBe(root);
    expect(revert(root, "none", at(1), ctx).state).toBe(root);
  });
});

describe("restore", () => {
  it("refuses a token that would leave two Incumbents", () => {
    const token = { specimens: [{ id: "demo-v1", status: "alive" as const }] };
    const s = stateOf([
      specimen("demo-v1", { status: "fossil", cause: { kind: "lost", sentence: "x" } }),
      specimen("demo-v2"),
    ]);
    expect(restore(s, token)).toBe(s);
  });

  it("skips a specimen that is gone", () => {
    const s = stateOf([specimen("demo-v1")]);
    const out = restore(s, { specimens: [{ id: "gone", status: "fossil" }] });
    expect(out.specimens).toEqual(s.specimens);
  });
});

describe("removeNewborn", () => {
  it("removes the newborn and its descendants with their Tasks, keeping nextSpecimenNumber", () => {
    const s = stateOf(
      [
        specimen("other-v1", { species: "other", number: 1 }),
        specimen("demo-v1", { number: 2 }),
        specimen("demo-v2", { number: 3, status: "fossil" }, ["demo-v1"]),
        specimen("demo-v3", { number: 4 }, ["demo-v2"]),
      ],
      [task("demo-v1", 1), task("demo-v3", 2), task("other-v1", 3, "other")],
      { nextSpecimenNumber: 5 },
    );
    const out = removeNewborn(s, "demo-v1");
    expect(out.specimens.map((x) => x.id)).toEqual(["other-v1"]);
    expect(out.tasks.map((t) => t.genomeId)).toEqual(["other-v1"]);
    expect(out.nextSpecimenNumber).toBe(5);
  });

  it("is a no-op for an unknown id", () => {
    const s = stateOf([specimen("demo-v1")]);
    expect(removeNewborn(s, "nope")).toBe(s);
  });
});

describe("fossils are never deleted", () => {
  it("extinction, revival, revert and restore keep every specimen id", () => {
    const s0 = stateOf([
      specimen("demo-v1", { status: "fossil", cause: { kind: "lost", sentence: "x" }, diedAt: at(1).toISOString() }),
      specimen("demo-v2", {}, ["demo-v1"]),
    ]);
    const ids = s0.specimens.map((x) => x.id);
    const dead = checkExtinction(s0, at(20 * DAY), ctx);
    const revived = revive(dead.state, "demo-v1", at(21 * DAY), ctx);
    const reverted = revert(revived.state, "demo", at(22 * DAY), ctx);
    const restored = restore(revived.state, revived.token!);
    for (const st of [dead.state, revived.state, reverted.state, restored]) {
      expect(st.specimens.map((x) => x.id)).toEqual(ids);
    }
  });
});
