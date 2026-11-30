import type { Random } from "../time/random";
import type { CollectionSchema } from "../store";
import type { FitnessConfig } from "./fitness-config";
import { summarize } from "./fitness";
import { applyMutation } from "./mutation-apply";
import type {
  EvolutionEffect,
  EvolutionInput,
  EvolutionState,
  Specimen,
  TaskRecord,
  Translate,
  Trial,
  TrialMode,
  UndoToken,
} from "./types";

/**
 * Trials (clayos-evolution Requirement 10): when to ask for a mutation, how an
 * answer starts a Trial, whose Turn it is, when the Trial_Window is reached and
 * how a Trial is stopped. Pure: every function takes the state and returns a
 * new one. Running the Selection when a window is reached is the engine's job
 * (it composes this module with `selection.ts`).
 */

export interface TrialsContext {
  /** Record ids only. */
  random: Random;
  config: FitnessConfig;
  runMode: "interactive" | "compressed";
  /** Store_Schema, Internal_Collections excluded. */
  schema: readonly CollectionSchema[];
  t?: Translate;
}

export type BackgroundMode = Exclude<TrialMode, "live">;

const DAY_MS = 86_400_000;

interface WindowShape {
  tasksEach: number;
  maxDays?: number;
  minTasksOnDayLimit?: number;
}

/** The background Trial_Mode: compressed under a compressed run, else pilot under Pilot_Mode, else real-use. */
export function backgroundMode(state: Pick<EvolutionState, "pilotMode">, runMode: TrialsContext["runMode"]): BackgroundMode {
  if (runMode === "compressed") return "compressed";
  return state.pilotMode ? "pilot" : "real-use";
}

/** Ended Tasks of the Incumbent before a background ask, for a Trial_Mode (a live ask has none). */
export function thresholdFor(mode: TrialMode, config: FitnessConfig): number {
  return mode === "live" ? 0 : config.mutationThreshold[mode];
}

export function incumbentOf(state: EvolutionState, species: string): Specimen | undefined {
  return state.specimens.find((s) => s.species === species && s.status === "alive");
}

/** The Candidate that is on trial, which carries the running Trial. */
export function candidateOnTrial(state: EvolutionState, species: string): Specimen | undefined {
  return state.specimens.find((s) => s.species === species && s.status === "on trial" && s.trial);
}

export function runningTrial(state: EvolutionState, species: string): Trial | undefined {
  return candidateOnTrial(state, species)?.trial;
}

/** One more than the species' highest Version_Number. */
export function nextVersionOf(state: EvolutionState, species: string): number {
  return state.specimens.reduce((max, s) => (s.species === species ? Math.max(max, s.version) : max), 0) + 1;
}

const endMs = (task: TaskRecord): number => Date.parse(task.startedAt) + task.durationMs;

/** The Incumbent's ended Tasks since `askFrom` (all of them when it has none). */
export function endedTasksSinceAskFrom(state: EvolutionState, incumbent: Specimen): TaskRecord[] {
  const from = incumbent.askFrom ? Date.parse(incumbent.askFrom) : Number.NEGATIVE_INFINITY;
  return state.tasks.filter((task) => task.genomeId === incumbent.id && endMs(task) >= from);
}

/**
 * Sets a Specimen's ask counters back to the mode's threshold, counting from
 * `at`. Called for the Incumbent after every Trial (Selection, stopped Trial,
 * extinction), so earlier `null` answers never stretch the next wait.
 */
export function resetAsk(specimen: Specimen, at: Date, mode: BackgroundMode, config: FitnessConfig): Specimen {
  return { ...specimen, askFrom: at.toISOString(), askAfter: config.mutationThreshold[mode] };
}

function replaceSpecimen(state: EvolutionState, next: Specimen): EvolutionState {
  return { ...state, specimens: state.specimens.map((s) => (s.id === next.id ? next : s)) };
}

/**
 * Called after each ended Task of `species`. When the species has an
 * Incumbent, no Trial, no pending ask and enough ended Tasks since `askFrom`,
 * emits a background `askMutation` and records the pending ask.
 */
export function askAfterTask(
  state: EvolutionState,
  species: string,
  ctx: TrialsContext,
): { state: EvolutionState; effects: EvolutionEffect[] } {
  const none = { state, effects: [] as EvolutionEffect[] };
  const incumbent = incumbentOf(state, species);
  if (!incumbent || candidateOnTrial(state, species) || state.pendingAsk[species]) return none;
  if (endedTasksSinceAskFrom(state, incumbent).length < incumbent.askAfter) return none;
  const mode = backgroundMode(state, ctx.runMode);
  return ask(state, incumbent, mode);
}

