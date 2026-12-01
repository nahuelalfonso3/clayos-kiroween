import { diffRecords, type EvolutionCollection } from "../../core/evolution/records";
import { createEvolutionLoop, type EvolutionLoop, type LoopStep } from "../../core/evolution/loop";
import { createEvolutionState } from "../../core/evolution/engine";
import type {
  EngineContext,
  EvolutionEffect,
  EvolutionInput,
  EvolutionState,
  MutationSource,
} from "../../core/evolution/types";
import type { DataStore } from "../../core/store";
import { LookSignalSchema, type LookSignal } from "../../core/visual";
import { localDateKey } from "../../core/time/local-time";
import type { EnvironmentId, EnvironmentUse } from "../../core/environments";
import type { SinkEvent } from "../renderer/GenomeRenderer";

/** An App_Window_Event: a window of a genome opened or closed. */
export interface AppWindowEvent {
  action: "opened" | "closed";
  genomeId: string;
  species: string;
  at: Date;
}

export interface FitnessRecorderDeps {
  store: DataStore;
  profileId: string;
  ctx: EngineContext;
  source: MutationSource;
  /** The state rebuilt from the store with `fromRecords`; empty by default. */
  initial?: EvolutionState;
  /** Receives the engine effects of each applied input, in the same pass as the subscribers. */
  onEffects: (effects: readonly EvolutionEffect[], step: LoopStep) => void;
  /** The Environment a Task starts under. Everyday by default. */
  currentEnvironment?: () => EnvironmentId;
  /** The IANA zone that decides the local day of a use. */
  timeZone?: string;
  /** The Environment_Use records loaded from the store. */
  initialUses?: readonly EnvironmentUse[];
}

export interface FitnessRecorder {
  getState(): EvolutionState;
  /** One Kit_Event on its way to the sink becomes one `kit` input. */
  recordSink(event: SinkEvent): void;
  /** One App_Window_Event becomes one `window` input. */
  recordWindow(event: AppWindowEvent): void;
  /** Stores one Look_Signal in `look-signals`, on the same write queue. Invalid signals are dropped. */
  recordLookSignal(signal: LookSignal): void;
  /** Removes one Look_Signal from `look-signals`, on the same write queue. */
  forgetLookSignal(id: string): void;
  /** Any other engine input (requestMutation, stopTrial, revive, ...). */
  dispatch(input: EvolutionInput): void;
  subscribe(listener: (state: EvolutionState) => void): () => void;
  /** Resolves when no proposal is in flight and every write has finished or failed. */
  settled(): Promise<void>;
  /** Every counted Task start, by species, Environment and local day. */
  getEnvironmentUse(): readonly EnvironmentUse[];
  /** Replaces the state and the use map after the store changed underneath (memory edits). */
  reload(next: { state: EvolutionState; uses: readonly EnvironmentUse[] }): void;
}

const LOOK_SIGNALS = "look-signals";
const ENVIRONMENT_USE = "environment-use";
const COLLECTIONS: readonly EvolutionCollection[] = ["specimens", "tasks", "selections"];

export function createFitnessRecorder(deps: FitnessRecorderDeps): FitnessRecorder {
  const initial = deps.initial ?? createEvolutionState();
  const loop: EvolutionLoop = createEvolutionLoop(deps.ctx, deps.source, initial);
  const listeners = new Set<(state: EvolutionState) => void>();
  /** The last state whose records are known to be in the store. */
  let persisted = initial;
  let writes: Promise<void> = Promise.resolve();
  const currentEnvironment = deps.currentEnvironment ?? ((): EnvironmentId => "everyday");
  const timeZone = deps.timeZone ?? "UTC";
  const useKey = (u: { environment: string; day: string; species: string }): string =>
    `use:${u.environment}:${u.day}:${u.species}`;
  const toMap = (uses: readonly EnvironmentUse[]): Map<string, EnvironmentUse> =>
    new Map(uses.map((u) => [useKey(u), { ...u }]));
  let uses = toMap(deps.initialUses ?? []);
  /** The state before the step being handled, to find Task starts. */
  let previous = initial;

  /** Diffs against what is persisted, so a failed write is retried by the next diff. */
  function persist(target: EvolutionState): void {
    writes = writes.then(async () => {
      const diff = diffRecords(persisted, target);
      try {
        for (const name of COLLECTIONS) {
          for (const record of diff.puts[name]) await deps.store.put(deps.profileId, name, record);
          for (const id of diff.removes[name]) await deps.store.remove(deps.profileId, name, id);
        }
        persisted = target;
      } catch {
        // Keep `persisted`; the next step's diff includes these records again.
      }
    });
  }

  /** Runs one write after the queued ones; a failure never blocks the queue. */
  function enqueue(write: () => Promise<void>): void {
    writes = writes.then(async () => {
      try {
        await write();
      } catch {
        // A lost signal only delays the look detector; nothing else depends on it.
      }
    });
  }

  /** Counts each OpenTask the previous state did not have as one use. */
  function countStarts(step: LoopStep): void {
    for (const [genomeId, task] of Object.entries(step.state.openTasks)) {
      if (genomeId in previous.openTasks) continue;
      const startedAt = new Date(task.startedAt);
      const environment = currentEnvironment();
      const day = localDateKey(startedAt, timeZone);
      const key = useKey({ environment, day, species: task.species });
      const existing = uses.get(key);
      const next: EnvironmentUse = {
        species: task.species,
        environment,
        day,
        count: (existing?.count ?? 0) + 1,
        lastAt: task.startedAt,
      };
      uses.set(key, next);
      enqueue(() => deps.store.put(deps.profileId, ENVIRONMENT_USE, { id: key, ...next }));
    }
  }

  loop.subscribe((step) => {
    countStarts(step);
    previous = step.state;
    persist(step.state);
    if (step.effects.length > 0) deps.onEffects(step.effects, step);
    for (const listener of [...listeners]) listener(step.state);
  });

  return {
    getState: () => loop.getState(),
    recordSink(event) {
      loop.dispatch({ kind: "kit", type: event.type, genomeId: event.genomeId, at: event.at });
    },
    recordWindow(event) {
      loop.dispatch({
        kind: "window",
        action: event.action,
        genomeId: event.genomeId,
        species: event.species,
        at: event.at,
      });
    },
    recordLookSignal(signal) {
      const parsed = LookSignalSchema.safeParse(signal);
      if (!parsed.success) return;
      enqueue(() => deps.store.put(deps.profileId, LOOK_SIGNALS, parsed.data));
    },
    forgetLookSignal(id) {
      enqueue(() => deps.store.remove(deps.profileId, LOOK_SIGNALS, id));
    },
    dispatch: (input) => loop.dispatch(input),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getEnvironmentUse: () => [...uses.values()].map((u) => ({ ...u })),
    reload(next) {
      loop.reset(next.state);
      previous = next.state;
      persisted = next.state;
      uses = toMap(next.uses);
    },
    async settled() {
      await loop.settled();
      await writes;
    },
  };
}
