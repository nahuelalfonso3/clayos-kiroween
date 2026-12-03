import { createSyncTransport, type SyncTransport } from "../../ai/sync-client";
import { DEMO_PROFILE_ID, isOwnProfileId } from "../../core/store";
import type { DataStore } from "../../core/store";
import { encodePairFragment } from "../../core/sync";
import type { MergeChange } from "../../core/sync/snapshot";
import type { Clock } from "../../core/time/clock";
import type { DeviceRecord, DeviceRecordStore, Pairing } from "../profile/device-record";
import { defineShellCollections } from "../profile/shell-collections";
import { createJournaledStore, type JournaledStore } from "./journaled-store";
import {
  createSyncEngine,
  type SyncScheduler,
  type SyncStateStore,
  type SyncStatus,
  type VisibilitySource,
} from "./sync-engine";
import { generatePairing } from "./sync-crypto";

/**
 * Pairing for the Live_Phone (Requirements 13.1 to 13.6, 14.6, 16.1 to 16.3): pair,
 * join and unpair over the Device_Record, and the one sync engine of this desktop.
 * The key lives only in the Device_Record and in the QR text; nothing here logs it.
 */

export type PairError = "demo-profile" | "not-configured" | "replace-needed";

export interface PairingViewState {
  /** True when the Device_Record holds a Pairing. */
  readonly paired: boolean;
  readonly status: SyncStatus;
}

export interface PairingHost {
  /** `GET /api/sync` answers `configured`; any other answer or a network failure is `false`. */
  configured(): Promise<boolean>;
  /**
   * Starts a Pairing for the active Own_Profile. With a Pairing already in place it answers
   * `replace-needed` until the caller passes `{ replace: true }` after asking the user.
   */
  pair(activeProfileId: string, opts?: { replace?: boolean }): Promise<{ qrText: string } | { error: PairError }>;
  /** After the user confirmed: stores the Pairing with no Profile and waits for the first snapshot. */
  join(fragment: { roomId: string; key: string }): Promise<void>;
  unpair(): Promise<void>;
  /** Starts the engine for a Pairing already on the device (boot and every remount). */
  resume(): Promise<void>;
  /** Stops the engine; the Pairing stays. */
  stop(): void;
  getState(): PairingViewState;
  subscribe(listener: () => void): () => void;
}

export interface PairingHostDeps {
  device: DeviceRecordStore;
  /** The raw Profile store, used to adopt a joined Profile. */
  store: DataStore;
  /** The active Own_Profile's journaled store; null in the demo Profile. */
  journaled: JournaledStore | null;
  /** The id of the Profile on screen. */
  profileId: string;
  clock: Clock;
  transport?: SyncTransport;
  fetchImpl?: typeof fetch;
  scheduler?: SyncScheduler;
  visibility?: VisibilitySource;
  origin?: string;
  onMerged: (changes: readonly MergeChange[]) => void;
  /** The first snapshot was applied: the Device_Record now names this Profile. */
  onAdopted: (profileId: string) => void;
  /** The Pairing was removed; `restoredProfileId` is the Own_Profile that comes back, if any. */
  onUnpaired: (restoredProfileId: string | null) => void;
}

export const browserScheduler: SyncScheduler = {
  every(fn, ms) {
    const handle = globalThis.setInterval(fn, ms);
    return () => globalThis.clearInterval(handle);
  },
  after(fn, ms) {
    const handle = globalThis.setTimeout(fn, ms);
    return () => globalThis.clearTimeout(handle);
  },
};

