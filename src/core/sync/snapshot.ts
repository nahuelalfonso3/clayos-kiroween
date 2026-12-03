import { z } from "zod";
import {
  CollectionSchemaSchema,
  StoreRecordSchema,
  isOwnProfileId,
  type CollectionSchema,
  type StoreRecord,
} from "../store";

/**
 * The plaintext the devices encrypt: the paired Profile's records with their last
 * change instants and tombstones (Requirements 14.4, 16.1). Pure: no DOM, no clock.
 */

/** One local change, kept by the journaled store. */
export interface JournalEntry {
  collection: string;
  recordId: string;
  changedAt: string;
  deleted: boolean;
}

export const SyncSnapshotSchema = z.strictObject({
  format: z.literal(1),
  profileId: z.string().refine(isOwnProfileId),
  collections: z.array(CollectionSchemaSchema),
  entries: z.array(
    z.strictObject({
      collection: z.string(),
      id: z.string(),
      changedAt: z.iso.datetime(),
      /** `null` is a tombstone. */
      record: StoreRecordSchema.nullable(),
    }),
  ),
});

export type SyncSnapshot = z.infer<typeof SyncSnapshotSchema>;
type SnapshotEntry = SyncSnapshot["entries"][number];

export type MergeChange = {
  collection: string;
  id: string;
  op: "put" | "delete";
  record?: StoreRecord;
  changedAt: string;
};

/** Collections that never leave the device. */
export const SYNC_EXCLUDED: readonly string[] = ["sync-journal", "demo-week"];

const EPOCH = "1970-01-01T00:00:00.000Z";

function instant(iso: string): number {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function keyOf(collection: string, id: string): string {
  return JSON.stringify([collection, id]);
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortEntries(entries: SnapshotEntry[]): SnapshotEntry[] {
  return entries.sort((a, b) => compareText(a.collection, b.collection) || compareText(a.id, b.id));
}

export function buildSnapshot(args: {
  profileId: string;
  collections: readonly CollectionSchema[];
  records: ReadonlyMap<string, readonly StoreRecord[]>;
  journal: readonly JournalEntry[];
}): SyncSnapshot {
  const collections = args.collections
    .filter((c) => !c.systemSource && !SYNC_EXCLUDED.includes(c.name))
    .map((c) => ({ name: c.name, fields: [...c.fields], systemSource: c.systemSource }))
    .sort((a, b) => compareText(a.name, b.name));
  const included = new Set(collections.map((c) => c.name));

  // Latest journal entry per (collection, id).
  const latest = new Map<string, JournalEntry>();
  for (const j of args.journal) {
    if (!included.has(j.collection)) continue;
    const k = keyOf(j.collection, j.recordId);
    const prev = latest.get(k);
    if (!prev || instant(j.changedAt) >= instant(prev.changedAt)) latest.set(k, j);
  }

  const entries: SnapshotEntry[] = [];
  const live = new Set<string>();
  for (const c of collections) {
    for (const record of args.records.get(c.name) ?? []) {
      const k = keyOf(c.name, record.id);
      live.add(k);
      const j = latest.get(k);
      entries.push({
        collection: c.name,
        id: record.id,
        changedAt: j && !j.deleted ? j.changedAt : EPOCH,
        record: record as SnapshotEntry["record"],
      });
    }
  }
  for (const [k, j] of latest) {
    if (!j.deleted || live.has(k)) continue;
    entries.push({ collection: j.collection, id: j.recordId, changedAt: j.changedAt, record: null });
  }

  return { format: 1, profileId: args.profileId, collections, entries: sortEntries(entries) };
}

/** True when `a` should replace `b` for the same (collection, id). */
function beats(a: SnapshotEntry, b: SnapshotEntry): boolean {
  const ta = instant(a.changedAt);
  const tb = instant(b.changedAt);
  if (ta !== tb) return ta > tb;
  if ((a.record === null) !== (b.record === null)) return a.record === null;
  if (a.record === null || b.record === null) return false;
  return canonical(a.record) > canonical(b.record);
}

function sameEntry(a: SnapshotEntry, b: SnapshotEntry): boolean {
  return instant(a.changedAt) === instant(b.changedAt) && canonical(a.record) === canonical(b.record);
}

export function mergeSnapshot(
  local: SyncSnapshot,
  remote: SyncSnapshot,
): { merged: SyncSnapshot; changes: MergeChange[]; rejected: string[] } {
  const rejected: string[] = [];

  // Collections: union by name; a differing schema is a conflict and local's is kept.
  const schemas = new Map<string, CollectionSchema>();
  for (const c of local.collections) schemas.set(c.name, c);
  const conflicts = new Set<string>();
  for (const c of remote.collections) {
    const mine = schemas.get(c.name);
    if (!mine) schemas.set(c.name, c);
    else if (canonical(mine) !== canonical(c)) conflicts.add(c.name);
  }
  for (const name of [...conflicts].sort()) rejected.push(`collection:${name}`);

  const valid = (e: SnapshotEntry): boolean => {
    const schema = schemas.get(e.collection);
    if (!schema) return false;
    if (e.record === null) return true;
    if (!StoreRecordSchema.safeParse(e.record).success) return false;
    if (e.record.id !== e.id) return false;
    return Object.keys(e.record).every((k) => k === "id" || schema.fields.includes(k));
  };

  const merged = new Map<string, SnapshotEntry>();
  const localByKey = new Map<string, SnapshotEntry>();
  for (const e of local.entries) {
    const k = keyOf(e.collection, e.id);
    if (!valid(e)) {
      rejected.push(`record:${e.collection}/${e.id}`);
      continue;
    }
    localByKey.set(k, e);
    const prev = merged.get(k);
    if (!prev || beats(e, prev)) merged.set(k, e);
  }

  const changes: MergeChange[] = [];
  const remoteSeen = new Set<string>();
  for (const e of remote.entries) {
    if (conflicts.has(e.collection)) continue;
    const k = keyOf(e.collection, e.id);
    if (!valid(e)) {
      if (!remoteSeen.has(k)) rejected.push(`record:${e.collection}/${e.id}`);
      remoteSeen.add(k);
      continue;
    }
    remoteSeen.add(k);
    const prev = merged.get(k);
    if (!prev || beats(e, prev)) merged.set(k, e);
  }

  for (const [k, e] of merged) {
    const mine = localByKey.get(k);
    if (mine && sameEntry(mine, e)) continue;
    if (e.record === null) {
      if (mine && mine.record !== null) {
        changes.push({ collection: e.collection, id: e.id, op: "delete", changedAt: e.changedAt });
      }
    } else {
      changes.push({ collection: e.collection, id: e.id, op: "put", record: e.record, changedAt: e.changedAt });
    }
  }
  changes.sort((a, b) => compareText(a.collection, b.collection) || compareText(a.id, b.id));

  return {
    merged: {
      format: 1,
      profileId: local.profileId,
      collections: [...schemas.values()].sort((a, b) => compareText(a.name, b.name)),
      entries: sortEntries([...merged.values()]),
    },
    changes,
    rejected,
  };
}
