import { loadUses } from "../../core/environments/records";
import { fromRecords } from "../../core/evolution/records";
import {
  MEMORY_COLLECTIONS,
  planDeletion,
  planEdit,
  type FactEdit,
  type MemoryCollection,
  type MemoryOptions,
  type ProfileRecords,
  type RecordPlan,
} from "../../core/memory";
import type { DataStore, StoreRecord } from "../../core/store";
import { LookSignalSchema, type LookSignal } from "../../core/visual";
import type { Translator } from "../../i18n/translate";
import type { EnvironmentHost } from "../environments/environment-host";
import type { FitnessRecorder } from "../evolution/fitness-recorder";
import type { ShellNotification } from "../notifications/notifications";
import type { LookHost } from "../visual-dna/look-host";

const STUDY_BLOCKS = "study-blocks";

export interface MemoryActionsDeps {
  store: DataStore;
  /** The Active_Profile. */
  profileId: string;
  recorder: Pick<FitnessRecorder, "settled" | "reload">;
  lookHost: Pick<LookHost, "settled" | "reload" | "getState">;
  envHost: Pick<EnvironmentHost, "settled" | "reload">;
  /** The options of the core planners, read fresh for each action. */
  options: () => MemoryOptions;
  t: Translator;
  notify: (n: ShellNotification) => void;
}

export type MemoryActionResult = { kind: "done" } | { kind: "failed" };

/** Reads the Memory_Collections of a profile. A collection that fails to read makes the whole read fail. */
export async function readProfileRecords(store: DataStore, profileId: string): Promise<ProfileRecords> {
  const entries = await Promise.all(
    MEMORY_COLLECTIONS.map(async (collection) => [collection, await store.read(profileId, collection)] as const),
  );
  return Object.fromEntries(entries) as Record<MemoryCollection, StoreRecord[]>;
}

/** Applies the plan to the store, trying every write even after one fails. Returns whether all succeeded. */
async function applyToStore(store: DataStore, profileId: string, plan: RecordPlan): Promise<boolean> {
  let ok = true;
  for (const ref of plan.removes) {
    if (ref.part !== undefined) continue;
    try {
      await store.remove(profileId, ref.collection, ref.id);
    } catch {
      ok = false;
    }
  }
  for (const { collection, record } of plan.puts) {
    try {
      await store.put(profileId, collection, record);
    } catch {
      ok = false;
    }
  }
  return ok;
}

export interface MemoryActions {
  deleteFact(factId: string): Promise<MemoryActionResult>;
  editFact(factId: string, edit: FactEdit): Promise<MemoryActionResult>;
}

/**
 * Deleting and editing learned facts. Each action waits for the three write queues, reads the
 * Memory_Collections, plans, writes, and reloads the hosts from the store. No model call and
 * no network request (Requirement 11.2).
 */
export function createMemoryActions(deps: MemoryActionsDeps): MemoryActions {
  const { store, profileId, t } = deps;

  const failed = (): MemoryActionResult => {
    deps.notify({
      id: `memory-delete-failed-${Date.now()}`,
      title: t("memory.delete-failed.title"),
      reason: t("memory.delete-failed.reason"),
    });
    return { kind: "failed" };
  };

  async function reloadHosts(): Promise<void> {
    const [records, studyBlocks] = await Promise.all([
      readProfileRecords(store, profileId),
      store.read(profileId, STUDY_BLOCKS),
    ]);
    deps.recorder.reload({
      state: fromRecords({
        specimens: records.specimens,
        tasks: records.tasks,
        selections: records.selections,
      }),
      uses: loadUses(records["environment-use"]),
    });
    const signals: LookSignal[] = [];
    for (const raw of records["look-signals"]) {
      const parsed = LookSignalSchema.safeParse(raw);
      if (parsed.success) signals.push(parsed.data);
    }
    const look = deps.lookHost.reload(records.visuals, signals);
    deps.envHost.reload({ environment: records.environment, studyBlocks });
    if (look.currentRemoved) {
      const state = deps.lookHost.getState();
      const back = state.generations.find((g) => g.genome.id === state.currentId)?.genome;
      deps.notify({
        id: `memory-look-removed-${state.currentId}`,
        title: t("memory.look-removed.title", { name: look.removedName ?? "" }),
        reason: t("memory.look-removed.reason", { back: back?.name ?? back?.id ?? state.currentId }),
      });
    }
  }

  async function run(plan: (records: ProfileRecords) => RecordPlan): Promise<MemoryActionResult> {
    try {
      await deps.recorder.settled();
      await deps.lookHost.settled();
      await deps.envHost.settled();
      const records = await readProfileRecords(store, profileId);
      const wrote = await applyToStore(store, profileId, plan(records));
      let reloaded = true;
      try {
        await reloadHosts();
      } catch {
        reloaded = false;
      }
      return wrote && reloaded ? { kind: "done" } : failed();
    } catch {
      return failed();
    }
  }

  return {
    deleteFact: (factId) => run((records) => planDeletion(records, factId, deps.options())),
    editFact: (factId, edit) => run((records) => planEdit(records, factId, edit, deps.options())),
  };
}