export const browserVisibility: VisibilitySource = {
  visible: () => typeof document === "undefined" || document.visibilityState !== "hidden",
  onChange(fn) {
    if (typeof document === "undefined") return () => {};
    const handler = (): void => fn(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", handler);
    return () => document.removeEventListener("visibilitychange", handler);
  },
  onFocus(fn) {
    if (typeof window === "undefined") return () => {};
    window.addEventListener("focus", fn);
    return () => window.removeEventListener("focus", fn);
  },
};

/**
 * A journaled store for a Profile the device does not know yet. It binds to the Profile
 * the first snapshot names (defining the shell Collections there) and tells the host.
 */
function createAdoptingStore(
  raw: DataStore,
  clock: Clock,
): JournaledStore & { boundTo(): string | null } {
  let inner: JournaledStore | null = null;
  let bound: string | null = null;
  const bind = (profileId: string): JournaledStore => {
    if (inner) return inner;
    defineShellCollections(raw, profileId);
    inner = createJournaledStore(raw, clock, profileId);
    bound = profileId;
    return inner;
  };
  return {
    boundTo: () => bound,
    listCollections: (profile) => bind(profile).listCollections(profile),
    defineCollection: (profile, schema) => bind(profile).defineCollection(profile, schema),
    read: (profile, collection) => bind(profile).read(profile, collection),
    subscribe: (profile, collection, listener) => bind(profile).subscribe(profile, collection, listener),
    put: (profile, collection, record) => bind(profile).put(profile, collection, record),
    remove: (profile, collection, id) => bind(profile).remove(profile, collection, id),
    journal: async () => (inner ? inner.journal() : []),
    applyRemote: async (changes) => {
      if (inner) await inner.applyRemote(changes);
    },
    onLocalChange: () => () => {},
  };
}

export function createPairingHost(deps: PairingHostDeps): PairingHost {
  const fetchForConfig = deps.fetchImpl ?? ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));
  const isConfigured = async (): Promise<boolean> => {
    try {
      const response = await fetchForConfig("/api/sync", { headers: { accept: "application/json" }, cache: "no-store" });
      if (response.status !== 200) return false;
      const body = (await response.json()) as { configured?: unknown } | null;
      return body?.configured === true;
    } catch {
      return false;
    }
  };
  const { device, clock } = deps;
  const origin = deps.origin ?? (typeof location === "undefined" ? "" : location.origin);
  const fetchImpl = deps.fetchImpl ?? ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));
  const transport = deps.transport ?? createSyncTransport(fetchImpl);
  const scheduler = deps.scheduler ?? browserScheduler;
  const visibility = deps.visibility ?? browserVisibility;

  let state: PairingViewState = { paired: false, status: { kind: "not-paired" } };
  const listeners = new Set<() => void>();
  let engine: ReturnType<typeof createSyncEngine> | null = null;

  const setState = (next: PairingViewState): void => {
    state = next;
    for (const l of [...listeners]) l();
  };

  /** Keeps `knownVersion` and `lastSyncedAt` in the Device_Record, only while this Pairing is current. */
  const stateStore = (roomId: string): SyncStateStore => ({
    async read() {
      const record = await device.read();
      return record?.pairing?.roomId === roomId ? (record.syncState ?? null) : null;
    },
    async write(syncState) {
      const record = await device.read();
      if (!record || record.pairing?.roomId !== roomId) return;
      await device.write({ ...record, syncState });
    },
  });

  const stopEngine = (): void => {
    engine?.stop();
    engine = null;
  };

  async function writeRecord(mutate: (record: DeviceRecord) => DeviceRecord): Promise<void> {
    const saved = await device.read();
    const base: DeviceRecord = saved ?? {
      format: 1,
      activeProfileId: deps.profileId,
      ownProfileId: isOwnProfileId(deps.profileId) ? deps.profileId : null,
    };
    await device.write(mutate(base));
  }

  function startPairedEngine(pairing: Pairing, journaled: JournaledStore): void {
    stopEngine();
    const next = createSyncEngine({
      store: journaled,
      pairing,
      state: stateStore(pairing.roomId),
      transport,
      clock,
      scheduler,
      visibility,
      onStatus: (status) => setState({ paired: true, status }),
      onMerged: deps.onMerged,
    });
    engine = next;
    setState({ paired: true, status: { kind: "syncing" } });
    next.start();
  }

  function startJoinEngine(pairing: Pairing): void {
    stopEngine();
    let adopting = false;
    const joinStore = createAdoptingStore(deps.store, clock);
    const next = createSyncEngine({
      store: joinStore,
      pairing,
      state: stateStore(pairing.roomId),
      transport,
      clock,
      scheduler,
      visibility,
      onStatus: (status) => {
        setState({ paired: true, status });
        const id = joinStore.boundTo();
        if (status.kind !== "synced" || id === null || adopting) return;
        adopting = true;
        void adopt(pairing, id);
      },
      onMerged: () => {},
    });
    engine = next;
    setState({ paired: true, status: { kind: "syncing" } });
    next.start();
  }

  /** The first snapshot is in: the Device_Record names the Profile and the desktop remounts. */
  async function adopt(pairing: Pairing, profileId: string): Promise<void> {
    stopEngine();
    await writeRecord((record) => {
      const replaced = pairing.replacedOwnProfileId ?? null;
      const joined: Pairing = {
        roomId: pairing.roomId,
        key: pairing.key,
        profileId,
        pairedAt: pairing.pairedAt,
        ...(replaced !== null && replaced !== profileId ? { replacedOwnProfileId: replaced } : {}),
      };
      return { ...record, activeProfileId: profileId, ownProfileId: profileId, pairing: joined };
    });
    deps.onAdopted(profileId);
  }

  return {
    configured: isConfigured,

    async pair(activeProfileId, opts) {
      if (activeProfileId === DEMO_PROFILE_ID || !isOwnProfileId(activeProfileId) || !deps.journaled) {
        return { error: "demo-profile" };
      }
      if (!(await isConfigured())) return { error: "not-configured" };
      const existing = (await device.read())?.pairing;
      if (existing && opts?.replace !== true) return { error: "replace-needed" };
      stopEngine();
      const pairing = await generatePairing(activeProfileId, clock.now());
      await writeRecord((record) => {
        const { syncState: _dropped, ...rest } = record;
        return { ...rest, pairing };
      });
      startPairedEngine(pairing, deps.journaled);
      return { qrText: `${origin}/os#${encodePairFragment(pairing.roomId, pairing.key)}` };
    },

    async join(fragment) {
      stopEngine();
      const record = await device.read();
      const own = record?.ownProfileId ?? null;
      const pairing: Pairing = {
        roomId: fragment.roomId,
        key: fragment.key,
        profileId: null,
        pairedAt: clock.now().toISOString(),
        replacedOwnProfileId: own !== null && isOwnProfileId(own) ? own : null,
      };
      await writeRecord((current) => {
        const { syncState: _dropped, ...rest } = current;
        return { ...rest, pairing };
      });
      startJoinEngine(pairing);
    },

    async unpair() {
      stopEngine();
      const record = await device.read();
      const replaced = record?.pairing?.replacedOwnProfileId ?? null;
      const restored = replaced !== null && isOwnProfileId(replaced) ? replaced : null;
      await writeRecord((current) => {
        const { pairing: _pairing, syncState: _syncState, ...rest } = current;
        return restored ? { ...rest, activeProfileId: restored, ownProfileId: restored } : rest;
      });
      setState({ paired: false, status: { kind: "not-paired" } });
      deps.onUnpaired(restored);
    },

    async resume() {
      const pairing = (await device.read())?.pairing;
      if (!pairing) {
        setState({ paired: false, status: { kind: "not-paired" } });
        return;
      }
      if (pairing.profileId === null) startJoinEngine(pairing);
      else if (deps.journaled && pairing.profileId === deps.profileId) startPairedEngine(pairing, deps.journaled);
      else setState({ paired: true, status: { kind: "not-paired" } });
    },

    stop: stopEngine,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
