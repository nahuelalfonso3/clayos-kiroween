import { describe, expect, it } from "vitest";
import { InMemoryStore } from "../../core/store/memory-store";
import type { Clock } from "../../core/time/clock";
import { createJournaledStore, SYNC_JOURNAL } from "./journaled-store";

const PROFILE = "own-0123456789abcdef";

function setup(at: { value: string }) {
  const raw = new InMemoryStore({ systemSources: [] });
  raw.defineCollection(PROFILE, {
    name: SYNC_JOURNAL,
    fields: ["collection", "recordId", "changedAt", "deleted"],
    systemSource: false,
  });
  raw.defineCollection(PROFILE, { name: "notes", fields: ["text"], systemSource: false });
  const clock: Clock = { now: () => new Date(at.value) };
  return createJournaledStore(raw, clock, PROFILE);
}

describe("journaled store", () => {
  it("journals puts and removes with the clock and notifies local listeners", async () => {
    const at = { value: "2026-01-01T10:00:00.000Z" };
    const store = setup(at);
    const seen: string[] = [];
    store.onLocalChange((c) => seen.push(c));
    await store.put(PROFILE, "notes", { id: "n1", text: "a" });
    expect(await store.journal()).toEqual([
      { collection: "notes", recordId: "n1", changedAt: at.value, deleted: false },
    ]);
    at.value = "2026-01-01T11:00:00.000Z";
    await store.remove(PROFILE, "notes", "n1");
    expect(await store.journal()).toEqual([
      { collection: "notes", recordId: "n1", changedAt: at.value, deleted: true },
    ]);
    expect(seen).toEqual(["notes", "notes"]);
  });

  it("applyRemote keeps the remote instant and triggers no local change", async () => {
    const at = { value: "2026-01-01T10:00:00.000Z" };
    const store = setup(at);
    let calls = 0;
    store.onLocalChange(() => calls++);
    const remoteAt = "2025-12-31T08:00:00.000Z";
    await store.applyRemote([
      { collection: "notes", id: "r1", op: "put", record: { id: "r1", text: "x" }, changedAt: remoteAt },
    ]);
    expect(await store.read(PROFILE, "notes")).toEqual([{ id: "r1", text: "x" }]);
    expect(await store.journal()).toEqual([
      { collection: "notes", recordId: "r1", changedAt: remoteAt, deleted: false },
    ]);
    await store.applyRemote([{ collection: "notes", id: "r1", op: "delete", changedAt: remoteAt }]);
    expect(await store.read(PROFILE, "notes")).toEqual([]);
    expect((await store.journal())[0]?.deleted).toBe(true);
    expect(calls).toBe(0);
  });
});
