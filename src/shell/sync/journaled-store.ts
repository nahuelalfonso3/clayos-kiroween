import type { DataStore, RecordId, StoreRecord } from "../../core/store";
import type { JournalEntry, MergeChange } from "../../core/sync/snapshot";
import type { Clock } from "../../core/time/clock";

/**
 * A DataStore wrapper that keeps a change journal for the paired Profile
 * (Requirements 14.4, 14.5, 16.4). Every local `put` and `remove` also writes
 * `sync-journal/<collection>/<id>` with the clock's instant, so the snapshot can
 * tell which side changed last. Writes to `sync-journal` itself are never journaled.
 */

export const SYNC_JOURNAL = "sync-journal";

export interface JournaledStore extends DataStore {
  /** Every journal entry of the paired Profile. */
  journal(): Promise<JournalEntry[]>;
  /**
   * Applies merged remote changes through the raw store and journals them with the
   * remote `changedAt`. Triggers no change callback, so a merge never causes a push.
   */
  applyRemote(changes: readonly MergeChange[]): Promise<void>;
  /** Registers a callback for local changes (not remote ones). Returns an unsubscribe. */
  onLocalChange(listener: (collection: string) => void): () => void;
}

function journalRecord(collection: string, id: string, changedAt: string, deleted: boolean): StoreRecord {
  return { id: `${collection}/${id}`, collection, recordId: id, changedAt, deleted };
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

export function createJournaledStore(store: DataStore, clock: Clock, profileId: string): JournaledStore {
  const listeners = new Set<(collection: string) => void>();

  const writeJournal = (collection: string, id: string, changedAt: string, deleted: boolean) =>
    store.put(profileId, SYNC_JOURNAL, journalRecord(collection, id, changedAt, deleted));

  const tracked = (profile: string, collection: string): boolean =>
    profile === profileId && collection !== SYNC_JOURNAL;

  const notify = (collection: string) => {
    for (const listener of [...listeners]) listener(collection);
  };

  return {
    listCollections: (profile) => store.listCollections(profile),
    defineCollection: (profile, schema) => store.defineCollection(profile, schema),
    read: (profile, collection) => store.read(profile, collection),
    subscribe: (profile, collection, listener) => store.subscribe(profile, collection, listener),

    async put(profile: string, collection: string, record: StoreRecord): Promise<void> {
      // Writing what is already stored changes nothing: no new instant, no push, no echo between devices.
      if (tracked(profile, collection)) {
        const existing = (await store.read(profile, collection)).find((r) => r.id === record.id);
        if (existing && canonical(existing) === canonical(record)) return;
      }
      await store.put(profile, collection, record);
      if (!tracked(profile, collection)) return;
      await writeJournal(collection, record.id, clock.now().toISOString(), false);
      notify(collection);
    },

    async remove(profile: string, collection: string, id: RecordId): Promise<void> {
      await store.remove(profile, collection, id);
      if (!tracked(profile, collection)) return;
      await writeJournal(collection, id, clock.now().toISOString(), true);
      notify(collection);
    },

    async journal(): Promise<JournalEntry[]> {
      const rows = await store.read(profileId, SYNC_JOURNAL);
      return rows.map((r) => ({
        collection: String(r.collection),
        recordId: String(r.recordId),
        changedAt: String(r.changedAt),
        deleted: r.deleted === true,
      }));
    },

    async applyRemote(changes: readonly MergeChange[]): Promise<void> {
      for (const change of changes) {
        if (change.collection === SYNC_JOURNAL) continue;
        if (change.op === "put") {
          if (!change.record) continue;
          await store.put(profileId, change.collection, change.record);
        } else {
          await store.remove(profileId, change.collection, change.id);
        }
        await writeJournal(change.collection, change.id, change.changedAt, change.op === "delete");
      }
    },

    onLocalChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
