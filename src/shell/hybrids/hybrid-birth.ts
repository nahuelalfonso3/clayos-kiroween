import type { HybridProposal } from "../../core/evolution/crossover";
import { latinName } from "../../core/evolution/latin-name";
import type { EvolutionInput } from "../../core/evolution/types";
import type { DataStore, RecordId, StoreRecord } from "../../core/store";
import type { Clock } from "../../core/time/clock";
import type { Translator } from "../../i18n/translate";
import { APPS_COLLECTION, type InstalledBirth } from "../birth/birth-handler";
import type { ShellNotification } from "../notifications/notifications";

export const HYBRIDS_COLLECTION = "hybrids";

export interface HybridBirthDeps {
  store: DataStore;
  profileId: string;
  clock: Clock;
  /** The Spec 4 loop input. */
  evolve: (input: EvolutionInput) => void;
  addApp: (app: InstalledBirth) => void;
  removeApp: (id: string) => void;
  openWindow: (id: string) => void;
  closeWindow: (id: string) => void;
  notify: (n: ShellNotification) => void;
  t: Translator;
  /**
   * How many Specimens (any status) the species has now. The Undo is withdrawn once it
   * is above 1. Omitted: the Undo stays available.
   */
  specimenCount?: (species: string) => number;
}

export interface HybridHandle {
  /** A DataStore view for the Hybrid's GenomeRenderer that logs every first write per record. */
  store: DataStore;
  /** True while the Hybrid is its species' only Specimen and has not been undone. */
  canUndo(): boolean;
  undo(): Promise<void>;
}

/** The species of a genome id `<species>-v<n>`. */
function speciesOfId(id: string): string {
  return id.replace(/-v\d+$/, "");
}

/** Wraps a store so the earlier value (or absence) of each (collection, id) is kept before its first write. */
function loggingStore(
  inner: DataStore,
  profileId: string,
): { store: DataStore; log: Map<string, { collection: string; id: RecordId; before: StoreRecord | null }> } {
  const log = new Map<string, { collection: string; id: RecordId; before: StoreRecord | null }>();
  const remember = async (collection: string, id: RecordId): Promise<void> => {
    const key = JSON.stringify([collection, id]);
    if (log.has(key)) return;
    const records = await inner.read(profileId, collection);
    const found = records.find((r) => r.id === id);
    log.set(key, { collection, id, before: found ? structuredClone(found) : null });
  };
  const store: DataStore = {
    listCollections: (p) => inner.listCollections(p),
    defineCollection: (p, s) => inner.defineCollection(p, s),
    read: (p, c) => inner.read(p, c),
    subscribe: (p, c, l) => inner.subscribe(p, c, l),
    async put(p, collection, record) {
      if (p === profileId) await remember(collection, record.id);
      await inner.put(p, collection, record);
    },
    async remove(p, collection, id) {
      if (p === profileId) await remember(collection, id);
      await inner.remove(p, collection, id);
    },
  };
  return { store, log };
}

export async function bornHybrid(proposal: HybridProposal, deps: HybridBirthDeps): Promise<HybridHandle> {
  const { hybrid } = proposal;
  const { profileId, t } = deps;
  const { store, log } = loggingStore(deps.store, profileId);
  const title = t(proposal.title.key, proposal.title.values);
  const reason = t(proposal.reason.key, { ...proposal.reason.values });
  const bornAt = deps.clock.now();
  let undone = false;

  const restore = async (): Promise<void> => {
    for (const { collection, id, before } of [...log.values()].reverse()) {
      try {
        if (before) await deps.store.put(profileId, collection, before);
        else await deps.store.remove(profileId, collection, id);
      } catch {
        // Keep restoring the rest.
      }
    }
  };

  const handle: HybridHandle = {
    store,
    canUndo: () => !undone && (deps.specimenCount?.(hybrid.species) ?? 1) <= 1,
    async undo() {
      if (!handle.canUndo()) return;
      undone = true;
      deps.evolve({ kind: "removeNewborn", genomeId: hybrid.id });
      deps.closeWindow(hybrid.id);
      deps.removeApp(hybrid.id);
      await store.remove(profileId, APPS_COLLECTION, hybrid.id).catch(() => {});
      await store.remove(profileId, HYBRIDS_COLLECTION, hybrid.species).catch(() => {});
      await restore();
    },
  };

  const rawTypes = (from: "a" | "b"): string[] => {
    const types: string[] = [];
    hybrid.blocks.forEach((block, i) => {
      if (proposal.origins[i] === from && !types.includes(block.type)) types.push(block.type);
    });
    return types;
  };
  const record: StoreRecord = {
    id: hybrid.species,
    genomeId: hybrid.id,
    parents: [...hybrid.parents],
    parentSpecies: hybrid.parents.map(speciesOfId),
    titleValues: { ...proposal.title.values },
    reasonValues: {
      a: proposal.reason.values.a,
      b: proposal.reason.values.b,
      aTypes: rawTypes("a"),
      bTypes: rawTypes("b"),
    },
    cut: { ...proposal.cut },
    bornAt: bornAt.toISOString(),
  };

  try {
    await store.put(profileId, APPS_COLLECTION, hybrid as unknown as StoreRecord);
    await store.put(profileId, HYBRIDS_COLLECTION, record);
  } catch {
    await restore();
    undone = true;
    deps.notify({ id: `hybrid-${hybrid.id}-failed`, title, reason: t("hybrid.born.failed") });
    return handle;
  }

  deps.evolve({ kind: "addNewborn", genome: hybrid, nickname: latinName(hybrid.species, 1), at: bornAt });
  deps.addApp({
    id: hybrid.id,
    species: hybrid.species,
    gen: hybrid.gen,
    born: new Date(hybrid.born),
    genome: hybrid,
  });
  deps.openWindow(hybrid.id);
  deps.notify({
    id: `hybrid-${hybrid.id}`,
    title: t("hybrid.born.title"),
    reason,
    undo: () => void handle.undo(),
  });
  return handle;
}