/** A live "Mutate now" asks at once, whatever the counts. No-op while a Trial runs or an ask is pending. */
export function requestLive(
  state: EvolutionState,
  species: string,
): { state: EvolutionState; effects: EvolutionEffect[] } {
  const none = { state, effects: [] as EvolutionEffect[] };
  const incumbent = incumbentOf(state, species);
  if (!incumbent || candidateOnTrial(state, species) || state.pendingAsk[species]) return none;
  return ask(state, incumbent, "live");
}

function ask(
  state: EvolutionState,
  incumbent: Specimen,
  mode: TrialMode,
): { state: EvolutionState; effects: EvolutionEffect[] } {
  const fitness = summarize(state.tasks.filter((task) => task.genomeId === incumbent.id));
  return {
    state: { ...state, pendingAsk: { ...state.pendingAsk, [incumbent.species]: mode } },
    effects: [
      {
        kind: "askMutation",
        species: incumbent.species,
        mode,
        incumbent: incumbent.genome,
        fitness,
        nextVersion: nextVersionOf(state, incumbent.species),
      },
    ],
  };
}

/**
 * Handles `mutationAnswered`. A stale answer (a Trial is running or there is
 * no Incumbent) is dropped. A `null` or discarded answer to a background ask
 * adds one more threshold to the Incumbent's `askAfter` and emits nothing for
 * `null`; a discarded proposal emits `mutationDiscarded` (and backs off the
 * same way, so a bad proposal is not asked again after every Task). An accepted
 * answer adds the Candidate as `on trial` and starts the Trial.
 */
export function answerMutation(
  state: EvolutionState,
  input: Extract<EvolutionInput, { kind: "mutationAnswered" }>,
  ctx: TrialsContext,
  now: Date,
): { state: EvolutionState; effects: EvolutionEffect[] } {
  const { species, mode } = input;
  const { [species]: _answered, ...pendingAsk } = state.pendingAsk;
  const cleared: EvolutionState = { ...state, pendingAsk };
  const incumbent = incumbentOf(cleared, species);
  if (!incumbent || candidateOnTrial(cleared, species)) return { state: cleared, effects: [] };

  const backOff = (): EvolutionState =>
    mode === "live"
      ? cleared
      : replaceSpecimen(cleared, { ...incumbent, askAfter: incumbent.askAfter + thresholdFor(mode, ctx.config) });

  if (!input.proposal) {
    return {
      state: backOff(),
      effects: mode === "live" ? [{ kind: "mutationDiscarded", species, mode, reason: input.why ?? "none" }] : [],
    };
  }

  const version = nextVersionOf(cleared, species);
  const result = applyMutation(incumbent.genome, input.proposal, { schema: ctx.schema, version, now });
  if (result.kind === "discarded") {
    return { state: backOff(), effects: [{ kind: "mutationDiscarded", species, mode, reason: result.reason }] };
  }

  const startedAt = now.toISOString();
  const trial: Trial = {
    id: newTrialId(cleared, ctx.random),
    mode,
    incumbentId: incumbent.id,
    candidateId: result.candidate.id,
    startedAt,
    hypothesis: input.proposal.hypothesis,
  };
  const candidate: Specimen = {
    id: result.candidate.id,
    species,
    genome: result.candidate,
    status: "on trial",
    number: cleared.nextSpecimenNumber,
    version,
    nickname: input.proposal.nickname,
    enteredAt: startedAt,
    incumbentSince: null,
    askFrom: null,
    askAfter: thresholdFor(backgroundMode(cleared, ctx.runMode), ctx.config),
    trial,
  };
  const next: EvolutionState = {
    ...cleared,
    specimens: [...cleared.specimens, candidate],
    nextSpecimenNumber: cleared.nextSpecimenNumber + 1,
  };
  return {
    state: next,
    effects: [
      { kind: "trialStarted", trial, fromVersion: incumbent.version, toVersion: version },
      { kind: "turnChanged", species, genomeId: turnOf(next, species) ?? incumbent.id },
    ],
  };
}

function newTrialId(state: EvolutionState, random: Random): string {
  const used = new Set(state.specimens.map((s) => s.trial?.id));
  let id = `trial-${random.nextU32().toString(36)}`;
  while (used.has(id)) id = `trial-${random.nextU32().toString(36)}`;
  return id;
}

