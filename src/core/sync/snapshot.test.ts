import { describe, expect, it } from "vitest";
import type { CollectionSchema, StoreRecord } from "../store";
import {
  SYNC_EXCLUDED,
  SyncSnapshotSchema,
  buildSnapshot,
  mergeSnapshot,
  type JournalEntry,
  type SyncSnapshot,
} from "./snapshot";

const PROFILE = "own-0123456789abcdef";
const EPOCH = "1970-01-01T00:00:00.000Z";
const T1 = "2026-11-24T09:00:00.000Z";
const T2 = "2026-11-24T10:00:00.000Z";
const T3 = "2026-11-24T11:00:00.000Z";

const notes: CollectionSchema = { name: "notes", fields: ["text"], systemSource: false };

type Entry = SyncSnapshot["entries"][number];
const put = (id: string, text: string, changedAt: string): Entry => ({
  collection: "notes",
  id,
  changedAt,
  record: { id, text },
});
const tomb = (id: string, changedAt: string): Entry => ({ collection: "notes", id, changedAt, record: null });
const snap = (entries: Entry[], collections: CollectionSchema[] = [notes]): SyncSnapshot => ({
  format: 1,
  profileId: PROFILE,
  collections,
  entries,
});

const entryOf = (s: SyncSnapshot, id: string) => s.entries.find((e) => e.id === id);

describe("buildSnapshot", () => {
  const names = [
    "apps",
    "unborn",
    "pieces",
    "specimens",
    "hybrids",
    "notes",
    "desktop-icons",
    "sync-journal",
    "demo-week",
    "news",
  ];
  const collections: CollectionSchema[] = names.map((name) => ({
    name,
    fields: ["v"],
    systemSource: name === "news",
  }));
  const records = new Map<string, StoreRecord[]>(names.map((name) => [name, [{ id: `${name}-1`, v: 1 }]]));

  it("excludes sync-journal, demo-week and system sources, and includes the app and evolution records", () => {
    const s = buildSnapshot({ profileId: PROFILE, collections, records, journal: [] });
    const included = s.collections.map((c) => c.name);
    expect(SYNC_EXCLUDED).toEqual(["sync-journal", "demo-week"]);
    expect(included).not.toContain("sync-journal");
    expect(included).not.toContain("demo-week");
    expect(included).not.toContain("news");
    for (const name of ["apps", "unborn", "pieces", "specimens", "hybrids", "notes", "desktop-icons"]) {
      expect(included).toContain(name);
      expect(s.entries.some((e) => e.collection === name)).toBe(true);
    }
    expect(s.entries.some((e) => ["sync-journal", "demo-week", "news"].includes(e.collection))).toBe(false);
    expect(SyncSnapshotSchema.safeParse(s).success).toBe(true);
  });

  it("takes changedAt from the journal or the epoch, and turns deletions into tombstones", () => {
    const journal: JournalEntry[] = [
      { collection: "notes", recordId: "a", changedAt: T1, deleted: false },
      { collection: "notes", recordId: "a", changedAt: T2, deleted: false },
      { collection: "notes", recordId: "gone", changedAt: T3, deleted: true },
    ];
    const s = buildSnapshot({
      profileId: PROFILE,
      collections: [notes],
      records: new Map([["notes", [{ id: "a", text: "x" }, { id: "b", text: "y" }]]]),
      journal,
    });
    expect(entryOf(s, "a")?.changedAt).toBe(T2);
    expect(entryOf(s, "b")?.changedAt).toBe(EPOCH);
    expect(entryOf(s, "gone")).toMatchObject({ changedAt: T3, record: null });
  });
});

