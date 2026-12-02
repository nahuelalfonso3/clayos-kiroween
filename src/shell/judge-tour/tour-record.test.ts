import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore, get, set } from "idb-keyval";
import { createTourRecordStore } from "./tour-record";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("createTourRecordStore", () => {
  it("reads null when nothing is stored", async () => {
    expect(await createTourRecordStore().read()).toBeNull();
  });

  it("round-trips through IndexedDB", async () => {
    await createTourRecordStore().write({ dismissed: true });
    expect(await createTourRecordStore().read()).toEqual({ dismissed: true });
  });

  it("reads an invalid stored record as null", async () => {
    await set("tour", { dismissed: "yes", extra: 1 }, createStore("clayos-device", "device"));
    expect(await createTourRecordStore().read()).toBeNull();
  });

  it("returns the memory copy when IndexedDB is missing", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const store = createTourRecordStore();
    await store.write({ dismissed: true });
    expect(await store.read()).toEqual({ dismissed: true });
  });

  it("sits in clayos-device beside the Device_Record, with no Active_Profile involved", async () => {
    const device = createStore("clayos-device", "device");
    await set("device", { sentinel: 1 }, device);
    await createTourRecordStore().write({ dismissed: true });
    expect(await get("tour", device)).toEqual({ dismissed: true });
    expect(await get("device", device)).toEqual({ sentinel: 1 });
    const names = (await indexedDB.databases()).map((d) => d.name);
    expect(names.filter((n) => n?.startsWith("clayos-device"))).toEqual(["clayos-device"]);
  });

  it("keeps the dismissed value for the session when IndexedDB rejects the write", async () => {
    await set("tour", { dismissed: "bad" }, createStore("clayos-device", "device"));
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw new Error("quota");
    });
    const store = createTourRecordStore();
    await expect(store.write({ dismissed: true })).resolves.toBeUndefined();
    expect(await store.read()).toEqual({ dismissed: true });
  });
});
