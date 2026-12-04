// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { BirthClient } from "../../ai/birth-client";
import type { AppGenome } from "../../core/genome";
import { DEMO_PROFILE_ID, createInMemoryStore, type DataStore } from "../../core/store";
import { fixedClock } from "../../core/time/clock";
import { DEMO_GENOMES } from "../../demo/genomes";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import type { BirthAnswer, NotYetAnswer } from "../../pages/api/_birth/birth-answer";
import { SHELL_COLLECTIONS } from "../profile/shell-collections";
import type { ShellNotification } from "../notifications/notifications";
import type { RequestEvent } from "../request-bar/RequestBar";
import {
  APPS_COLLECTION,
  REVEAL_INTERVAL_MS,
  UNBORN_COLLECTION,
  createBirthHandler,
  type BirthView,
  type InstalledBirth,
} from "./birth-handler";

const t = createTranslator(en);
const PROFILE = DEMO_PROFILE_ID;
const NOW = new Date("2026-11-30T09:00:00Z");
const EVENT: RequestEvent = { text: "a reading log", source: "typed", at: NOW };

const genome: AppGenome = {
  ...DEMO_GENOMES[2]!,
  id: "reading-log-v1",
  species: "reading-log",
  purpose: "Keep track of what you read",
};
const born = (extra: Record<string, unknown> = {}): BirthAnswer =>
  ({ classification: "buildable", genome, origin: "model", ...extra }) as BirthAnswer;
const notYet: NotYetAnswer = {
  classification: "not yet",
  explanation: "I can't grow that one yet.",
  needs: "I'd need a messaging piece for it.",
  closest: "A contact list with quick-call buttons",
  origin: "model",
};

type Answer = Awaited<ReturnType<BirthClient["requestBirth"]>>;

function harness(grow?: (record: import("../../core/store").StoreRecord) => Promise<string | null>) {
  const base = createInMemoryStore().store;
  const log: string[] = [];
  const store: DataStore = {
    ...base,
    defineCollection: (profileId, schema) => {
      log.push(`define ${schema.name}`);
      return base.defineCollection(profileId, schema);
    },
  };
  for (const name of [APPS_COLLECTION, UNBORN_COLLECTION]) {
    const schema = SHELL_COLLECTIONS.find((c) => c.name === name)!;
    store.defineCollection(PROFILE, { ...schema, fields: [...schema.fields] });
  }
  const pending: Array<{ input: Parameters<BirthClient["requestBirth"]>[0]; resolve: (a: Answer) => void }> = [];
  const client: BirthClient = {
    requestBirth: (input) => new Promise<Answer>((resolve) => pending.push({ input, resolve })),
  };
  const open: string[] = [];
  const views = new Map<string, BirthView>();
  const viewLog: Array<{ id: string; view: BirthView | null }> = [];
  const notes: ShellNotification[] = [];
  const apps: InstalledBirth[] = [];
  const ticks: Array<{ fn: () => void; ms: number }> = [];
  const handler = createBirthHandler({
    client,
    store,
    profileId: PROFILE,
    clock: fixedClock(NOW),
    scheduler: {
      every(fn, ms) {
        ticks.push({ fn, ms });
        return () => {};
      },
    },
    t,
    installedIds: () => apps.map((a) => a.id),
    openWindow: (id) => {
      log.push(`open ${id}`);
      open.push(id);
    },
    renameWindow: (from, to) => {
      log.push(`rename ${from}>${to}`);
      open.splice(open.indexOf(from), 1, to);
    },
    closeWindow: (id) => {
      log.push(`close ${id}`);
      const i = open.indexOf(id);
      if (i >= 0) open.splice(i, 1);
    },
    setView: (id, view) => {
      viewLog.push({ id, view });
      if (view) views.set(id, view);
      else views.delete(id);
    },
    addApp: (app) => apps.push(app),
    removeApp: (id) => apps.splice(apps.findIndex((a) => a.id === id), 1),
    notify: (n) => notes.push(n),
    ...(grow ? { grow } : {}),
  });
  log.length = 0;
  const phase = (id: string) => views.get(id)?.state.phase;
  return { store, handler, pending, open, views, viewLog, notes, apps, ticks, log, phase };
}

async function finishReveal(h: ReturnType<typeof harness>): Promise<void> {
  await vi.waitFor(() => expect(h.ticks.length).toBeGreaterThan(0));
  for (let i = 0; i < genome.blocks.length; i += 1) h.ticks.at(-1)!.fn();
  await vi.waitFor(() => expect(h.notes.length).toBeGreaterThan(0));
}

