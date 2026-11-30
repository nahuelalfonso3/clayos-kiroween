import { checkExtinction, removeNewborn, restore, revert, revive } from "./extinction";
import { nextSpecimenNumber, nextVersion } from "./lineage";
import { applyTaskInput, endIdleTasks } from "./tasks";
import { baseThreshold, select, undoSelection } from "./selection";
import {
  answerMutation,
  askAfterTask,
  candidateOnTrial,
  requestLive,
  stopTrial,
  trialWindowStatus,
  turnOf,
} from "./trials";
import type { EngineContext, EvolutionEffect, EvolutionInput, EvolutionState, Specimen } from "./types";

/**
 * The Evolution_Engine: a reducer that routes every EvolutionInput to the modules of
 * tasks, trials, selection, extinction and lineage (clayos-evolution Requirement 2).
 *
 * It never mutates its arguments, never awaits, reads time only from the input's
 * instant and `ctx.clock`, and randomness only from `ctx.random`. Asking a model for
 * a proposal is an `askMutation` effect; the answer comes back as `mutationAnswered`.
 */

/** A state with no Specimen, Task or Selection. */
export function createEvolutionState(): EvolutionState {
  return {
    specimens: [],
    tasks: [],
    openTasks: {},
    selections: [],
    pilotMode: false,
    nextSpecimenNumber: 1,
    lastClosed: {},
    pendingAsk: {},
  };
}

interface Step {
  state: EvolutionState;
  effects: EvolutionEffect[];
}

const VERSION_IN_ID = /-v(\d+)$/;

function addNewborn(
  state: EvolutionState,
  input: Extract<EvolutionInput, { kind: "addNewborn" }>,
  ctx: EngineContext,
): EvolutionState {
  const { genome } = input;
  if (state.specimens.some((s) => s.id === genome.id)) return state;
  const at = input.at.toISOString();
  const number = nextSpecimenNumber(state.nextSpecimenNumber, state.specimens);
  const fromId = VERSION_IN_ID.exec(genome.id);
  const version = fromId ? Number(fromId[1]) : nextVersion(state.specimens, genome.species);
  const specimen: Specimen = {
    id: genome.id,
    species: genome.species,
    genome,
    status: "alive",
    number,
    version,
    nickname: input.nickname.slice(0, 24),
    enteredAt: at,
    incumbentSince: at,
    askFrom: at,
    askAfter: baseThreshold(ctx, state.pilotMode),
  };
  return { ...state, specimens: [...state.specimens, specimen], nextSpecimenNumber: number + 1 };
}

function rewriteLocked(state: EvolutionState, genomeId: string, path: string, lock: boolean): EvolutionState {
  const target = state.specimens.find((s) => s.id === genomeId);
  if (!target || target.status !== "alive") return state;
  const has = target.genome.locked.includes(path);
  if (lock === has) return state;
  const locked = lock ? [...target.genome.locked, path] : target.genome.locked.filter((p) => p !== path);
  const specimens = state.specimens.map((s) => (s.id === genomeId ? { ...s, genome: { ...s.genome, locked } } : s));
  return { ...state, specimens };
}

function route(state: EvolutionState, input: EvolutionInput, now: Date, ctx: EngineContext): Step {
  const trialsCtx = {
    random: ctx.random,
    config: ctx.config,
    runMode: ctx.runMode,
    schema: ctx.schema,
    t: ctx.t,
  };
  const extCtx = { config: ctx.config, runMode: ctx.runMode, t: ctx.t };
  const none = (s: EvolutionState): Step => ({ state: s, effects: [] });

  switch (input.kind) {
    case "kit":
    case "window":
      return none(state);
    case "tick":
      return checkExtinction(state, input.at, extCtx);
    case "addNewborn":
      return none(addNewborn(state, input, ctx));
    case "removeNewborn":
      return none(removeNewborn(state, input.genomeId));
    case "requestMutation":
      return requestLive(state, input.species);
    case "mutationAnswered":
      return answerMutation(state, input, trialsCtx, now);
    case "stopTrial":
      return stopTrial(state, input.species, input.at, trialsCtx);
    case "revive":
      return revive(state, input.genomeId, input.at, extCtx);
    case "revert":
      return revert(state, input.species, input.at, extCtx);
    case "undoSelection":
      return none(undoSelection(state, input.selectionId, input.at, ctx));
    case "restore":
      return none(restore(state, input.token));
    case "lockGene":
      return none(rewriteLocked(state, input.genomeId, input.path, true));
    case "unlockGene":
      return none(rewriteLocked(state, input.genomeId, input.path, false));
    case "setPilotMode":
      return none(state.pilotMode === input.on ? state : { ...state, pilotMode: input.on });
  }
}

function speciesOf(state: EvolutionState): string[] {
  return [...new Set(state.specimens.map((s) => s.species))];
}

export function evolve(
  state: EvolutionState,
  input: EvolutionInput,
  ctx: EngineContext,
): { state: EvolutionState; effects: EvolutionEffect[] } {
  const now = "at" in input ? input.at : ctx.clock.now();
  const taskCtx = { random: ctx.random, config: ctx.config };
  const before = state;

  // 1. Kit and window events, and the idle limit for every input.
  let current = applyTaskInput(state, input, taskCtx);
  if (!("at" in input)) current = endIdleTasks(current, now, taskCtx);
  const endedSpecies = new Set(current.tasks.slice(before.tasks.length).map((t) => t.species));

  // 2. The input's own effect.
  const routed = route(current, input, now, ctx);
  current = routed.state;
  const effects: EvolutionEffect[] = [...routed.effects];

  // 3. Trial_Windows: run the Selection of every Trial whose window is reached.
  for (const species of speciesOf(current)) {
    const candidate = candidateOnTrial(current, species);
    if (!candidate?.trial) continue;
    const status = trialWindowStatus(current, species, now, ctx.config);
    if (!status.reached) continue;
    const result = select(candidate.trial, current.tasks, ctx, {
      state: current,
      at: now,
      dayLimit: status.by === "days",
    });
    current = result.state;
    effects.push({ kind: "selected", selection: result.selection, token: result.token });
  }

  // 4. Background asks for species that ended a Task in this step.
  for (const species of endedSpecies) {
    if (!current.specimens.some((s) => s.species === species)) continue;
    const asked = askAfterTask(current, species, trialsCtx(ctx));
    current = asked.state;
    effects.push(...asked.effects);
  }

  // 5. Turn changes the steps above did not already announce.
  const announced = new Set(effects.flatMap((e) => (e.kind === "turnChanged" ? [e.species] : [])));
  for (const species of speciesOf(current)) {
    if (announced.has(species)) continue;
    const was = turnOf(before, species);
    const is = turnOf(current, species);
    if (was !== null && is !== null && was !== is) effects.push({ kind: "turnChanged", species, genomeId: is });
  }

  return { state: current, effects };
}

function trialsCtx(ctx: EngineContext) {
  return { random: ctx.random, config: ctx.config, runMode: ctx.runMode, schema: ctx.schema, t: ctx.t };
}
