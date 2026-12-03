import type { SyncTransport } from "../../ai/sync-client";
import { SYNC_CT_MAX_BYTES } from "../../core/sync/envelope";
import { buildSnapshot, mergeSnapshot, type MergeChange, type SyncSnapshot } from "../../core/sync/snapshot";
import type { Clock } from "../../core/time/clock";
import type { Pairing, SyncState } from "../profile/device-record";
import type { JournaledStore } from "./journaled-store";
import { openEnvelope, sealSnapshot } from "./sync-crypto";

/**
 * The Live_Phone sync engine (Requirements 14.1 to 14.6, 16.4): a trailing push,
 * pulls on start, on visible, on focus and every 30 s while visible, merge, and
 * typed failure statuses that never touch local data. Time, visibility and the
 * network are injected.
 */

export type SyncFailure = "offline" | "decrypt" | "too-large" | "rejected-records" | "server" | "rate-limited";

export type SyncStatus =
  | { kind: "not-set-up" }
  | { kind: "not-paired" }
  | { kind: "syncing" }
  | { kind: "synced"; at: Date }
  | { kind: "failing"; reason: SyncFailure };

/** Timers the engine needs: a repeating one and a one-shot one. Both return a canceller. */
export interface SyncScheduler {
  every(fn: () => void, ms: number): () => void;
  after(fn: () => void, ms: number): () => void;
}

/** Page visibility and window focus, as events. */
export interface VisibilitySource {
  visible(): boolean;
  onChange(fn: (visible: boolean) => void): () => void;
  onFocus(fn: () => void): () => void;
}

/** Where `knownVersion` and `lastSyncedAt` are kept (the Device_Record's `syncState`). */
export interface SyncStateStore {
  read(): Promise<SyncState | null>;
  write(state: SyncState): Promise<void>;
}

export interface SyncEngineDeps {
  store: JournaledStore;
  pairing: Pairing;
  state: SyncStateStore;
  transport: SyncTransport;
  clock: Clock;
  scheduler: SyncScheduler;
  visibility: VisibilitySource;
  onStatus: (s: SyncStatus) => void;
  onMerged: (changes: readonly MergeChange[]) => void;
}

export const SYNC_PUSH_DELAY_MS = 5_000;
export const SYNC_PULL_INTERVAL_MS = 30_000;
export const SYNC_MAX_CONFLICT_ROUNDS = 3;
const AES_GCM_TAG_BYTES = 16;

type Step = { ok: true; needsPush: boolean } | { ok: false };

function entryKey(e: SyncSnapshot["entries"][number]): string {
  return JSON.stringify([e.collection, e.id]);
}

function entryValue(e: SyncSnapshot["entries"][number]): string {
  return JSON.stringify([Date.parse(e.changedAt), e.record === null ? null : sortKeys(e.record)]);
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(obj).sort().map((k) => [k, sortKeys(obj[k])]));
  }
  return value;
}

/** True when `merged` holds an entry that `remote` lacks or holds differently. */
function localHoldsMore(merged: SyncSnapshot, remote: SyncSnapshot): boolean {
  const theirs = new Map(remote.entries.map((e) => [entryKey(e), entryValue(e)]));
  if (merged.entries.some((e) => theirs.get(entryKey(e)) !== entryValue(e))) return true;
  const theirCollections = new Set(remote.collections.map((c) => c.name));
  return merged.collections.some((c) => !theirCollections.has(c.name));
}

