// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VisualMutatedAnswer } from "../../pages/api/_visual/visual-answer";
import { createInMemoryStore } from "../../core/store";
import type { DataStore, StoreRecord } from "../../core/store";
import { fixedClock } from "../../core/time/clock";
import { createRandom } from "../../core/time/random";
import type { LookSignal, VisualGenome } from "../../core/visual";
import { DEFAULT_VISUAL_GENOME, acceptVisual } from "../../core/visual";
import { createTranslator } from "../../i18n/translate";
import en from "../../i18n/en.json";
import type { VisualClient } from "../../ai/visual-client";
import type { ShellNotification } from "../notifications/notifications";
import { createLookHost, type LookHost } from "./look-host";

vi.mock("../../core/visual", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/visual")>();
  return { ...actual, acceptVisual: vi.fn(actual.acceptVisual) };
});

// Requirements 5.6, 5.10 to 5.12, 10.4 to 10.7, 11.1, 11.3, 11.4, 13.1 to 13.5, 14.1, 14.7.

const PROFILE = "demo";
const NOW = new Date("2025-03-07T22:00:00.000Z");
const t = createTranslator(en as Record<string, string>);

function shippedSet(): VisualGenome[] {
  const base = DEFAULT_VISUAL_GENOME;
  const dusk = { ...structuredClone(base), id: "visual-dusk", name: "Dusk", gen: 2, parents: [base.id] };
  return [structuredClone(base), dusk];
}

/** Like `shippedSet`, but Dusk has its own ground so wearing it changes a gene. */
function distinctShipped(): VisualGenome[] {
  const [base, dusk] = shippedSet() as [VisualGenome, VisualGenome];
  dusk.colors = { ...dusk.colors, ground: "#E9E2D3" };
  return [base, dusk];
}

function nightSignal(day: number): LookSignal {
  return {
    id: `signal-seed-${day}`,
    at: `2025-03-0${day}T22:00:00.000Z`,
    groundLuminanceDelta: -0.1,
    scaleDelta: 0,
  };
}

function answer(over: Partial<VisualMutatedAnswer> = {}): VisualMutatedAnswer {
  return {
    kind: "mutated",
    candidate: structuredClone(DEFAULT_VISUAL_GENOME),
    changes: [{ path: "colors.accent", value: "#8F4A28" }],
    name: "Deeper clay",
    reason: "A deeper clay accent.",
    origin: "model",
    ...over,
  };
}

interface Setup {
  host: LookHost;
  store: DataStore;
  root: HTMLElement;
  notes: ShellNotification[];
  recorder: { recordLookSignal: ReturnType<typeof vi.fn>; forgetLookSignal: ReturnType<typeof vi.fn> };
  client: { requestVisual: ReturnType<typeof vi.fn> };
}

function setup(
  opts: {
    signals?: LookSignal[];
    shipped?: VisualGenome[];
    store?: DataStore;
  } = {},
): Setup {
  const store = opts.store ?? createInMemoryStore().store;
  store.defineCollection(PROFILE, { name: "visuals", fields: ["kind", "status"], systemSource: false });
  const root = document.createElement("div");
  const notes: ShellNotification[] = [];
  const recorder = { recordLookSignal: vi.fn(), forgetLookSignal: vi.fn() };
  const client = { requestVisual: vi.fn() };
  const host = createLookHost({
    store,
    profileId: PROFILE,
    clock: fixedClock(NOW),
    random: createRandom(7),
    t,
    root,
    reducedMotion: () => true,
    timeZone: "UTC",
    shipped: opts.shipped ?? shippedSet(),
    client: client as unknown as VisualClient,
    recorder,
    initial: { records: [], signals: opts.signals ?? [] },
    notify: (n) => notes.push(n),
  });
  return { host, store, root, notes, recorder, client };
}

function current(host: LookHost) {
  const l = host.getState();
  return l.generations.find((g) => g.genome.id === l.currentId)!;
}

