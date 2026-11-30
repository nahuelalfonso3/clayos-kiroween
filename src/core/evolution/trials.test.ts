import { describe, expect, it } from "vitest";
import spendingRaw from "../../demo/genomes/spending-v1.json";
import { DEMO_STORE_SCHEMA } from "../../demo/store-schema";
import type { AppGenome } from "../genome/schema";
import { parseAppGenome } from "../genome/validate";
import { createRandom } from "../time/random";
import { FITNESS_CONFIG } from "./fitness-config";
import type { MutationProposal } from "./proposal";
import {
  answerMutation,
  askAfterTask,
  backgroundMode,
  requestLive,
  stopTrial,
  trialWindowStatus,
  turnOf,
  type TrialsContext,
} from "./trials";
import type { EvolutionState, Specimen, TaskRecord, TrialMode } from "./types";

const parsed = parseAppGenome(spendingRaw);
if (!parsed.ok) throw new Error("spending-v1 must validate");
const spending: AppGenome = parsed.value;

const T0 = new Date("2026-11-24T09:00:00Z");
const ctx = (runMode: TrialsContext["runMode"] = "interactive"): TrialsContext => ({
  random: createRandom(7),
  config: FITNESS_CONFIG,
  runMode,
  schema: DEMO_STORE_SCHEMA,
});

function incumbent(over: Partial<Specimen> = {}): Specimen {
  return {
    id: "spending-v1",
    species: "spending",
    genome: spending,
    status: "alive",
    number: 1,
    version: 1,
    nickname: "First",
    enteredAt: T0.toISOString(),
    incumbentSince: T0.toISOString(),
    askFrom: T0.toISOString(),
    askAfter: 20,
    ...over,
  };
}

const state = (specimens: Specimen[] = [incumbent()], tasks: TaskRecord[] = [], pilotMode = false): EvolutionState => ({
  specimens,
  tasks,
  openTasks: {},
  selections: [],
  pilotMode,
  nextSpecimenNumber: 2,
  lastClosed: {},
  pendingAsk: {},
});

let n = 0;
const task = (genomeId: string, trialId: string | null = null, minute = 1): TaskRecord => ({
  id: `t${n++}`,
  genomeId,
  species: "spending",
  startedAt: new Date(T0.getTime() + minute * 60_000).toISOString(),
  durationMs: 5000,
  steps: 2,
  outcome: "finished",
  undos: 0,
  reopened: false,
  searched: false,
  trialId,
});
const tasksOf = (count: number, genomeId = "spending-v1", trialId: string | null = null) =>
  Array.from({ length: count }, (_, i) => task(genomeId, trialId, i + 1));

const proposal: MutationProposal = {
  operator: { op: "removeBlock", blockId: "week" },
  hypothesis: "One change answers the question faster",
  nickname: "Lean",
};
const answer = (mode: TrialMode, p: MutationProposal | null) =>
  ({ kind: "mutationAnswered", species: "spending", mode, proposal: p }) as const;

function onTrial(mode: TrialMode = "live") {
  const r = answerMutation(state(), answer(mode, proposal), ctx(), T0);
  return r.state;
}

describe("background asks", () => {
  it.each([
    ["real-use", false, "interactive", 20],
    ["pilot", true, "interactive", 5],
    ["compressed", false, "compressed", 5],
  ] as const)("%s asks after its threshold", (mode, pilot, runMode, threshold) => {
    expect(backgroundMode({ pilotMode: pilot }, runMode)).toBe(mode);
    const inc = incumbent({ askAfter: threshold });
    const few = askAfterTask(state([inc], tasksOf(threshold - 1), pilot), "spending", ctx(runMode));
    expect(few.effects).toEqual([]);
    const enough = askAfterTask(state([inc], tasksOf(threshold), pilot), "spending", ctx(runMode));
    expect(enough.effects).toMatchObject([{ kind: "askMutation", mode, nextVersion: 2 }]);
    expect(enough.state.pendingAsk).toEqual({ spending: mode });
    // one pendingAsk per species
    expect(askAfterTask(enough.state, "spending", ctx(runMode)).effects).toEqual([]);
  });

  it("a null answer adds one threshold and emits nothing; a Trial resets it", () => {
    const asked = askAfterTask(state([incumbent({ askAfter: 5 })], tasksOf(5), true), "spending", ctx());
    const nulled = answerMutation(asked.state, answer("pilot", null), ctx(), T0);
    expect(nulled.effects).toEqual([]);
    expect(nulled.state.specimens[0]?.askAfter).toBe(10);
    expect(askAfterTask(nulled.state, "spending", ctx()).effects).toEqual([]);

    const trial = answerMutation(nulled.state, answer("pilot", proposal), ctx(), T0);
    const ended = stopTrial(trial.state, "spending", new Date(T0.getTime() + 1000), ctx());
    const back = ended.state.specimens.find((s) => s.id === "spending-v1");
    expect(back).toMatchObject({ askAfter: 5, askFrom: new Date(T0.getTime() + 1000).toISOString() });
  });
});