describe("createBirthHandler growing on not yet", () => {
  it("grows right away for a typed request and never shows the card when it succeeds", async () => {
    const grow = vi.fn(async (_record: import("../../core/store").StoreRecord): Promise<string | null> => null);
    const h = harness(grow);
    h.handler(EVENT);
    h.pending[0]!.resolve(notYet);
    await vi.waitFor(() => expect(grow).toHaveBeenCalledTimes(1));
    expect(grow.mock.calls[0]![0]).toMatchObject({ request: EVENT.text, needs: notYet.needs });
    await vi.waitFor(() => expect(h.views.has("birth-1")).toBe(false));
    expect(h.viewLog.some((v) => v.view?.state.phase === "not-yet")).toBe(false);
    expect(h.viewLog.some((v) => v.view?.growing === EVENT.text)).toBe(true);
    expect(await h.store.read(PROFILE, UNBORN_COLLECTION)).toEqual([]);
  });

  it("falls back to the not-yet card and saves the idea when growing fails", async () => {
    const h = harness(async () => "piece.grow.failed.daily-cap-reached");
    h.handler(EVENT);
    h.pending[0]!.resolve(notYet);
    await vi.waitFor(() => expect(h.phase("birth-1")).toBe("not-yet"));
    await vi.waitFor(async () => expect(await h.store.read(PROFILE, UNBORN_COLLECTION)).toHaveLength(1));
  });

  it("does not grow for a suggestion", async () => {
    const grow = vi.fn(async (_record: import("../../core/store").StoreRecord): Promise<string | null> => null);
    const h = harness(grow);
    h.handler({ ...EVENT, source: "suggestion" });
    h.pending[0]!.resolve(notYet);
    await vi.waitFor(() => expect(h.phase("birth-1")).toBe("not-yet"));
    expect(grow).not.toHaveBeenCalled();
  });
});