describe("LookHost", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  describe("hand edits", () => {
    it("adds an edited generation, records a signal and stores its id", () => {
      const s = setup();
      const result = s.host.editGene({ path: "colors.accent", value: "#8F4A28" }, "Accent");
      expect(result.kind).toBe("accepted");
      const gen = current(s.host);
      expect(gen.origin).toBe("edited");
      expect(gen.genome.reason).toBe("Edited by hand: Accent.");
      expect(s.recorder.recordLookSignal).toHaveBeenCalledTimes(1);
      const signal = s.recorder.recordLookSignal.mock.calls[0]![0] as LookSignal;
      expect(s.host.getState().history.at(-1)).toMatchObject({ kind: "born", signalId: signal.id });
      expect(s.notes).toHaveLength(1);
      expect(s.notes[0]!.undo).toBeTypeOf("function");
    });

    it("returns the reason and changes nothing when the edit is rejected", () => {
      const s = setup();
      const before = s.host.getState();
      const result = s.host.editGene({ path: "type.scale", value: 1.25 }, "Scale");
      expect(result).toMatchObject({ kind: "rejected", reason: { kind: "locked" } });
      expect(s.host.getState()).toBe(before);
      expect(s.recorder.recordLookSignal).not.toHaveBeenCalled();
      expect(s.notes).toEqual([]);
    });
  });

  describe("wallpaper edits", () => {
    it("accepts wallpaper.kind and wallpaper.from edits, applies them, and Undo restores the previous wallpaper", () => {
      const s = setup();
      const original = structuredClone(current(s.host).genome.wallpaper);
      expect(original?.kind).toBe("gradient");

      expect(s.host.editGene({ path: "wallpaper.kind", value: "pattern" }, "Wallpaper").kind).toBe("accepted");
      expect(current(s.host).genome.wallpaper?.kind).toBe("pattern");
      expect(s.root.style.getPropertyValue("--clay-wallpaper")).not.toBe("");
      const kindUndo = s.notes.at(-1)!.undo!;

      expect(s.host.editGene({ path: "wallpaper.from", value: "lifeSoft" }, "Wallpaper").kind).toBe("accepted");
      expect(current(s.host).genome.wallpaper).toMatchObject({ kind: "pattern", from: "lifeSoft" });
      expect(s.notes.at(-1)!.undo).toBeTypeOf("function");

      s.notes.at(-1)!.undo!();
      expect(current(s.host).genome.wallpaper).toMatchObject({ kind: "pattern", from: original!.from });
      kindUndo();
      expect(current(s.host).genome.id).toBe(DEFAULT_VISUAL_GENOME.id);
      expect(current(s.host).genome.wallpaper).toEqual(original);
    });

    it("rejects a wallpaper that fails ink contrast with the ink/wallpaper reason and changes nothing", () => {
      const [base, dusk] = shippedSet() as [VisualGenome, VisualGenome];
      // Ink just passes on white; a black wallpaper breaks it even under the plate.
      base.colors = { ...base.colors, ground: "#FFFFFF", surface: "#FFFFFF", ink: "#767676" };
      const s = setup({ shipped: [base, dusk] });
      const before = s.host.getState();
      const notesBefore = s.notes.length;
      const result = s.host.editGene({ path: "wallpaper.from", value: "#000000" }, "Wallpaper");
      expect(result).toMatchObject({
        kind: "rejected",
        reason: { kind: "contrast", failing: [{ pair: ["ink", "wallpaper"] }] },
      });
      expect(s.host.getState()).toBe(before);
      expect(s.notes).toHaveLength(notesBefore);
    });
  });

  describe("ask", () => {
    it("applies an accepted answer as asked, with name, reason and Undo, and records no signal", async () => {
      const s = setup();
      s.client.requestVisual.mockResolvedValue(answer());
      const outcome = await s.host.ask("deeper clay");
      expect(outcome.kind).toBe("born");
      expect(current(s.host).origin).toBe("asked");
      expect(current(s.host).genome.name).toBe("Deeper clay");
      expect(s.notes[0]).toMatchObject({ title: "Deeper clay", reason: "A deeper clay accent." });
      expect(s.notes[0]!.undo).toBeTypeOf("function");
      expect(s.recorder.recordLookSignal).not.toHaveBeenCalled();
    });

    it("rejects an answer when a gene it touches was locked while the request was in flight", async () => {
      const s = setup();
      let resolve!: (a: VisualMutatedAnswer) => void;
      s.client.requestVisual.mockReturnValue(new Promise<VisualMutatedAnswer>((r) => (resolve = r)));
      const pending = s.host.ask("deeper clay");
      s.host.setGeneLock("colors.accent", true);
      const before = s.host.getState();
      resolve(answer());
      const outcome = await pending;
      expect(outcome).toMatchObject({ kind: "rejected", reason: { kind: "locked" } });
      expect(s.host.getState()).toBe(before);
      expect(s.notes).toEqual([]);
    });

    it("keeps the look on a rejected answer and on an error", async () => {
      const s = setup();
      const before = s.host.getState();
      s.client.requestVisual.mockResolvedValueOnce({ kind: "rejected", reason: { kind: "no-answer" } });
      expect(await s.host.ask("x")).toEqual({ kind: "rejected", reason: { kind: "no-answer" } });
      s.client.requestVisual.mockResolvedValueOnce({ code: "cache_only", message: "Resting." });
      expect(await s.host.ask("x")).toEqual({ kind: "error", code: "cache_only" });
      s.client.requestVisual.mockResolvedValueOnce({ kind: "failed" });
      expect(await s.host.ask("x")).toEqual({ kind: "error", code: "failed" });
      expect(s.host.getState()).toBe(before);
      expect(s.notes).toEqual([]);
    });
  });

  describe("restore and undo", () => {
    it("records a signal and posts a Notification on restore", () => {
      const s = setup();
      s.host.restore("visual-dusk");
      expect(s.host.getState().currentId).toBe("visual-dusk");
      expect(s.recorder.recordLookSignal).toHaveBeenCalledTimes(1);
      expect(s.notes[0]).toMatchObject({ title: "Back to Dusk" });
      expect(s.notes[0]!.undo).toBeTypeOf("function");
    });

    it("forgets the signal when a signal-bearing change is undone", () => {
      const s = setup();
      s.host.editGene({ path: "colors.accent", value: "#8F4A28" }, "Accent");
      const signal = s.recorder.recordLookSignal.mock.calls[0]![0] as LookSignal;
      s.notes[0]!.undo!();
      expect(s.recorder.forgetLookSignal).toHaveBeenCalledWith(signal.id);
      expect(s.host.getState().currentId).toBe(DEFAULT_VISUAL_GENOME.id);
    });

    it("records no signal for an undo of an asked change", async () => {
      const s = setup();
      s.client.requestVisual.mockResolvedValue(answer());
      await s.host.ask("deeper clay");
      s.notes[0]!.undo!();
      expect(s.recorder.recordLookSignal).not.toHaveBeenCalled();
      expect(s.recorder.forgetLookSignal).not.toHaveBeenCalled();
      expect(s.host.getState().currentId).toBe(DEFAULT_VISUAL_GENOME.id);
    });

    it("posts visual.undo.too-late and changes nothing when the change is not the latest", () => {
      const s = setup();
      s.host.editGene({ path: "colors.accent", value: "#8F4A28" }, "Accent");
      s.host.editGene({ path: "colors.accent", value: "#7A3F20" }, "Accent");
      const before = s.host.getState();
      s.notes[0]!.undo!();
      expect(s.host.getState()).toBe(before);
      const last = s.notes.at(-1)!;
      expect(last.title).toBe(t("visual.undo.too-late.title"));
      expect(last.reason).toBe(t("visual.undo.too-late.reason"));
    });
  });

  describe("look detector", () => {
    it("applies a night-dimming proposal at start as evolved, with the night count and an Undo, and saves it", async () => {
      const s = setup({ signals: [nightSignal(5), nightSignal(6), nightSignal(7)] });
      expect(current(s.host).origin).toBe("evolved");
      expect(s.notes).toHaveLength(1);
      expect(s.notes[0]!.title).toBe("I darkened the night");
      expect(s.notes[0]!.reason).toContain("3 nights");
      expect(s.notes[0]!.undo).toBeTypeOf("function");
      expect(s.recorder.recordLookSignal).not.toHaveBeenCalled();
      await s.host.settled();
      const records = await s.store.read(PROFILE, "visuals");
      expect(records.some((r: StoreRecord) => r["kind"] === "proposal")).toBe(true);
    });

    it("runs again after a saved signal", () => {
      const s = setup({ signals: [nightSignal(5), nightSignal(6)] });
      expect(s.notes).toEqual([]);
      s.host.editGene({ path: "colors.ground", value: "#E8E2D6" }, "Ground");
      expect(current(s.host).origin).toBe("evolved");
      expect(s.notes.at(-1)!.title).toBe("I darkened the night");
      expect(s.notes.at(-1)!.reason).toContain("3 nights");
    });

    it("saves the proposal and posts nothing when the proposal is rejected", async () => {
      const [base, dusk] = shippedSet() as [VisualGenome, VisualGenome];
      // Ink just passes on white; any dimming of ground or surface breaks AA.
      base.colors = { ...base.colors, ground: "#FFFFFF", surface: "#FFFFFF", ink: "#767676" };
      const s = setup({
        shipped: [base, dusk],
        signals: [nightSignal(5), nightSignal(6), nightSignal(7)],
      });
      expect(s.notes).toEqual([]);
      expect(s.host.getState().currentId).toBe(base.id);
      expect(s.host.getState().proposals).toHaveLength(1);
      await s.host.settled();
      const records = await s.store.read(PROFILE, "visuals");
      expect(records.some((r: StoreRecord) => r["kind"] === "proposal")).toBe(true);
    });
  });

  describe("locks and writes", () => {
    it("saves a lock change without re-applying the theme", async () => {
      const s = setup();
      const setProperty = vi.spyOn(s.root.style, "setProperty");
      s.host.setGeneLock("colors.accent", true);
      expect(setProperty).not.toHaveBeenCalled();
      expect(s.host.getState().currentId).toBe(DEFAULT_VISUAL_GENOME.id);
      expect(current(s.host).genome.locked).toContain("colors.accent");
      expect(s.recorder.recordLookSignal).not.toHaveBeenCalled();
      expect(s.notes).toEqual([]);
      await s.host.settled();
      const records = await s.store.read(PROFILE, "visuals");
      expect(JSON.stringify(records)).toContain("colors.accent");
    });

    it("retries a failed store write on the next diff", async () => {
      const real = createInMemoryStore().store;
      let failing = true;
      const flaky: DataStore = {
        listCollections: (p) => real.listCollections(p),
        defineCollection: (p, schema) => real.defineCollection(p, schema),
        read: (p, c) => real.read(p, c),
        remove: (p, c, id) => real.remove(p, c, id),
        subscribe: (p, c, l) => real.subscribe(p, c, l),
        put: async (p, c, r) => {
          if (failing) {
            throw new Error("disk full");
          }
          return real.put(p, c, r);
        },
      };
      const s = setup({ store: flaky });
      s.host.editGene({ path: "colors.accent", value: "#8F4A28" }, "Accent");
      await s.host.settled();
      expect(current(s.host).origin).toBe("edited");
      const editedId = current(s.host).genome.id;
      expect((await real.read(PROFILE, "visuals")).some((r) => r.id === `gen:${editedId}`)).toBe(false);
      failing = false;
      s.host.setGeneLock("colors.border", true);
      await s.host.settled();
      expect((await real.read(PROFILE, "visuals")).some((r) => r.id === `gen:${editedId}`)).toBe(true);
    });
  });

  describe("wear", () => {
    it("switches to the target once, keeps the replaced generation available, and stays quiet", () => {
      const s = setup({ shipped: distinctShipped() });
      vi.mocked(acceptVisual).mockClear();
      const outcome = s.host.wear("visual-dusk");
      expect(outcome.kind).toBe("worn");
      expect(vi.mocked(acceptVisual)).toHaveBeenCalledTimes(1);
      expect(s.host.getState().currentId).toBe("visual-dusk");
      const replaced = s.host.getState().generations.find((g) => g.genome.id === DEFAULT_VISUAL_GENOME.id)!;
      expect(replaced.status).toBe("available");
      expect(replaced.cause).toBeUndefined();
      expect(s.recorder.recordLookSignal).not.toHaveBeenCalled();
      expect(s.notes).toEqual([]);
    });

    it("returns already for the current look and gone for a missing target", () => {
      const s = setup({ shipped: distinctShipped() });
      const before = s.host.getState();
      expect(s.host.wear(DEFAULT_VISUAL_GENOME.id)).toEqual({ kind: "already" });
      expect(s.host.wear("visual-nope")).toEqual({ kind: "gone" });
      expect(s.host.getState()).toBe(before);
    });

    it("keeps the look with locked when the target differs in a locked gene", () => {
      const s = setup({ shipped: distinctShipped() });
      s.host.setGeneLock("colors.ground", true);
      const before = s.host.getState();
      const outcome = s.host.wear("visual-dusk");
      expect(outcome).toMatchObject({ kind: "kept", reason: { kind: "locked" } });
      expect(s.host.getState()).toBe(before);
    });

    it("reports user: true for a restore and user: false for a wear", () => {
      const a = setup({ shipped: distinctShipped() });
      const restored: { user: boolean; currentId: string }[] = [];
      a.host.onLookChange((c) => restored.push(c));
      a.host.restore("visual-dusk");
      expect(restored).toMatchObject([{ user: true, currentId: "visual-dusk" }]);

      const b = setup({ shipped: distinctShipped() });
      const worn: { user: boolean; changeId: string }[] = [];
      b.host.onLookChange((c) => worn.push(c));
      const outcome = b.host.wear("visual-dusk");
      expect(worn).toHaveLength(1);
      expect(worn[0]!.user).toBe(false);
      expect(outcome.kind === "worn" && b.host.isLatest(worn[0]!.changeId)).toBe(true);
    });
  });

  describe("proposal provenance and reload", () => {
    it("saves a proposal with its signalIds and generationId", () => {
      const s = setup({ signals: [nightSignal(5), nightSignal(6), nightSignal(7)] });
      const [proposal] = s.host.getState().proposals;
      expect([...proposal!.signalIds!].sort()).toEqual(["signal-seed-5", "signal-seed-6", "signal-seed-7"]);
      expect(proposal!.generationId).toBe(s.host.getState().currentId);
    });

    it("falls back to the nearest ancestor when reload removes the current generation, and reports it", async () => {
      const s = setup();
      s.host.editGene({ path: "colors.accent", value: "#8F4A28" }, "Accent");
      await s.host.settled();
      const edited = current(s.host).genome;
      const result = s.host.reload([], []);
      expect(result).toEqual({ currentRemoved: true, removedName: edited.name ?? edited.id });
      expect(s.host.getState().currentId).toBe(DEFAULT_VISUAL_GENOME.id);
      expect(s.host.getState().history).toEqual([]);
    });
  });
});