describe("live ask and answers", () => {
  it("asks at once, once per species", () => {
    const r = requestLive(state(), "spending");
    expect(r.effects).toMatchObject([{ kind: "askMutation", mode: "live" }]);
    expect(requestLive(r.state, "spending").effects).toEqual([]);
  });

  it("an accepted answer adds the Candidate on trial and starts the Trial", () => {
    const r = answerMutation(state(), answer("live", proposal), ctx(), T0);
    const candidate = r.state.specimens.find((s) => s.status === "on trial");
    expect(candidate).toMatchObject({ id: "spending-v2", number: 2, version: 2, nickname: "Lean" });
    expect(r.state.nextSpecimenNumber).toBe(3);
    expect(r.effects.map((e) => e.kind)).toEqual(["trialStarted", "turnChanged"]);
  });

  it("a discarded proposal emits mutationDiscarded; a stale answer is dropped", () => {
    const bad = { ...proposal, operator: { op: "removeBlock", blockId: "nope" } } as MutationProposal;
    expect(answerMutation(state(), answer("live", bad), ctx(), T0).effects).toMatchObject([
      { kind: "mutationDiscarded", reason: "unknown-block" },
    ]);
    const running = onTrial();
    const stale = answerMutation(running, answer("live", proposal), ctx(), T0);
    expect(stale.effects).toEqual([]);
    expect(stale.state.specimens).toHaveLength(2);
  });
});

describe("turn and window", () => {
  it("the version with fewer Trial Tasks goes first, the Candidate on a tie", () => {
    const s = onTrial();
    const trialId = s.specimens[1]!.trial!.id;
    expect(turnOf(s, "spending")).toBe("spending-v2");
    const afterCandidate = { ...s, tasks: [task("spending-v2", trialId)] };
    expect(turnOf(afterCandidate, "spending")).toBe("spending-v1");
  });

  it("live window is 3 each", () => {
    const s = onTrial("live");
    const id = s.specimens[1]!.trial!.id;
    const withTasks = (a: number, b: number) => ({
      ...s,
      tasks: [...tasksOf(a, "spending-v1", id), ...tasksOf(b, "spending-v2", id)],
    });
    expect(trialWindowStatus(withTasks(3, 2), "spending", T0, FITNESS_CONFIG).reached).toBe(false);
    expect(trialWindowStatus(withTasks(3, 3), "spending", T0, FITNESS_CONFIG)).toMatchObject({ reached: true, by: "tasks" });
  });

  it("real-use: 20 each or 7 days; fewer than 5 on one side at the limit is too few", () => {
    const s = onTrial("real-use");
    const id = s.specimens[1]!.trial!.id;
    const day7 = new Date(T0.getTime() + 7 * 86_400_000);
    const day6 = new Date(T0.getTime() + 6 * 86_400_000);
    const mixed = (a: number, b: number) => ({
      ...s,
      tasks: [...tasksOf(a, "spending-v1", id), ...tasksOf(b, "spending-v2", id)],
    });
    expect(trialWindowStatus(mixed(19, 20), "spending", day6, FITNESS_CONFIG).reached).toBe(false);
    expect(trialWindowStatus(mixed(20, 20), "spending", T0, FITNESS_CONFIG)).toMatchObject({ by: "tasks", tooFew: false });
    expect(trialWindowStatus(mixed(6, 4), "spending", day7, FITNESS_CONFIG)).toMatchObject({ by: "days", tooFew: true });
    expect(trialWindowStatus(mixed(6, 5), "spending", day7, FITNESS_CONFIG)).toMatchObject({ by: "days", tooFew: false });
  });

  it("stopTrial makes the Candidate a stopped Fossil without a Selection", () => {
    const r = stopTrial(onTrial(), "spending", T0, ctx());
    const fossil = r.state.specimens.find((s) => s.id === "spending-v2")!;
    expect(fossil).toMatchObject({ status: "fossil", cause: { kind: "stopped" } });
    expect(fossil.trial).toBeUndefined();
    expect(r.state.selections).toEqual([]);
    expect(r.state.specimens).toHaveLength(2);
    expect(r.effects).toEqual([{ kind: "trialStopped", species: "spending", candidateId: "spending-v2" }]);
  });
});
