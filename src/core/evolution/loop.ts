import { createEvolutionState, evolve } from "./engine";
import type {
  EngineContext,
  EvolutionEffect,
  EvolutionInput,
  EvolutionState,
  MutationSource,
  UndoToken,
} from "./types";

/**
 * The small async part of the Evolution_Engine, still pure TypeScript
 * (clayos-evolution Requirements 2.3, 2.5, 2.6).
 *
 * - `dispatch` queues inputs and applies them one at a time, so two events never
 *   interleave inside one `evolve`.
 * - Each `askMutation` effect calls `source.propose(...)`; when it resolves the
 *   loop queues `mutationAnswered`. Kit inputs are never blocked by a proposal in flight.
 * - `runScript` awaits every proposal before the next input, which makes a run
 *   fully deterministic on a scripted Clock.
 */

/**
 * An input of a script. The two extra kinds name things only known at run time:
 * the id of a species' latest Selection and the token of the latest undoable effect.
 */
export type ScriptItem =
  | EvolutionInput
  | { kind: "undoLatestSelection"; species: string; at: Date }
  | { kind: "restoreLast" };

/** One applied input with the state and effects it produced. */
export interface LoopStep {
  input: EvolutionInput;
  state: EvolutionState;
  effects: EvolutionEffect[];
}

export type LoopListener = (step: LoopStep) => void;

export interface EvolutionLoop {
  getState(): EvolutionState;
  /** Queues the input and applies it (and anything queued before it) synchronously. */
  dispatch(input: EvolutionInput): void;
  /** Resolves when no proposal is in flight and the queue is empty. */
  settled(): Promise<void>;
  /** Replaces the state and keeps the listeners. An answer still in flight is applied to the new state. */
  reset(state: EvolutionState): void;
  /** Applies each item in order, awaiting every proposal before the next item. Returns every applied step. */
  runScript(items: readonly ScriptItem[]): Promise<LoopStep[]>;
  subscribe(listener: LoopListener): () => void;
}

export function createEvolutionLoop(
  ctx: EngineContext,
  source: MutationSource,
  initial: EvolutionState = createEvolutionState(),
): EvolutionLoop {
  let state = initial;
  let lastToken: UndoToken | null = null;
  let draining = false;
  const queue: EvolutionInput[] = [];
  const inflight = new Set<Promise<void>>();
  const listeners = new Set<LoopListener>();

  function ask(effect: Extract<EvolutionEffect, { kind: "askMutation" }>): void {
    const run = async (): Promise<void> => {
      let answer: Awaited<ReturnType<MutationSource["propose"]>>;
      try {
        answer = await source.propose({
          species: effect.species,
          mode: effect.mode,
          incumbent: effect.incumbent,
          fitness: effect.fitness,
          schema: ctx.schema,
          nextVersion: effect.nextVersion,
        });
      } catch {
        answer = { proposal: null, why: "error" };
      }
      dispatch(
        answer.proposal
          ? { kind: "mutationAnswered", species: effect.species, mode: effect.mode, proposal: answer.proposal }
          : { kind: "mutationAnswered", species: effect.species, mode: effect.mode, proposal: null, why: answer.why },
      );
    };
    const promise = run().finally(() => inflight.delete(promise));
    inflight.add(promise);
  }

  function drain(): void {
    if (draining) return;
    draining = true;
    try {
      while (queue.length > 0) {
        const input = queue.shift() as EvolutionInput;
        const result = evolve(state, input, ctx);
        state = result.state;
        for (const effect of result.effects) {
          if (effect.kind === "selected" || effect.kind === "extinct" || effect.kind === "revived") {
            lastToken = effect.token;
          }
        }
        const step: LoopStep = { input, state, effects: result.effects };
        for (const listener of [...listeners]) listener(step);
        for (const effect of result.effects) if (effect.kind === "askMutation") ask(effect);
      }
    } finally {
      draining = false;
    }
  }

  function dispatch(input: EvolutionInput): void {
    queue.push(input);
    drain();
  }

  async function settled(): Promise<void> {
    while (inflight.size > 0) await Promise.all([...inflight]);
  }

  function resolve(item: ScriptItem): EvolutionInput | null {
    if (item.kind === "undoLatestSelection") {
      const latest = [...state.selections].reverse().find((s) => s.species === item.species);
      return { kind: "undoSelection", selectionId: latest?.id ?? "none", at: item.at };
    }
    if (item.kind === "restoreLast") return lastToken ? { kind: "restore", token: lastToken } : null;
    return item;
  }

  async function runScript(items: readonly ScriptItem[]): Promise<LoopStep[]> {
    const steps: LoopStep[] = [];
    const unsubscribe = subscribe((step) => steps.push(step));
    try {
      for (const item of items) {
        const input = resolve(item);
        if (input) dispatch(input);
        await settled();
      }
    } finally {
      unsubscribe();
    }
    return steps;
  }

  function subscribe(listener: LoopListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function reset(next: EvolutionState): void {
    state = next;
    lastToken = null;
  }

  return { getState: () => state, dispatch, settled, reset, runScript, subscribe };
}
