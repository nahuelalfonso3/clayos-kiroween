import type { FitnessConfig } from "./fitness-config";
import { baseThreshold } from "./selection";
import { backgroundMode } from "./trials";
import type {
  CauseOfDeath,
  EvolutionEffect,
  EvolutionState,
  Specimen,
  TaskRecord,
  Translate,
  UndoToken,
} from "./types";

/**
 * Extinction, Revival, Revert and the birth Undo (clayos-evolution Requirements
 * 3.7, 14, 15, 17.10). Pure: every function takes the state and returns a new one.
 *
 * No function here adds a Specimen, and only `removeNewborn` removes one (the birth
 * Undo). Every other change only moves statuses, causes and `diedAt`, so ids,
 * Specimen_Numbers and lineage nodes stay and Fossils are never deleted.
 */

export interface ExtinctionContext {
  config: FitnessConfig;
  runMode: "interactive" | "compressed";
  t?: Translate;
}

export interface StatusChange {
  state: EvolutionState;
  effects: EvolutionEffect[];
  /** Present when something changed. */
  token?: UndoToken;
}

const DAY_MS = 86_400_000;

const endMs = (task: TaskRecord): number => Date.parse(task.startedAt) + task.durationMs;

const isLiving = (s: Specimen): boolean => s.status === "alive" || s.status === "on trial";
const isFossil = (s: Specimen): boolean => s.status === "fossil" || s.status === "extinct";

function snapshot(s: Specimen): UndoToken["specimens"][number] {
  return {
    id: s.id,
    status: s.status,
    ...(s.cause !== undefined ? { cause: s.cause } : {}),
    ...(s.diedAt !== undefined ? { diedAt: s.diedAt } : {}),
    ...(s.trial !== undefined ? { trial: s.trial } : {}),
    incumbentSince: s.incumbentSince,
    askFrom: s.askFrom,
    askAfter: s.askAfter,
  };
}

/** The Extinction_Window in days for the current mode: compressed, else pilot, else real-use. */
export function extinctionWindowDays(
  state: Pick<EvolutionState, "pilotMode">,
  ctx: Pick<ExtinctionContext, "config" | "runMode">,
): number {
  return ctx.config.extinctionWindowDays[backgroundMode(state, ctx.runMode)];
}

/**
 * The instant an Extinction_Window is counted from: the later of the species' last
 * ended Task and the instant its Incumbent entered the Population (or became the
 * Incumbent, so a revived Fossil is not extinct again on the next tick).
 */
export function extinctionReference(state: EvolutionState, incumbent: Specimen): number {
  let ref = Date.parse(incumbent.enteredAt);
  if (incumbent.incumbentSince) ref = Math.max(ref, Date.parse(incumbent.incumbentSince));
  for (const task of state.tasks) {
    if (task.species === incumbent.species) ref = Math.max(ref, endMs(task));
  }
  return ref;
}

/**
 * Called on each `tick`. A species with an Incumbent and no ended Task in its
 * Extinction_Window (a gap of at least the window) makes every Living_Specimen
 * `extinct` with the days in the Cause_Of_Death, ends any Trial and emits `extinct`.
 */