export function createSyncEngine(deps: SyncEngineDeps): { start(): void; stop(): void; localChanged(): void } {
  const { store, pairing, state, transport, clock, scheduler, visibility } = deps;

  let running = false;
  let known = 0;
  let loaded = false;
  let pushPending = false;
  let rejected = false;
  let inFlight: Promise<void> | null = null;
  let queued: { push: boolean } | null = null;
  let cancelPush: (() => void) | null = null;
  let cancelInterval: (() => void) | null = null;
  const cleanups: Array<() => void> = [];

  const emit = (s: SyncStatus) => {
    if (running) deps.onStatus(s);
  };
  const fail = (reason: SyncFailure): { ok: false } => {
    emit({ kind: "failing", reason });
    return { ok: false };
  };

  async function load(): Promise<void> {
    if (loaded) return;
    const saved = await state.read();
    known = saved?.knownVersion ?? 0;
    loaded = true;
  }

  async function saveState(syncedAt: boolean): Promise<void> {
    const previous = await state.read();
    await state.write({
      knownVersion: known,
      lastSyncedAt: syncedAt ? clock.now().toISOString() : (previous?.lastSyncedAt ?? null),
    });
  }

  async function localSnapshot(profileId: string): Promise<SyncSnapshot> {
    const collections = store.listCollections(profileId);
    const records = new Map<string, Awaited<ReturnType<typeof store.read>>>();
    for (const c of collections) records.set(c.name, await store.read(profileId, c.name));
    return buildSnapshot({ profileId, collections, records, journal: await store.journal() });
  }

  /** Reads the room; merges and applies a newer remote copy. */
  async function pull(): Promise<Step> {
    const result = await transport.get(pairing.roomId);
    if (result.kind === "failed") return fail(result.reason);
    if (result.kind === "empty") return { ok: true, needsPush: true };
    const { envelope } = result;
    if (envelope.version <= known) return { ok: true, needsPush: false };

    const opened = await openEnvelope(envelope, pairing);
    if (!opened.ok) return fail("decrypt");
    const remote = opened.snapshot;
    const profileId = pairing.profileId ?? remote.profileId;
    const local = await localSnapshot(profileId);
    const { merged, changes, rejected: skipped } = mergeSnapshot(local, remote);
    rejected = skipped.length > 0;

    const defined = new Set(store.listCollections(profileId).map((c) => c.name));
    for (const c of merged.collections) {
      if (!defined.has(c.name)) store.defineCollection(profileId, c);
    }
    if (changes.length > 0) {
      await store.applyRemote(changes);
      deps.onMerged(changes);
    }
    known = Math.max(known, envelope.version);
    await saveState(false);
    return { ok: true, needsPush: localHoldsMore(merged, remote) };
  }

  /** Pushes the whole Profile as `known + 1`; on a conflict pulls, merges and retries. */
  async function push(): Promise<Step> {
    const profileId = pairing.profileId;
    if (!profileId) return { ok: true, needsPush: false };
    for (let round = 0; round <= SYNC_MAX_CONFLICT_ROUNDS; round++) {
      const snapshot = await localSnapshot(profileId);
      const plainBytes = new TextEncoder().encode(JSON.stringify(snapshot)).length;
      if (plainBytes + AES_GCM_TAG_BYTES > SYNC_CT_MAX_BYTES) return fail("too-large");
      const version = known + 1;
      const envelope = await sealSnapshot(snapshot, pairing, version);
      const result = await transport.post(envelope);
      if (result.kind === "failed") return fail(result.reason);
      if (result.kind === "ok") {
        known = version;
        pushPending = false;
        await saveState(true);
        return { ok: true, needsPush: false };
      }
      if (round === SYNC_MAX_CONFLICT_ROUNDS) break;
      // The stored copy is newer than `known`: pull and merge it (pull raises `known`
      // to its version), then push `storedVersion + 1`.
      const pulled = await pull();
      if (!pulled.ok) return pulled;
      known = Math.max(known, result.storedVersion);
    }
    return fail("server");
  }

  async function cycle(wantPush: boolean): Promise<void> {
    await load();
    emit({ kind: "syncing" });
    rejected = false;
    if (wantPush) pushPending = true;
    const pulled = await pull();
    if (!pulled.ok) return;
    if (pulled.needsPush) pushPending = true;
    if (pushPending) {
      const pushed = await push();
      if (!pushed.ok) return;
    } else {
      await saveState(true);
    }
    if (rejected) emit({ kind: "failing", reason: "rejected-records" });
    else emit({ kind: "synced", at: clock.now() });
  }

  function request(wantPush: boolean): void {
    if (!running) return;
    if (inFlight) {
      queued = { push: (queued?.push ?? false) || wantPush };
      return;
    }
    inFlight = cycle(wantPush)
      .catch(() => {
        fail("server");
      })
      .finally(() => {
        inFlight = null;
        const next = queued;
        queued = null;
        if (next) request(next.push);
      });
  }

  function startInterval(): void {
    if (cancelInterval) return;
    cancelInterval = scheduler.every(() => request(false), SYNC_PULL_INTERVAL_MS);
  }

  function stopInterval(): void {
    cancelInterval?.();
    cancelInterval = null;
  }

  function localChanged(): void {
    if (!running) return;
    pushPending = true;
    if (cancelPush) return;
    cancelPush = scheduler.after(() => {
      cancelPush = null;
      request(true);
    }, SYNC_PUSH_DELAY_MS);
  }

  return {
    start() {
      if (running) return;
      running = true;
      cleanups.push(store.onLocalChange(() => localChanged()));
      cleanups.push(
        visibility.onChange((visible) => {
          if (visible) {
            startInterval();
            request(false);
          } else {
            stopInterval();
          }
        }),
      );
      cleanups.push(visibility.onFocus(() => request(false)));
      if (visibility.visible()) startInterval();
      request(false);
    },
    stop() {
      if (!running) return;
      running = false;
      cancelPush?.();
      cancelPush = null;
      stopInterval();
      for (const c of cleanups.splice(0)) c();
      queued = null;
    },
    localChanged,
  };
}
