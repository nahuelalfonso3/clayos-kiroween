import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import type { PullResult, PushResult, SyncTransport } from "../../ai/sync-client";
import { DEMO_PROFILE_ID } from "../../core/store";
import { InMemoryStore } from "../../core/store/memory-store";
import type { SyncEnvelope } from "../../core/sync";
import type { Clock } from "../../core/time/clock";
import { createDeviceRecordStore, type DeviceRecordStore } from "../profile/device-record";
import { defineShellCollections } from "../profile/shell-collections";
import { createJournaledStore } from "./journaled-store";
import { createPairingHost, type PairingHost } from "./pairing-host";
import type { SyncScheduler, VisibilitySource } from "./sync-engine";

/**
 * Pairing, joining and unpairing over the Device_Record (Requirements 13.1 to 13.6, 14.6,
 * 16.1 to 16.3). Fakes only: fake-indexeddb, an in-memory room and timers that never fire.
 */

const OWN_A = "own-0123456789abcdef";
const OWN_B = "own-fedcba9876543210";
const clock: Clock = { now: () => new Date("2026-11-30T09:00:00.000Z") };

const scheduler: SyncScheduler = { every: () => () => {}, after: () => () => {} };
const visibility: VisibilitySource = { visible: () => true, onChange: () => () => {}, onFocus: () => () => {} };
const configuredFetch = (async () =>
  new Response(JSON.stringify({ configured: true }), { status: 200 })) as unknown as typeof fetch;

function memoryRoom(): SyncTransport {
  let stored: SyncEnvelope | null = null;
  return {
    async get(): Promise<PullResult> {
      return stored ? { kind: "ok", envelope: stored } : { kind: "empty" };
    },
    async post(envelope): Promise<PushResult> {
      if (stored && envelope.version <= stored.version) return { kind: "conflict", storedVersion: stored.version };
      stored = envelope;
      return { kind: "ok", version: envelope.version };
    },
  };
}

async function until(check: () => Promise<boolean> | boolean): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("condition not reached");
}

/** A device with its own IndexedDB, store and Device_Record. */
async function makeDevice(profileId: string, transport: SyncTransport, opts: { fetchImpl?: typeof fetch } = {}) {
  globalThis.indexedDB = new IDBFactory();
  const device: DeviceRecordStore = createDeviceRecordStore();
  await device.read(); // opens (and memoizes) this device's database
  const raw = new InMemoryStore({ systemSources: [] });
  const isOwn = profileId !== DEMO_PROFILE_ID;
  if (isOwn) {
    defineShellCollections(raw, profileId);
    raw.defineCollection(profileId, { name: "notes", fields: ["text"], systemSource: false });
    await device.write({ format: 1, activeProfileId: profileId, ownProfileId: profileId });
  }
  const journaled = isOwn ? createJournaledStore(raw, clock, profileId) : null;
  const events = { adopted: [] as string[], unpaired: [] as Array<string | null> };
  const host: PairingHost = createPairingHost({
    device,
    store: raw,
    journaled,
    profileId,
    clock,
    transport,
    fetchImpl: opts.fetchImpl ?? configuredFetch,
    scheduler,
    visibility,
    origin: "https://clayos.test",
    onMerged: () => {},
    onAdopted: (id) => events.adopted.push(id),
    onUnpaired: (id) => events.unpaired.push(id),
  });
  return { device, raw, journaled, host, events };
}

describe("pairing host", () => {
  it("pair writes one Pairing for the active Profile and answers the QR text", async () => {
    const a = await makeDevice(OWN_A, memoryRoom());
    const result = await a.host.pair(OWN_A);
    expect("qrText" in result && result.qrText.startsWith("https://clayos.test/os#pair=")).toBe(true);
    const pairing = (await a.device.read())?.pairing;
    expect(pairing?.profileId).toBe(OWN_A);
    expect(a.host.getState().paired).toBe(true);
    a.host.stop();
  });

  it("pairing again asks first, then replaces the Pairing", async () => {
    const a = await makeDevice(OWN_A, memoryRoom());
    await a.host.pair(OWN_A);
    const first = (await a.device.read())?.pairing;
    expect(await a.host.pair(OWN_A)).toEqual({ error: "replace-needed" });
    expect((await a.device.read())?.pairing).toEqual(first);
    const again = await a.host.pair(OWN_A, { replace: true });
    expect("qrText" in again).toBe(true);
    const second = (await a.device.read())?.pairing;
    expect(second?.roomId).not.toBe(first?.roomId);
    expect(second?.key).not.toBe(first?.key);
    a.host.stop();
  });

  it("refuses the demo Profile and writes nothing", async () => {
    const demo = await makeDevice(DEMO_PROFILE_ID, memoryRoom());
    expect(await demo.host.pair(DEMO_PROFILE_ID)).toEqual({ error: "demo-profile" });
    expect((await demo.device.read())?.pairing).toBeUndefined();
  });

  it("refuses when the server is not configured", async () => {
    const notConfigured = (async () => new Response("{}", { status: 503 })) as unknown as typeof fetch;
    const a = await makeDevice(OWN_A, memoryRoom(), { fetchImpl: notConfigured });
    expect(await a.host.configured()).toBe(false);
    expect(await a.host.pair(OWN_A)).toEqual({ error: "not-configured" });
  });

  it("join adopts the snapshot's Profile id; unpair restores the replaced Profile and keeps the synced records", async () => {
    const room = memoryRoom();
    const a = await makeDevice(OWN_A, room);
    await a.journaled!.put(OWN_A, "notes", { id: "n1", text: "hello" });
    await a.host.pair(OWN_A);
    const pairing = (await a.device.read())!.pairing!;
    await until(async () => (await room.get(pairing.roomId)).kind === "ok");

    const b = await makeDevice(OWN_B, room);
    await b.host.join({ roomId: pairing.roomId, key: pairing.key });
    const joining = (await b.device.read())?.pairing;
    expect(joining?.profileId).toBeNull();
    expect(joining?.replacedOwnProfileId).toBe(OWN_B);

    await until(() => b.events.adopted.length === 1);
    expect(b.events.adopted).toEqual([OWN_A]);
    const joined = await b.device.read();
    expect(joined?.activeProfileId).toBe(OWN_A);
    expect(joined?.ownProfileId).toBe(OWN_A);
    expect(joined?.pairing?.profileId).toBe(OWN_A);
    expect(joined?.pairing?.replacedOwnProfileId).toBe(OWN_B);
    expect((await b.raw.read(OWN_A, "notes")).map((r) => r.id)).toEqual(["n1"]);

    await b.host.unpair();
    const after = await b.device.read();
    expect(after?.pairing).toBeUndefined();
    expect(after?.syncState).toBeUndefined();
    expect(after?.activeProfileId).toBe(OWN_B);
    expect(after?.ownProfileId).toBe(OWN_B);
    expect(b.events.unpaired).toEqual([OWN_B]);
    expect((await b.raw.read(OWN_A, "notes")).map((r) => r.id)).toEqual(["n1"]);
    a.host.stop();
  });
});