export function checkExtinction(state: EvolutionState, now: Date, ctx: ExtinctionContext): StatusChange {
  const windowMs = extinctionWindowDays(state, ctx) * DAY_MS;
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const threshold = baseThreshold(ctx, state.pilotMode);

  let next = state;
  const effects: EvolutionEffect[] = [];
  const tokens: UndoToken[] = [];

  const incumbents = state.specimens.filter((s) => s.status === "alive");
  for (const incumbent of incumbents) {
    const gap = nowMs - extinctionReference(state, incumbent);
    if (gap < windowMs) continue;
    const species = incumbent.species;
    const days = Math.floor(gap / DAY_MS);
    const living = next.specimens.filter((s) => s.species === species && isLiving(s));
    const endedTrial = living.find((s) => s.trial)?.trial;
    const cause: CauseOfDeath = {
      kind: "extinct",
      days,
      sentence: ctx.t ? ctx.t("evolution.cause.extinct", { days }) : `Not used for ${days} days.`,
    };
    const token: UndoToken = {
      specimens: living.map(snapshot),
      ...(endedTrial ? { endedTrial } : {}),
    };
    const ids = new Set(living.map((s) => s.id));
    const { [species]: _pending, ...pendingAsk } = next.pendingAsk;
    next = {
      ...next,
      pendingAsk,
      specimens: next.specimens.map((s): Specimen => {
        if (!ids.has(s.id)) return s;
        const { trial: _t, ...rest } = s;
        return {
          ...rest,
          status: "extinct",
          cause,
          diedAt: nowIso,
          ...(endedTrial && s.id === incumbent.id ? { askFrom: nowIso, askAfter: threshold } : {}),
        };
      }),
    };
    tokens.push(token);
    effects.push({ kind: "extinct", species, formerIncumbentId: incumbent.id, days, token });
  }

  if (tokens.length === 0) return { state, effects: [] };
  return { state: next, effects, token: mergeTokens(tokens) };
}

function mergeTokens(tokens: readonly UndoToken[]): UndoToken {
  const endedTrial = tokens.find((t) => t.endedTrial)?.endedTrial;
  return {
    specimens: tokens.flatMap((t) => t.specimens),
    ...(endedTrial ? { endedTrial } : {}),
  };
}

/**
 * Revival: a Fossil becomes the `alive` Incumbent of its species. With a
 * Living_Specimen in the species, the running Trial's Candidate becomes a `fossil`
 * (`stopped`), the Incumbent becomes a `fossil` with a `replaced` cause naming the
 * revived version, and the Fossil takes over. A no-op unless `genomeId` is a Fossil.
 */
export function revive(state: EvolutionState, genomeId: string, at: Date, ctx: ExtinctionContext): StatusChange {
  const target = state.specimens.find((s) => s.id === genomeId);
  if (!target || !isFossil(target)) return { state, effects: [] };

  const atIso = at.toISOString();
  const threshold = baseThreshold(ctx, state.pilotMode);
  const living = state.specimens.filter((s) => s.species === target.species && isLiving(s));
  const endedTrial = living.find((s) => s.trial)?.trial;
  const token: UndoToken = {
    specimens: [target, ...living].map(snapshot),
    ...(endedTrial ? { endedTrial } : {}),
  };
  const livingIds = new Set(living.map((s) => s.id));

  const replaced: CauseOfDeath = {
    kind: "replaced",
    by: target.id,
    sentence: ctx.t
      ? ctx.t("evolution.cause.replaced", { nickname: target.nickname, version: target.version })
      : `Replaced by v${target.version}.`,
  };

  const specimens = state.specimens.map((s): Specimen => {
    if (s.id === target.id) {
      const { cause: _c, diedAt: _d, ...rest } = s;
      return { ...rest, status: "alive", incumbentSince: atIso, askFrom: atIso, askAfter: threshold };
    }
    if (!livingIds.has(s.id)) return s;
    const { trial: _t, ...rest } = s;
    if (s.status === "on trial") {
      const stopped: CauseOfDeath = {
        kind: "stopped",
        sentence: ctx.t ? ctx.t("evolution.cause.stopped", { nickname: s.nickname }) : "Stopped by you.",
      };
      return { ...rest, status: "fossil", cause: stopped, diedAt: atIso };
    }
    return { ...rest, status: "fossil", cause: replaced, diedAt: atIso };
  });

  const effects: EvolutionEffect[] = [];
  const candidate = living.find((s) => s.status === "on trial");
  if (candidate) effects.push({ kind: "trialStopped", species: target.species, candidateId: candidate.id });
  effects.push({ kind: "revived", genomeId: target.id, token });
  return { state: { ...state, specimens }, effects, token };
}

