import { describe, expect, it, vi } from "vitest";
import type { DataStore, StoreRecord } from "../../core/store";
import { createSettingsHost } from "./settings-host";

/** A store whose `put` can be told to fail; it keeps the last record per collection. */
function fakeStore() {
  const state = { failPuts: 0 };
  const written: StoreRecord[] = [];
  const store = {
    put: vi.fn(async (_p: string, _c: string, record: StoreRecord) => {
      if (state.failPuts > 0) {
        state.failPuts -= 1;
        throw new Error("disk full");
      }
      written.push(record);
    }),
  } as unknown as DataStore;
  return { store, state, written };
}

function setup(initial: readonly unknown[] = []) {
  const fake = fakeStore();
  const host = createSettingsHost({ store: fake.store, profileId: "demo", initial });
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  return { ...fake, host, flush };
}

describe("createSettingsHost", () => {
  it("gives focused with no overrides on an empty store", () => {
    const { host } = setup();
    expect(host.get()).toEqual({ systemMode: "focused", appModes: {} });
  });

  it("writes the whole settings record when the system mode changes", async () => {
    const { host, written, store, flush } = setup();
    const seen: string[] = [];
    host.subscribe((s) => seen.push(s.systemMode));
    host.setSystemMode("free");
    await flush();
    expect(host.get().systemMode).toBe("free");
    expect(seen).toEqual(["free"]);
    expect(store.put).toHaveBeenCalledWith("demo", "settings", { id: "settings", systemMode: "free", appModes: {} });
    expect(written).toEqual([{ id: "settings", systemMode: "free", appModes: {} }]);
  });

  it("removes an override when the mode is null", async () => {
    const { host, written, flush } = setup([{ id: "settings", systemMode: "focused", appModes: { spending: "free" } }]);
    expect(host.get().appModes).toEqual({ spending: "free" });
    host.setAppMode("spending", null);
    await flush();
    expect(host.get().appModes).toEqual({});
    expect(written.at(-1)).toEqual({ id: "settings", systemMode: "focused", appModes: {} });
  });

  it("keeps the memory value on a failed put and rewrites the whole record on the next change", async () => {
    const { host, state, written, flush } = setup();
    state.failPuts = 1;
    host.setSystemMode("free");
    await flush();
    expect(host.get().systemMode).toBe("free");
    expect(written).toEqual([]);
    host.setAppMode("spending", "focused");
    await flush();
    expect(written).toEqual([{ id: "settings", systemMode: "free", appModes: { spending: "focused" } }]);
  });
});
