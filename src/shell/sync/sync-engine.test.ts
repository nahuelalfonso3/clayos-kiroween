import { describe, expect, it } from "vitest";
import type { PullResult, PushResult, SyncTransport } from "../../ai/sync-client";
import { InMemoryStore } from "../../core/store/memory-store";
import type { SyncEnvelope } from "../../core/sync";
import type { Clock } from "../../core/time/clock";
import type { SyncState } from "../profile/device-record";
import { createJournaledStore } from "./journaled-store";
import {
  createSyncEngine,
  type SyncScheduler,
  type SyncStateStore,
  type SyncStatus,
  type VisibilitySource,
} from "./sync-engine";
import { generatePairing } from "./sync-crypto";

const PROFILE = "own-0123456789abcdef";
const NOTES = { name: "notes", fields: ["text"], systemSource: false } as const;

function setup(clock: Clock) {
  const raw = new InMemoryStore({ systemSources: [] });
  raw.defineCollection(PROFILE, { name: "sync-journal", fields: ["collection", "recordId", "changedAt", "deleted"], systemSource: false });
  raw.defineCollection(PROFILE, { ...NOTES, fields: [...NOTES.fields] });
  return createJournaledStore(raw, clock, PROFILE);
}

function fakeRoom() {
  let stored: SyncEnvelope | null = null;
  const posts: SyncEnvelope[] = [];
  let fail: "offline" | "server" | "rate-limited" | null = null;
  let conflictOnce = false;
  const transport: SyncTransport = {
    async get(): Promise<PullResult> {
      if (fail) return { kind: "failed", reason: fail };
      return stored ? { kind: "ok", envelope: stored } : { kind: "empty" };
    },
    async post(envelope): Promise<PushResult> {
      if (fail) return { kind: "failed", reason: fail };
      if (conflictOnce && stored) {
        conflictOnce = false;
        return { kind: "conflict", storedVersion: stored.version };
      }
      if (stored && envelope.version <= stored.version) return { kind: "conflict", storedVersion: stored.version };
      stored = envelope;
      posts.push(envelope);
      return { kind: "ok", version: envelope.version };
    },
  };
  return {
    transport,
    posts,
    setFail: (f: typeof fail) => (fail = f),
    forceConflictOnce: () => (conflictOnce = true),
    get stored() {
      return stored;
    },
  };
}

function fakes() {
  const timers: Array<{ fn: () => void; ms: number; repeat: boolean; live: boolean }> = [];
  const scheduler: SyncScheduler = {
    every(fn, ms) {
      const t = { fn, ms, repeat: true, live: true };
      timers.push(t);
      return () => (t.live = false);
    },
    after(fn, ms) {
      const t = { fn, ms, repeat: false, live: true };
      timers.push(t);
      return () => (t.live = false);
    },
  };
  let visible = true;
  const changeL: Array<(v: boolean) => void> = [];
  const focusL: Array<() => void> = [];
  const visibility: VisibilitySource = {
    visible: () => visible,
    onChange: (fn) => (changeL.push(fn), () => undefined),
    onFocus: (fn) => (focusL.push(fn), () => undefined),
  };
  let saved: SyncState | null = null;
  const state: SyncStateStore = { read: async () => saved, write: async (s) => void (saved = s) };
  return {
    scheduler,
    visibility,
    state,
    timers,
    saved: () => saved,
    fire: (pred: (t: (typeof timers)[number]) => boolean) => timers.filter((t) => t.live && pred(t)).forEach((t) => t.fn()),
    setVisible: (v: boolean) => ((visible = v), changeL.forEach((f) => f(v))),
    focus: () => focusL.forEach((f) => f()),
  };
}

const tick = () => new Promise((r) => setTimeout(r, 20));

async function device(room: ReturnType<typeof fakeRoom>, pairing: Awaited<ReturnType<typeof generatePairing>>, at: string) {
  const clock: Clock = { now: () => new Date(at) };
  const store = setup(clock);
  const f = fakes();
  const statuses: SyncStatus[] = [];
  const merged: unknown[][] = [];
  const engine = createSyncEngine({
    store,
    pairing,
    state: f.state,
    transport: room.transport,
    clock,
    scheduler: f.scheduler,
    visibility: f.visibility,
    onStatus: (s) => statuses.push(s),
    onMerged: (c) => merged.push([...c]),
  });
  return { store, f, statuses, merged, engine };
}

