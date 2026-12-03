import "fake-indexeddb/auto";

import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROFILE_ID } from "../../core/store";
import { createDeviceRecordStore, DeviceRecordSchema, resolveActiveProfile } from "./device-record";
import type { DeviceRecord } from "./device-record";

// Example tests for the Device_Record (Requirements 15.2, 15.3, 15.8).

const OWN_ID = "own-0123456789abcdef";

function record(activeProfileId: string, ownProfileId: string | null): DeviceRecord {
  return { format: 1, activeProfileId, ownProfileId };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("resolveActiveProfile", () => {
  it("gives the demo Profile when there is no record", () => {
    expect(resolveActiveProfile(null)).toBe(DEMO_PROFILE_ID);
  });

  it("gives the demo Profile for an id that only looks like an own id", () => {
    expect(resolveActiveProfile(record("own-xyz", "own-xyz"))).toBe(DEMO_PROFILE_ID);
  });

  it("gives the demo Profile for a valid demo id", () => {
    expect(resolveActiveProfile(record(DEMO_PROFILE_ID, null))).toBe(DEMO_PROFILE_ID);
  });

  it("gives the own id when it is a valid own id", () => {
    expect(resolveActiveProfile(record(OWN_ID, OWN_ID))).toBe(OWN_ID);
  });
});

describe("DeviceRecordSchema language (Requirement 6.2)", () => {
  it("still parses a record written before the language key existed", () => {
    const old = { format: 1, activeProfileId: DEMO_PROFILE_ID, ownProfileId: null };
    const parsed = DeviceRecordSchema.parse(old);
    expect(parsed).toEqual(old);
    expect("language" in parsed).toBe(false);
  });

  it("round-trips the language key and rejects an unknown language", () => {
    const withLang = { ...record(OWN_ID, OWN_ID), language: "es" as const };
    expect(DeviceRecordSchema.parse(JSON.parse(JSON.stringify(withLang)))).toEqual(withLang);
    expect(DeviceRecordSchema.safeParse({ ...withLang, language: "fr" }).success).toBe(false);
  });
});

describe("createDeviceRecordStore", () => {
  it("reads null before anything is written", async () => {
    // Runs before the round-trip test, so this file's fake IndexedDB is still empty.
    expect(await createDeviceRecordStore().read()).toBeNull();
  });

  it("round-trips a write then a read through IndexedDB", async () => {
    const written = record(OWN_ID, OWN_ID);
    await createDeviceRecordStore().write(written);

    // A second instance has no memory copy, so this read comes from fake-indexeddb.
    expect(await createDeviceRecordStore().read()).toEqual(written);
  });

  it("rejects a record the schema does not accept", async () => {
    const bad = { format: 2, activeProfileId: "demo", ownProfileId: null } as unknown as DeviceRecord;
    await expect(createDeviceRecordStore().write(bad)).rejects.toThrow();
  });

  it("works from memory when there is no IndexedDB", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const store = createDeviceRecordStore();
    expect(await store.read()).toBeNull();

    const written = record(OWN_ID, OWN_ID);
    await store.write(written);

    expect(await store.read()).toEqual(written);
    // The memory copy is private to the instance.
    expect(await createDeviceRecordStore().read()).toBeNull();
  });
});
