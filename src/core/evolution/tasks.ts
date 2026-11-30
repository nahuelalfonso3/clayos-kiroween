import type { Random } from "../time/random";
import type { FitnessConfig } from "./fitness-config";
import type { EvolutionInput, EvolutionState, OpenTask, TaskRecord } from "./types";

/**
 * Kit events and window events become open Tasks, and ended Tasks become
 * Task_Records (clayos-evolution Requirement 4). Pure: the caller passes the
 * state and gets a new one; the input's own instant is the only clock.
 */

export interface TaskContext {
  /** Record ids only. */
  random: Random;
  /** Reads `taskIdleLimitMs` and `reopenIntervalMs`. */
  config: Pick<FitnessConfig, "taskIdleLimitMs" | "reopenIntervalMs">;
}

function newRecordId(state: EvolutionState, random: Random): string {
  const used = new Set(state.tasks.map((task) => task.id));
  let id = `task-${random.nextU32().toString(36)}`;
  while (used.has(id)) id = `task-${random.nextU32().toString(36)}`;
  return id;
}

function endTask(
  state: EvolutionState,
  open: OpenTask,
  outcome: TaskRecord["outcome"],
  endedAtMs: number,
  random: Random,
): EvolutionState {
  const { [open.genomeId]: _removed, ...openTasks } = state.openTasks;
  const record: TaskRecord = {
    id: newRecordId(state, random),
    genomeId: open.genomeId,
    species: open.species,
    startedAt: open.startedAt,
    durationMs: Math.max(0, endedAtMs - Date.parse(open.startedAt)),
    steps: open.steps,
    outcome,
    undos: open.undos,
    reopened: false,
    searched: open.searched,
    trialId: open.trialId,
  };
  return { ...state, openTasks, tasks: [...state.tasks, record] };
}

/** Ends, as abandoned at their last event, every open Task idle for at least the limit at `now`. */
export function endIdleTasks(state: EvolutionState, now: Date, ctx: TaskContext): EvolutionState {
  let next = state;
  for (const open of Object.values(state.openTasks)) {
    const last = Date.parse(open.lastEventAt);
    if (now.getTime() - last >= ctx.config.taskIdleLimitMs) {
      next = endTask(next, open, "abandoned", last, ctx.random);
    }
  }
  return next;
}

function runningTrialId(state: EvolutionState, species: string): string | null {
  const running = state.specimens.find((s) => s.species === species && s.status === "on trial" && s.trial);
  return running?.trial?.id ?? null;
}

/**
 * Applies one input to the Task part of the state. Inputs that are neither kit
 * nor window events only run the idle check (when they carry an instant).
 */
export function applyTaskInput(state: EvolutionState, input: EvolutionInput, ctx: TaskContext): EvolutionState {
  let next = "at" in input ? endIdleTasks(state, input.at, ctx) : state;

  if (input.kind === "kit") {
    const at = input.at.toISOString();
    const open = next.openTasks[input.genomeId];
    if (input.type === "taskStarted") {
      if (open) return next;
      const specimen = next.specimens.find((s) => s.id === input.genomeId);
      if (!specimen) return next;
      const task: OpenTask = {
        genomeId: input.genomeId,
        species: specimen.species,
        startedAt: at,
        lastEventAt: at,
        steps: 0,
        undos: 0,
        searched: false,
        trialId: runningTrialId(next, specimen.species),
      };
      return { ...next, openTasks: { ...next.openTasks, [input.genomeId]: task } };
    }
    if (!open) return next;
    if (input.type === "taskFinished" || input.type === "abandoned") {
      return endTask(next, open, input.type === "taskFinished" ? "finished" : "abandoned", input.at.getTime(), ctx.random);
    }
    const updated: OpenTask = { ...open, lastEventAt: at };
    if (input.type === "step") updated.steps += 1;
    else if (input.type === "undo") updated.undos += 1;
    else if (input.type === "search") updated.searched = true;
    return { ...next, openTasks: { ...next.openTasks, [input.genomeId]: updated } };
  }

  if (input.kind === "window") {
    if (input.action === "closed") {
      return { ...next, lastClosed: { ...next.lastClosed, [input.species]: { genomeId: input.genomeId, at: input.at.toISOString() } } };
    }
    const closed = next.lastClosed[input.species];
    if (!closed) return next;
    const { [input.species]: _consumed, ...lastClosed } = next.lastClosed;
    next = { ...next, lastClosed };
    if (input.at.getTime() - Date.parse(closed.at) > ctx.config.reopenIntervalMs) return next;
    let index = -1;
    for (let i = next.tasks.length - 1; i >= 0; i--) {
      if (next.tasks[i]!.genomeId === closed.genomeId) {
        index = i;
        break;
      }
    }
    if (index < 0) return next;
    const tasks = next.tasks.map((task, i) => (i === index ? { ...task, reopened: true } : task));
    return { ...next, tasks };
  }

  return next;
}