/** Revert: revives the Incumbent's parent (the first parent that is a Fossil of the same species). */
export function revert(state: EvolutionState, species: string, at: Date, ctx: ExtinctionContext): StatusChange {
  const incumbent = state.specimens.find((s) => s.species === species && s.status === "alive");
  if (!incumbent) return { state, effects: [] };
  for (const parentId of incumbent.genome.parents) {
    const parent = state.specimens.find((s) => s.id === parentId);
    if (parent && parent.species === species && isFossil(parent)) return revive(state, parentId, at, ctx);
  }
  return { state, effects: [] };
}

/**
 * Writes an UndoToken back: each Specimen's status, cause, `diedAt`, Trial and ask
 * counters as they were. A Specimen the token names that is gone is skipped. A no-op
 * when the result would leave a species with two Incumbents or two Candidates, which
 * means the state moved on since the token was made.
 */
export function restore(state: EvolutionState, token: UndoToken): EvolutionState {
  const byId = new Map(token.specimens.map((e) => [e.id, e]));
  const specimens = state.specimens.map((s): Specimen => {
    const entry = byId.get(s.id);
    if (!entry) return s;
    const { cause: _c, diedAt: _d, trial: _t, ...rest } = s;
    return {
      ...rest,
      status: entry.status,
      ...(entry.cause !== undefined ? { cause: entry.cause } : {}),
      ...(entry.diedAt !== undefined ? { diedAt: entry.diedAt } : {}),
      ...(entry.trial !== undefined ? { trial: entry.trial } : {}),
      ...(entry.incumbentSince !== undefined ? { incumbentSince: entry.incumbentSince } : {}),
      ...(entry.askFrom !== undefined ? { askFrom: entry.askFrom } : {}),
      ...(entry.askAfter !== undefined ? { askAfter: entry.askAfter } : {}),
    };
  });

  const alive = new Set<string>();
  const onTrial = new Set<string>();
  for (const s of specimens) {
    if (s.status === "alive") {
      if (alive.has(s.species)) return state;
      alive.add(s.species);
    } else if (s.status === "on trial") {
      if (onTrial.has(s.species)) return state;
      onTrial.add(s.species);
    }
  }
  return { ...state, specimens };
}

/**
 * The birth Undo only (Requirement 3.7): removes the newborn's Specimen, every
 * Specimen descending from it, and their Task_Records, Trials and Selections. It is
 * the one operation that deletes a Specimen. `nextSpecimenNumber` is left alone, so
 * Specimen_Numbers are never reused. An unknown id is a no-op.
 */
export function removeNewborn(state: EvolutionState, genomeId: string): EvolutionState {
  if (!state.specimens.some((s) => s.id === genomeId)) return state;

  const removed = new Set<string>([genomeId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const s of state.specimens) {
      if (!removed.has(s.id) && s.genome.parents.some((p) => removed.has(p))) {
        removed.add(s.id);
        grew = true;
      }
    }
  }

  const gone = state.specimens.filter((s) => removed.has(s.id));
  const trialIds = new Set(gone.flatMap((s) => (s.trial ? [s.trial.id] : [])));
  const specimens = state.specimens.filter((s) => !removed.has(s.id));
  const speciesLeft = new Set(specimens.map((s) => s.species));

  const openTasks = Object.fromEntries(Object.entries(state.openTasks).filter(([id]) => !removed.has(id)));
  const lastClosed = Object.fromEntries(
    Object.entries(state.lastClosed).filter(([species, v]) => speciesLeft.has(species) && !removed.has(v.genomeId)),
  );
  const pendingAsk = Object.fromEntries(Object.entries(state.pendingAsk).filter(([species]) => speciesLeft.has(species)));

  return {
    ...state,
    specimens,
    tasks: state.tasks.filter((t) => !removed.has(t.genomeId) && !(t.trialId !== null && trialIds.has(t.trialId))),
    selections: state.selections.filter(
      (sel) =>
        !removed.has(sel.incumbentId) &&
        !removed.has(sel.candidateId) &&
        !removed.has(sel.survivorId) &&
        !removed.has(sel.fossilId),
    ),
    openTasks,
    lastClosed,
    pendingAsk,
  };
}
