// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { MEMORY_COLLECTIONS } from "../../core/memory";
import { buildProfile, OPTIONS } from "../../core/memory/testing/profile-fixture";
import type { DataStore } from "../../core/store";
import { InMemoryStore } from "../../core/store/memory-store";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { defineShellCollections } from "../profile/shell-collections";
import type { ShellNotification } from "../notifications/notifications";
import { createMemoryActions, type MemoryActionsDeps } from "./memory-actions";

const t = createTranslator(en);
const PROFILE = "p1";

async function seed(): Promise<InMemoryStore> {
  const store = new InMemoryStore({ systemSources: [] });
  defineShellCollections(store, PROFILE);
  const records = buildProfile();
  for (const collection of MEMORY_COLLECTIONS) {
    for (const record of records[collection]) await store.put(PROFILE, collection, record);
  }
  return store;
}

function setup(store: DataStore, currentRemoved = false) {
  const log: string[] = [];
  const notes: ShellNotification[] = [];
  const deps: MemoryActionsDeps = {
    store,
    profileId: PROFILE,
    recorder: {
      settled: async () => void log.push("recorder.settled"),
      reload: () => void log.push("recorder.reload"),
    },
    lookHost: {
      settled: async () => void log.push("look.settled"),
      reload: () => {
        log.push("look.reload");
        return { currentRemoved, removedName: currentRemoved ? "Night two" : null };
      },
      getState: () =>
        ({ currentId: "visual-dusk", generations: [{ genome: { id: "visual-dusk", name: "Dusk" } }] }) as never,
    },
    envHost: {
      settled: async () => void log.push("env.settled"),
      reload: () => void log.push("env.reload"),
    },
    options: () => OPTIONS,
    t,
    notify: (n) => void notes.push(n),
  };
  return { deps, log, notes };
}

describe("createMemoryActions", () => {
  it("waits for the three hosts, writes the plan, then reloads them in turn (10.7, 11.2)", async () => {
    const store = await seed();
    const { deps, log, notes } = setup(store);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const result = await createMemoryActions(deps).deleteFact("fitness-pattern:spending");
    vi.unstubAllGlobals();
    expect(result).toEqual({ kind: "done" });
    expect(log.slice(0, 3)).toEqual(["recorder.settled", "look.settled", "env.settled"]);
    expect(log.slice(3)).toEqual(["recorder.reload", "look.reload", "env.reload"]);
    expect(await store.read(PROFILE, "tasks")).toEqual([]);
    expect(await store.read(PROFILE, "specimens")).toHaveLength(2);
    expect(notes).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("posts memory.delete-failed.* when a remove fails, and still tries the other writes (10.10)", async () => {
    const real = await seed();
    const removed: string[] = [];
    const store: DataStore = new Proxy(real, {
      get(target, prop) {
        if (prop === "remove") {
          return async (p: string, c: string, id: string) => {
            if (id === "task-1") throw new Error("disk");
            removed.push(id);
            return target.remove(p, c, id);
          };
        }
        const value = Reflect.get(target, prop) as unknown;
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const { deps, notes, log } = setup(store);
    const result = await createMemoryActions(deps).deleteFact("fitness-pattern:spending");
    expect(result).toEqual({ kind: "failed" });
    expect(notes).toHaveLength(1);
    expect(notes[0]?.title).toBe(t("memory.delete-failed.title"));
    expect(notes[0]?.reason).toBe(t("memory.delete-failed.reason"));
    expect(log).toContain("env.reload");
    expect(removed).toEqual(["task-2", "task-3"]);
  });

  it("posts memory.look-removed.* when the current look was removed (10.10)", async () => {
    const store = await seed();
    const { deps, notes } = setup(store, true);
    await createMemoryActions(deps).deleteFact("fitness-pattern:spending");
    expect(notes).toHaveLength(1);
    expect(notes[0]?.title).toBe(t("memory.look-removed.title", { name: "Night two" }));
    expect(notes[0]?.reason).toBe(t("memory.look-removed.reason", { back: "Dusk" }));
  });

  it("edits an app rule through the store", async () => {
    const store = await seed();
    const { deps } = setup(store);
    const result = await createMemoryActions(deps).editFact("app-rule:spending", {
      kind: "app-habit",
      environment: "night",
    });
    expect(result).toEqual({ kind: "done" });
    const env = await store.read(PROFILE, "environment");
    expect(JSON.stringify(env)).toContain("night");
  });
});
