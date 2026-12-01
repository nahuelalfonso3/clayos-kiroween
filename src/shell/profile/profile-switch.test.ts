import { describe, expect, it } from "vitest";
import { fromRecords } from "../../core/evolution/records";
import { createInMemoryStore, isOwnProfileId } from "../../core/store";
import type { DeviceRecord, DeviceRecordStore } from "./device-record";
import { ownProfileDefaults, startOwnProfile } from "./profile-switch";
import { createRandom } from "../../core/time/random";

// Example tests for starting an Own_Profile (Requirements 15.2, 15.3, 15.8).

function fakeDevice(): DeviceRecordStore & { written: DeviceRecord[] } {
  const written: DeviceRecord[] = [];
  return {
    written,
    async read() {
      return written.at(-1) ?? null;
    },
    async write(record) {
      written.push(record);
    },
  };
}

describe("startOwnProfile", () => {
  it("returns an id that passes isOwnProfileId", async () => {
    const id = await startOwnProfile({
      store: createInMemoryStore().store,
      device: fakeDevice(),
      random: createRandom(7),
    });
    expect(isOwnProfileId(id)).toBe(true);
  });

  it("writes the Device_Record with the new id as both active and own", async () => {
    const device = fakeDevice();
    const id = await startOwnProfile({ store: createInMemoryStore().store, device, random: createRandom(7) });

    expect(device.written).toEqual([{ format: 1, activeProfileId: id, ownProfileId: id }]);
  });

  it("gives the same id for the same seed", async () => {
    const start = (seed: number) =>
      startOwnProfile({ store: createInMemoryStore().store, device: fakeDevice(), random: createRandom(seed) });

    expect(await start(42)).toBe(await start(42));
    expect(await start(42)).not.toBe(await start(43));
  });

  it("writes a meta record that makes fromRecords report Pilot_Mode on", async () => {
    const { store } = createInMemoryStore();
    const id = await startOwnProfile({ store, device: fakeDevice(), random: createRandom(1) });

    const specimens = await store.read(id, "specimens");
    expect(fromRecords({ specimens }).pilotMode).toBe(true);
  });

  it("writes the defaults and nothing else into the new Profile", async () => {
    const { store } = createInMemoryStore();
    const id = await startOwnProfile({ store, device: fakeDevice(), random: createRandom(1) });

    for (const { collection, record } of ownProfileDefaults()) {
      expect(await store.read(id, collection)).toEqual([record]);
    }
  });
});