describe("createBirthHandler", () => {
  it("opens a forming window at once, before any answer", () => {
    const h = harness();
    h.handler(EVENT);
    expect(h.log).toEqual(["open birth-1"]);
    expect(h.phase("birth-1")).toBe("forming");
    expect(h.pending[0]!.input).toMatchObject({ text: EVENT.text, source: "typed", profileId: PROFILE });
  });

  it("streams blocks one at a time every 120ms and keeps earlier blocks in place", async () => {
    const h = harness();
    h.handler(EVENT);
    h.pending[0]!.resolve(born());
    await vi.waitFor(() => expect(h.ticks).toHaveLength(1));
    expect(h.ticks[0]!.ms).toBe(REVEAL_INTERVAL_MS);
    expect(REVEAL_INTERVAL_MS).toBe(120);
    expect(h.log).toContain("rename birth-1>reading-log-v1");

    const shown = () => {
      const state = h.views.get("reading-log-v1")!.state;
      return state.phase === "born" ? state.revealed : -1;
    };
    expect(shown()).toBe(1);
    expect(h.apps).toEqual([]);
    h.ticks[0]!.fn();
    expect(shown()).toBe(2);
    // Each published view shows a longer prefix of the same blocks, never fewer, so mounted blocks stay.
    const revealed = h.viewLog.flatMap((v) => (v.view?.state.phase === "born" ? [v.view.state.revealed] : []));
    expect([...new Set(revealed)]).toEqual([0, 1, 2]);
    expect(revealed).toEqual([...revealed].sort((x, y) => x - y));
    await vi.waitFor(() => expect(h.apps.map((a) => a.id)).toEqual(["reading-log-v1"]));
  });

  it("defines a New_Collection before the first block, then saves the genome in apps", async () => {
    const h = harness();
    h.handler(EVENT);
    h.pending[0]!.resolve(born({ newCollection: { name: "reading", fields: ["title", "at"], systemSource: false } }));
    await finishReveal(h);
    expect(h.log.indexOf("define reading")).toBeGreaterThan(-1);
    expect(h.log.indexOf("define reading")).toBeLessThan(h.log.indexOf("rename birth-1>reading-log-v1"));
    expect(h.store.listCollections(PROFILE).some((c) => c.name === "reading")).toBe(true);
    const saved = await h.store.read(PROFILE, APPS_COLLECTION);
    expect(saved.map((r) => r.id)).toEqual(["reading-log-v1"]);
  });

  it("closes the window with genome.still-forming when the collection can't be defined", async () => {
    const h = harness();
    h.store.defineCollection(PROFILE, { name: "reading", fields: ["other"], systemSource: false });
    h.handler(EVENT);
    h.pending[0]!.resolve(born({ newCollection: { name: "reading", fields: ["title"], systemSource: false } }));
    await vi.waitFor(() => expect(h.notes).toHaveLength(1));
    expect(h.open).toEqual([]);
    expect(h.notes[0]!.reason).toBe(t("genome.still-forming"));
    expect(h.apps).toEqual([]);
    expect(await h.store.read(PROFILE, APPS_COLLECTION)).toEqual([]);
  });

  it("says why in the Notification for buildable, partly buildable and fallback-template births", async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{}, genome.purpose],
      [{ classification: "partly buildable", missing: "No reminders yet." }, "No reminders yet."],
      [{ origin: "fallback-template" }, t("genome.still-forming")],
    ];
    for (const [extra, reason] of cases) {
      const h = harness();
      h.handler(EVENT);
      h.pending[0]!.resolve(born(extra));
      await finishReveal(h);
      expect(h.notes[0]).toMatchObject({ title: t("birth.installed.title", { title: "Reading Log" }), reason });
      expect(h.notes[0]!.undo).toBeTypeOf("function");
    }
  });

  it("Undo removes the window, the tile and the saved record", async () => {
    const h = harness();
    h.handler(EVENT);
    h.pending[0]!.resolve(born());
    await finishReveal(h);
    expect(h.apps).toHaveLength(1);
    h.notes[0]!.undo!();
    expect(h.open).toEqual([]);
    expect(h.apps).toEqual([]);
    await vi.waitFor(async () => expect(await h.store.read(PROFILE, APPS_COLLECTION)).toEqual([]));
  });

  it("shows the not-yet panel, saves an unborn record, and Undo removes it", async () => {
    const h = harness();
    h.handler(EVENT);
    h.pending[0]!.resolve(notYet);
    await vi.waitFor(() => {
      const s = h.views.get("birth-1")?.state;
      expect(s?.phase === "not-yet" && s.savedId !== null).toBe(true);
    });
    const records = await h.store.read(PROFILE, UNBORN_COLLECTION);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ request: EVENT.text, needs: notYet.needs, closest: notYet.closest, savedAt: NOW.toISOString() });
    expect(h.apps).toEqual([]);

    h.views.get("birth-1")!.onUndoSaved!();
    await vi.waitFor(async () => expect(await h.store.read(PROFILE, UNBORN_COLLECTION)).toEqual([]));
    const s = h.views.get("birth-1")!.state;
    expect(s.phase === "not-yet" && s.savedId).toBe(null);
  });

  it("sends the Closest_Request as a suggestion event", async () => {
    const h = harness();
    h.handler(EVENT);
    h.pending[0]!.resolve(notYet);
    await vi.waitFor(() => expect(h.views.get("birth-1")?.onClosest).toBeTypeOf("function"));
    h.views.get("birth-1")!.onClosest!();
    expect(h.pending).toHaveLength(2);
    expect(h.pending[1]!.input).toMatchObject({ text: notYet.closest, source: "suggestion" });
    expect(h.phase("birth-2")).toBe("forming");
  });

  it("closes the window and says why for a cache_only answer", async () => {
    const h = harness();
    h.handler(EVENT);
    h.pending[0]!.resolve({ code: "cache_only", message: "Resting" });
    await vi.waitFor(() => expect(h.notes).toHaveLength(1));
    expect(h.open).toEqual([]);
    expect(h.views.size).toBe(0);
    expect(h.notes[0]).toMatchObject({ title: t("error.cache-only.title"), reason: t("error.cache-only.reason") });
    expect(t("error.cache-only.reason")).toContain("suggestion chips");
  });

  it("closes the window with a kind error when the call failed", async () => {
    const h = harness();
    h.handler(EVENT);
    h.pending[0]!.resolve({ kind: "failed" });
    await vi.waitFor(() => expect(h.notes).toHaveLength(1));
    expect(h.notes[0]!.reason).toBe(t("error.failed-call.reason"));
    expect(h.open).toEqual([]);
  });

  it("forms a second window while the first is still forming", async () => {
    const h = harness();
    h.handler(EVENT);
    h.handler({ ...EVENT, text: "a budget" });
    expect(h.open).toEqual(["birth-1", "birth-2"]);
    expect(h.phase("birth-1")).toBe("forming");
    expect(h.phase("birth-2")).toBe("forming");
    h.pending[1]!.resolve({ code: "cache_only", message: "x" });
    await vi.waitFor(() => expect(h.notes).toHaveLength(1));
    expect(h.open).toEqual(["birth-1"]);
    expect(h.phase("birth-1")).toBe("forming");
  });
});