describe("mergeSnapshot", () => {
  it("lets the later change win, in both directions", () => {
    const older = snap([put("a", "old", T1)]);
    const newer = snap([put("a", "new", T2)]);
    const r1 = mergeSnapshot(older, newer);
    expect(entryOf(r1.merged, "a")?.record).toEqual({ id: "a", text: "new" });
    expect(r1.changes).toEqual([
      { collection: "notes", id: "a", op: "put", record: { id: "a", text: "new" }, changedAt: T2 },
    ]);
    const r2 = mergeSnapshot(newer, older);
    expect(entryOf(r2.merged, "a")?.record).toEqual({ id: "a", text: "new" });
    expect(r2.changes).toEqual([]);
  });

  it("lets a later tombstone delete, and a later put resurrect", () => {
    const r = mergeSnapshot(snap([put("a", "x", T1)]), snap([tomb("a", T2)]));
    expect(entryOf(r.merged, "a")?.record).toBeNull();
    expect(r.changes).toEqual([{ collection: "notes", id: "a", op: "delete", changedAt: T2 }]);
    const back = mergeSnapshot(snap([tomb("a", T1)]), snap([put("a", "x", T2)]));
    expect(entryOf(back.merged, "a")?.record).toEqual({ id: "a", text: "x" });
  });

  it("lets a tombstone win a tie", () => {
    const a = snap([put("a", "x", T1)]);
    const b = snap([tomb("a", T1)]);
    expect(entryOf(mergeSnapshot(a, b).merged, "a")?.record).toBeNull();
    expect(entryOf(mergeSnapshot(b, a).merged, "a")?.record).toBeNull();
  });

  it("breaks an equal-instant tie between records by the larger canonical JSON", () => {
    const a = snap([put("a", "alpha", T1)]);
    const b = snap([put("a", "beta", T1)]);
    expect(entryOf(mergeSnapshot(a, b).merged, "a")?.record).toEqual({ id: "a", text: "beta" });
    expect(entryOf(mergeSnapshot(b, a).merged, "a")?.record).toEqual({ id: "a", text: "beta" });
  });

  const A = snap([put("a", "a1", T1), put("b", "b1", T2), tomb("c", T1)]);
  const B = snap([put("a", "a2", T2), tomb("b", T2), put("c", "c2", T1), put("d", "d1", T1)]);
  const C = snap([tomb("a", T3), put("b", "b3", T1), put("e", "e1", T2)]);
  const merge = (x: SyncSnapshot, y: SyncSnapshot) => mergeSnapshot(x, y).merged;

  it("is commutative on a fixed example", () => {
    expect(merge(A, B)).toEqual(merge(B, A));
    expect(merge(A, C)).toEqual(merge(C, A));
  });

  it("is associative on a fixed example", () => {
    expect(merge(merge(A, B), C)).toEqual(merge(A, merge(B, C)));
  });

  it("is idempotent on a fixed example and reports no change", () => {
    const m = merge(A, B);
    expect(merge(m, m)).toEqual(m);
    expect(merge(m, B)).toEqual(m);
    expect(mergeSnapshot(m, m).changes).toEqual([]);
    expect(mergeSnapshot(m, A).changes).toEqual([]);
  });

  it("puts a schema conflict in rejected and keeps the local schema and records", () => {
    const remote = snap([put("a", "remote", T3)], [{ name: "notes", fields: ["text", "extra"], systemSource: false }]);
    const r = mergeSnapshot(snap([put("a", "local", T1)]), remote);
    expect(r.rejected).toContain("collection:notes");
    expect(r.merged.collections).toEqual([notes]);
    expect(entryOf(r.merged, "a")?.record).toEqual({ id: "a", text: "local" });
    expect(r.changes).toEqual([]);
  });

  it("puts invalid records in rejected and never merges them", () => {
    const remote = snap([
      { collection: "notes", id: "bad", changedAt: T2, record: { id: "bad", text: "x", sneaky: 1 } },
      { collection: "notes", id: "mismatch", changedAt: T2, record: { id: "other", text: "x" } },
      { collection: "ghost", id: "g", changedAt: T2, record: { id: "g" } },
      put("ok", "fine", T2),
    ]);
    const r = mergeSnapshot(snap([]), remote);
    expect(r.rejected).toEqual(
      expect.arrayContaining(["record:notes/bad", "record:notes/mismatch", "record:ghost/g"]),
    );
    expect(r.rejected).not.toContain("record:notes/ok");
    expect(r.merged.entries.map((e) => e.id)).toEqual(["ok"]);
    expect(r.changes.map((c) => c.id)).toEqual(["ok"]);
  });
});