describe("sync engine", () => {
  it("creates the room on start, then pushes a local change after the 5 s trailing timer", async () => {
    const room = fakeRoom();
    const pairing = await generatePairing(PROFILE, new Date());
    const a = await device(room, pairing, "2026-01-01T10:00:00.000Z");
    a.engine.start();
    await tick();
    expect(room.stored?.version).toBe(1);
    expect(a.statuses.at(-1)?.kind).toBe("synced");
    await a.store.put(PROFILE, "notes", { id: "n1", text: "hi" });
    expect(a.f.timers.some((t) => !t.repeat && t.ms === 5000 && t.live)).toBe(true);
    a.f.fire((t) => !t.repeat);
    await tick();
    expect(room.stored?.version).toBe(2);
    expect(a.f.saved()?.knownVersion).toBe(2);
  });

  it("pulls on focus and merges a remote change, calling applyRemote then onMerged", async () => {
    const room = fakeRoom();
    const pairing = await generatePairing(PROFILE, new Date());
    const a = await device(room, pairing, "2026-01-01T10:00:00.000Z");
    const b = await device(room, pairing, "2026-01-01T09:00:00.000Z");
    await a.store.put(PROFILE, "notes", { id: "n1", text: "from a" });
    a.engine.start();
    await tick();
    b.engine.start();
    await tick();
    expect(await b.store.read(PROFILE, "notes")).toEqual([{ id: "n1", text: "from a" }]);
    expect(b.merged.length).toBe(1);
    await a.store.put(PROFILE, "notes", { id: "n2", text: "later" });
    a.f.fire((t) => !t.repeat);
    await tick();
    b.f.focus();
    await tick();
    expect((await b.store.read(PROFILE, "notes")).map((r) => r.id).sort()).toEqual(["n1", "n2"]);
  });

  it("pulls every 30 s only while visible", async () => {
    const room = fakeRoom();
    const pairing = await generatePairing(PROFILE, new Date());
    const a = await device(room, pairing, "2026-01-01T10:00:00.000Z");
    a.engine.start();
    await tick();
    expect(a.f.timers.filter((t) => t.repeat && t.live && t.ms === 30_000).length).toBe(1);
    a.f.setVisible(false);
    expect(a.f.timers.filter((t) => t.repeat && t.live).length).toBe(0);
    a.f.setVisible(true);
    expect(a.f.timers.filter((t) => t.repeat && t.live).length).toBe(1);
  });

  it("retries a conflict by pulling, merging and pushing storedVersion + 1", async () => {
    const room = fakeRoom();
    const pairing = await generatePairing(PROFILE, new Date());
    const a = await device(room, pairing, "2026-01-01T10:00:00.000Z");
    const b = await device(room, pairing, "2026-01-01T11:00:00.000Z");
    a.engine.start();
    await tick();
    await b.store.put(PROFILE, "notes", { id: "nb", text: "b" });
    b.engine.start();
    await tick();
    expect(room.stored?.version).toBe(2);
    // a does not know about v2 yet; its push at v2 conflicts, then merges and lands on v3.
    await a.store.put(PROFILE, "notes", { id: "na", text: "a" });
    a.f.fire((t) => !t.repeat);
    await tick();
    expect(room.stored?.version).toBe(3);
    expect((await a.store.read(PROFILE, "notes")).map((r) => r.id).sort()).toEqual(["na", "nb"]);
  });

  it("keeps local data and the journal when offline, then recovers", async () => {
    const room = fakeRoom();
    const pairing = await generatePairing(PROFILE, new Date());
    const a = await device(room, pairing, "2026-01-01T10:00:00.000Z");
    room.setFail("offline");
    await a.store.put(PROFILE, "notes", { id: "n1", text: "x" });
    const journalBefore = await a.store.journal();
    a.engine.start();
    await tick();
    expect(a.statuses.at(-1)).toEqual({ kind: "failing", reason: "offline" });
    expect(await a.store.journal()).toEqual(journalBefore);
    expect(await a.store.read(PROFILE, "notes")).toHaveLength(1);
    room.setFail("rate-limited");
    a.f.fire((t) => t.repeat);
    await tick();
    expect(a.statuses.at(-1)).toEqual({ kind: "failing", reason: "rate-limited" });
    room.setFail(null);
    a.f.fire((t) => t.repeat);
    await tick();
    expect(a.statuses.at(-1)?.kind).toBe("synced");
    expect(room.stored?.version).toBe(1);
  });

  it("schedules one push for a burst of changes", async () => {
    const room = fakeRoom();
    const pairing = await generatePairing(PROFILE, new Date());
    const a = await device(room, pairing, "2026-01-01T10:00:00.000Z");
    a.engine.start();
    await tick();
    const before = room.posts.length;
    for (const id of ["a", "b", "c"]) await a.store.put(PROFILE, "notes", { id, text: id });
    expect(a.f.timers.filter((t) => !t.repeat && t.live)).toHaveLength(1);
    a.f.fire((t) => !t.repeat);
    await tick();
    expect(room.posts.length - before).toBe(1);
  });

  it("keeps local data and shows failing/decrypt when the remote cannot be opened", async () => {
    const room = fakeRoom();
    const pairing = await generatePairing(PROFILE, new Date());
    const other = await generatePairing(PROFILE, new Date());
    const a = await device(room, { ...pairing }, "2026-01-01T10:00:00.000Z");
    const b = await device(room, { ...other, roomId: pairing.roomId }, "2026-01-01T10:00:00.000Z");
    await b.store.put(PROFILE, "notes", { id: "nb", text: "b" });
    b.engine.start();
    await tick();
    await a.store.put(PROFILE, "notes", { id: "na", text: "a" });
    a.engine.start();
    await tick();
    expect(a.statuses.at(-1)).toEqual({ kind: "failing", reason: "decrypt" });
    expect(await a.store.read(PROFILE, "notes")).toEqual([{ id: "na", text: "a" }]);
  });

  it("pushes a change made while offline once back online", async () => {
    const room = fakeRoom();
    const pairing = await generatePairing(PROFILE, new Date());
    const a = await device(room, pairing, "2026-01-01T10:00:00.000Z");
    a.engine.start();
    await tick();
    room.setFail("offline");
    await a.store.put(PROFILE, "notes", { id: "n1", text: "x" });
    a.f.fire((t) => !t.repeat);
    await tick();
    expect(a.statuses.at(-1)).toEqual({ kind: "failing", reason: "offline" });
    expect(room.stored?.version).toBe(1);
    room.setFail(null);
    a.f.fire((t) => t.repeat);
    await tick();
    expect(room.stored?.version).toBe(2);
    expect(a.statuses.at(-1)?.kind).toBe("synced");
  });

  it("only ever hands envelopes to the transport", async () => {
    const room = fakeRoom();
    const pairing = await generatePairing(PROFILE, new Date());
    const a = await device(room, pairing, "2026-01-01T10:00:00.000Z");
    await a.store.put(PROFILE, "notes", { id: "n1", text: "SECRET-PLAINTEXT" });
    a.engine.start();
    await tick();
    expect(room.posts.length).toBeGreaterThan(0);
    for (const e of room.posts) {
      expect(Object.keys(e).sort()).toEqual(["alg", "ct", "iv", "room", "v", "version"]);
      expect(JSON.stringify(e)).not.toContain("SECRET-PLAINTEXT");
    }
  });

  it("does not send a snapshot above 512 KB", async () => {
    const room = fakeRoom();
    const pairing = await generatePairing(PROFILE, new Date());
    const a = await device(room, pairing, "2026-01-01T10:00:00.000Z");
    await a.store.put(PROFILE, "notes", { id: "big", text: "x".repeat(600_000) });
    a.engine.start();
    await tick();
    expect(a.statuses.at(-1)).toEqual({ kind: "failing", reason: "too-large" });
    expect(room.posts).toHaveLength(0);
  });
});