/** Task_Records tagged with a Trial, for one version. */
export function trialTasks(state: EvolutionState, trial: Trial, genomeId: string): TaskRecord[] {
  return state.tasks.filter((task) => task.trialId === trial.id && task.genomeId === genomeId);
}

/**
 * Whose Turn it is: the version with fewer Trial Tasks, the Candidate on a
 * tie. Without a running Trial it is the Incumbent (or null with none).
 */
export function turnOf(state: EvolutionState, species: string): string | null {
  const candidate = candidateOnTrial(state, species);
  const incumbent = incumbentOf(state, species);
  if (!candidate?.trial) return incumbent?.id ?? null;
  const trial = candidate.trial;
  const incumbentCount = trialTasks(state, trial, trial.incumbentId).length;
  const candidateCount = trialTasks(state, trial, trial.candidateId).length;
  return incumbentCount < candidateCount ? trial.incumbentId : trial.candidateId;
}

export type TrialWindowStatus =
  | { reached: false }
  | {
      reached: true;
      /** `tasks`: both versions have `tasksEach` Tasks. `days`: the day limit passed first. */
      by: "tasks" | "days";
      incumbentTasks: number;
      candidateTasks: number;
      /** True when a day-limited window ended with fewer than `minTasksOnDayLimit` Tasks for either version. */
      tooFew: boolean;
    };

/**
 * The Trial_Window check for a species' running Trial: `tasksEach` Tasks for
 * each version, or `maxDays` since `startedAt` (real-use: 20 Tasks each or 7
 * days; a day-limited window needs `minTasksOnDayLimit` Tasks per version,
 * else the Incumbent stays). The engine runs the Selection when it is reached.
 */
export function trialWindowStatus(
  state: EvolutionState,
  species: string,
  now: Date,
  config: FitnessConfig,
): TrialWindowStatus {
  const trial = runningTrial(state, species);
  if (!trial) return { reached: false };
  const window: WindowShape = config.trialWindow[trial.mode];
  const incumbentTasks = trialTasks(state, trial, trial.incumbentId).length;
  const candidateTasks = trialTasks(state, trial, trial.candidateId).length;
  if (incumbentTasks >= window.tasksEach && candidateTasks >= window.tasksEach) {
    return { reached: true, by: "tasks", incumbentTasks, candidateTasks, tooFew: false };
  }
  if (window.maxDays !== undefined && now.getTime() - Date.parse(trial.startedAt) >= window.maxDays * DAY_MS) {
    const floor = window.minTasksOnDayLimit ?? 0;
    return {
      reached: true,
      by: "days",
      incumbentTasks,
      candidateTasks,
      tooFew: incumbentTasks < floor || candidateTasks < floor,
    };
  }
  return { reached: false };
}

/**
 * "Stop the mutation": the Candidate becomes a `fossil` with the `stopped`
 * cause and no Selection is recorded. The Incumbent's ask counters return to
 * the mode's threshold. A no-op without a running Trial.
 */
export function stopTrial(
  state: EvolutionState,
  species: string,
  at: Date,
  ctx: TrialsContext,
): { state: EvolutionState; effects: EvolutionEffect[]; token?: UndoToken } {
  const candidate = candidateOnTrial(state, species);
  const incumbent = incumbentOf(state, species);
  if (!candidate?.trial) return { state, effects: [] };
  const token: UndoToken = {
    specimens: [
      {
        id: candidate.id,
        status: candidate.status,
        ...(candidate.cause ? { cause: candidate.cause } : {}),
        ...(candidate.diedAt ? { diedAt: candidate.diedAt } : {}),
        trial: candidate.trial,
      },
      ...(incumbent
        ? [{ id: incumbent.id, status: incumbent.status, askFrom: incumbent.askFrom, askAfter: incumbent.askAfter }]
        : []),
    ],
    endedTrial: candidate.trial,
  };
  const { trial: _ended, ...rest } = candidate;
  const fossil: Specimen = {
    ...rest,
    status: "fossil",
    diedAt: at.toISOString(),
    cause: {
      kind: "stopped",
      sentence: ctx.t ? ctx.t("evolution.cause.stopped", { nickname: candidate.nickname }) : "Stopped by you.",
    },
  };
  let next = replaceSpecimen(state, fossil);
  if (incumbent) next = replaceSpecimen(next, resetAsk(incumbent, at, backgroundMode(next, ctx.runMode), ctx.config));
  return { state: next, effects: [{ kind: "trialStopped", species, candidateId: candidate.id }], token };
}
