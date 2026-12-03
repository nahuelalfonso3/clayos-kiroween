import { describe, expect, it, vi } from "vitest";
import type { HybridProposal } from "../../core/evolution/crossover";
import type { AppGenome } from "../../core/genome/schema";
import { DEMO_PROFILE_ID, createInMemoryStore, type DataStore } from "../../core/store";
import { fixedClock } from "../../core/time/clock";
import { DEMO_GENOMES } from "../../demo/genomes";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { APPS_COLLECTION, type InstalledBirth } from "../birth/birth-handler";
import { defineShellCollections } from "../profile/shell-collections";
import type { ShellNotification } from "../notifications/notifications";
import { HYBRIDS_COLLECTION, bornHybrid, type HybridBirthDeps } from "./hybrid-birth";

// Example tests for hybrid birth (Requirements 4.4 to 4.8).
const t = createTranslator(en);
const PROFILE = DEMO_PROFILE_ID;
const NOW = new Date("2026-11-30T09:00:00Z");

const parentA = DEMO_GENOMES[0] as AppGenome;
const parentB = DEMO_GENOMES[2] as AppGenome;
const hybrid: AppGenome = {
  ...parentA,
  id: "spending-dev-news-v1",
  species: "spending-dev-news",
  gen: Math.max(parentA.gen, parentB.gen) + 1,
  parents: [parentA.id, parentB.id],
  born: NOW.toISOString(),
  hypothesis: null,
};
const proposal: HybridProposal = {
  hybrid,
  cut: { i: 1, j: 0 },
  origins: hybrid.blocks.map((_, i) => (i === 0 ? "a" : "b")),
  collections: [],
  reason: { key: "hybrid.reason", values: { a: "Spending", b: "Dev News", aTypes: [], bTypes: [] } as never },
  title: { key: "hybrid.title", values: { a: "Spending", b: "Dev News" } },
};

async function harness(over: { store?: (base: DataStore) => DataStore; specimenCount?: (s: string) => number } = {}) {
  const base = createInMemoryStore().store;
  defineShellCollections(base, PROFILE);
  await base.put(PROFILE, APPS_COLLECTION, parentA as never);
  await base.put(PROFILE, APPS_COLLECTION, parentB as never);
  const before = structuredClone(await base.read(PROFILE, APPS_COLLECTION));
  const calls: string[] = [];
  const notes: ShellNotification[] = [];
  const apps: InstalledBirth[] = [];
  const evolve = vi.fn();
  const deps: HybridBirthDeps = {
    store: over.store ? over.store(base) : base,
    profileId: PROFILE,
    clock: fixedClock(NOW),
    evolve,
    addApp: (a) => {
      apps.push(a);
      calls.push("addApp");
    },
    removeApp: (id) => calls.push(`removeApp ${id}`),
    openWindow: (id) => calls.push(`open ${id}`),
    closeWindow: (id) => calls.push(`close ${id}`),
    notify: (n) => notes.push(n),
    t,
    ...(over.specimenCount ? { specimenCount: over.specimenCount } : {}),
  };
  return { base, deps, before, calls, notes, apps, evolve };
}

describe("bornHybrid", () => {
  it("writes one apps and one hybrids record, adds the tile, opens the window and notifies with reason and Undo", async () => {
    const h = await harness();
    await bornHybrid(proposal, h.deps);
    const apps = await h.base.read(PROFILE, APPS_COLLECTION);
    const hybrids = await h.base.read(PROFILE, HYBRIDS_COLLECTION);
    expect(apps).toHaveLength(h.before.length + 1);
    expect(apps.find((r) => r.id === hybrid.id)).toBeDefined();
    expect(hybrids).toHaveLength(1);
    expect(hybrids[0]).toMatchObject({
      id: hybrid.species,
      genomeId: hybrid.id,
      parents: [parentA.id, parentB.id],
      bornAt: NOW.toISOString(),
    });
    expect(h.evolve).toHaveBeenCalledWith(expect.objectContaining({ kind: "addNewborn", at: NOW }));
    expect(h.apps).toHaveLength(1);
    expect(h.calls).toEqual(["addApp", `open ${hybrid.id}`]);
    expect(h.notes).toHaveLength(1);
    expect(h.notes[0]?.title).toBe(en["hybrid.born.title"]);
    expect(h.notes[0]?.reason).toBe(t("hybrid.reason", proposal.reason.values as never));
    expect(typeof h.notes[0]?.undo).toBe("function");
  });

  it("restores an edited parent record and deletes a new one on Undo", async () => {
    const h = await harness();
    const handle = await bornHybrid(proposal, h.deps);
    // The Hybrid's renderer writes through the logging view: edits a parent's record, creates a new one.
    await handle.store.put(PROFILE, APPS_COLLECTION, { ...(parentA as never as { id: string }), request: "edited" });
    await handle.store.put(PROFILE, "expenses", { id: "e1", entry: "Coffee", label: "Coffee", amount: 3, at: NOW.toISOString() });
    expect(handle.canUndo()).toBe(true);
    await handle.undo();
    expect(await h.base.read(PROFILE, APPS_COLLECTION)).toEqual(h.before);
    expect(await h.base.read(PROFILE, "expenses")).toEqual([]);
    expect(await h.base.read(PROFILE, HYBRIDS_COLLECTION)).toEqual([]);
    expect(h.calls).toContain(`removeApp ${hybrid.id}`);
    expect(h.evolve).toHaveBeenCalledWith({ kind: "removeNewborn", genomeId: hybrid.id });
  });

  it("rolls back when a put fails and tells the user", async () => {
    const h = await harness({
      store: (base) => ({
        ...base,
        put: (p, c, r) => (c === HYBRIDS_COLLECTION ? Promise.reject(new Error("disk full")) : base.put(p, c, r)),
      }),
    });
    const handle = await bornHybrid(proposal, h.deps);
    expect(await h.base.read(PROFILE, APPS_COLLECTION)).toEqual(h.before);
    expect(await h.base.read(PROFILE, HYBRIDS_COLLECTION)).toEqual([]);
    expect(h.apps).toEqual([]);
    expect(h.evolve).not.toHaveBeenCalled();
    expect(h.notes).toHaveLength(1);
    expect(h.notes[0]?.reason).toBe(en["hybrid.born.failed"]);
    expect(h.notes[0]?.undo).toBeUndefined();
    expect(handle.canUndo()).toBe(false);
  });

  it("withdraws the Undo once the species has another Specimen, and after one use", async () => {
    let count = 1;
    const h = await harness({ specimenCount: () => count });
    const handle = await bornHybrid(proposal, h.deps);
    expect(handle.canUndo()).toBe(true);
    count = 2; // the first mutation added a Candidate
    expect(handle.canUndo()).toBe(false);
    await handle.undo();
    expect(await h.base.read(PROFILE, HYBRIDS_COLLECTION)).toHaveLength(1);
    count = 1;
    await handle.undo();
    expect(handle.canUndo()).toBe(false);
    expect(await h.base.read(PROFILE, HYBRIDS_COLLECTION)).toEqual([]);
  });
});
