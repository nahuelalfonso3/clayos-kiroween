import { describe, expect, it, vi } from "vitest";
import { createEvolutionState } from "../../core/evolution/engine";
import type { LoopStep } from "../../core/evolution/loop";
import type {
  EvolutionEffect,
  EvolutionState,
  Selection,
  Specimen,
  Trial,
  UndoToken,
} from "../../core/evolution/types";
import { createTranslator } from "../../i18n/translate";
import enCatalog from "../../i18n/en.json";
import type { ShellNotification } from "../notifications/notifications";
import { createEvolutionEffects, type EarlyResultView } from "./evolution-effects";

const t = createTranslator(enCatalog);
const AT = new Date("2026-11-24T09:00:00Z");
const summary = { taskCount: 3, medianSeconds: 10, medianSteps: 2, abandonRate: 0, undoRate: 0, reopenRate: 0, searchRate: 0 };

function specimen(id: string, version: number, status: Specimen["status"]): Specimen {
  return {
    id,
    species: "spending",
    genome: {} as Specimen["genome"],
    status,
    number: version,
    version,
    nickname: "n",
    enteredAt: AT.toISOString(),
    incumbentSince: null,
    askFrom: null,
    askAfter: 0,
  };
}

const state: EvolutionState = {
  ...createEvolutionState(),
  specimens: [specimen("spending-v1", 1, "alive"), specimen("spending-v2", 2, "on trial")],
};

const trial = (mode: Trial["mode"]): Trial => ({
  id: "t1",
  mode,
  incumbentId: "spending-v1",
  candidateId: "spending-v2",
  startedAt: AT.toISOString(),
  hypothesis: "Show the total first.",
});

const selection = (mode: Selection["mode"]): Selection => ({
  id: "s1",
  species: "spending",
  mode,
  at: AT.toISOString(),
  incumbentId: "spending-v1",
  candidateId: "spending-v2",
  survivorId: "spending-v2",
  fossilId: "spending-v1",
  incumbentSummary: summary,
  candidateSummary: summary,
  fitnessMode: "focused",
  reason: { metric: "steps", survivor: 2, other: 5 },
  sentence: "This version survived: 2 steps instead of 5.",
});

const token: UndoToken = { specimens: [] };

function setup() {
  const notes: ShellNotification[] = [];
  const windows: unknown[] = [];
  const inputs: unknown[] = [];
  const banner: (string | null)[] = [];
  const cards: (EarlyResultView | null)[] = [];
  const order: string[] = [];
  const host = {
    t,
    now: () => AT,
    dispatchWindow: (a: unknown) => {
      windows.push(a);
    },
    dispatchEvolution: (i: unknown) => {
      inputs.push(i);
    },
    notify: (n: ShellNotification) => {
      notes.push(n);
    },
    playMitosis: vi.fn(async () => {
      order.push("mitosis");
    }),
    playExtinction: vi.fn(async (id: string) => {
      order.push(`extinct:${id}`);
    }),
    showBanner: (h: string | null) => {
      banner.push(h);
    },
    showEarlyResult: (v: EarlyResultView | null) => {
      cards.push(v);
    },
  };
  const run = (effects: EvolutionEffect[]) =>
    createEvolutionEffects(host)(effects, { state } as unknown as LoopStep);
  return { host, notes, windows, inputs, banner, cards, order, run };
}

describe("createEvolutionEffects", () => {
  it("live trialStarted plays Mitosis, opens both versions, places them and shows the banner", async () => {
    const s = setup();
    await s.run([{ kind: "trialStarted", trial: trial("live"), fromVersion: 1, toVersion: 2 }]);
    expect(s.banner).toEqual(["Show the total first."]);
    expect(s.order).toEqual(["mitosis"]);
    expect(s.windows).toEqual([
      { type: "open", id: "spending-v1", kind: "app" },
      { type: "open", id: "spending-v2", kind: "app" },
      { type: "sideBySide", a: "spending-v1", b: "spending-v2" },
    ]);
    expect(s.notes).toHaveLength(0);
  });

  it("background trialStarted posts the dividing notification whose Undo stops the trial", async () => {
    const s = setup();
    await s.run([{ kind: "trialStarted", trial: trial("pilot"), fromVersion: 1, toVersion: 2 }]);
    expect(s.notes[0]?.title).toBe("v1 is dividing into v2");
    expect(s.notes[0]?.reason).toBe("One mutation: Show the total first.");
    s.notes[0]?.undo?.();
    expect(s.inputs).toEqual([{ kind: "stopTrial", species: "spending", at: AT }]);
  });

  it("turnChanged focuses the Turn window", async () => {
    const s = setup();
    await s.run([{ kind: "turnChanged", species: "spending", genomeId: "spending-v2" }]);
    expect(s.windows).toEqual([{ type: "focus", id: "spending-v2" }]);
  });

  it("live selected shows the card, sinks the fossil's window, and Undo reopens it", async () => {
    const s = setup();
    await s.run([{ kind: "selected", selection: selection("live"), token }]);
    expect(s.banner).toEqual([null]);
    expect(s.cards[0]?.versions).toEqual({ incumbent: 1, candidate: 2 });
    expect(s.order).toEqual(["extinct:spending-v1"]);
    expect(s.windows).toEqual([{ type: "close", id: "spending-v1" }]);
    s.cards[0]?.onUndo();
    expect(s.inputs).toEqual([{ kind: "undoSelection", selectionId: "s1", at: AT }]);
    expect(s.windows.at(-1)).toEqual({ type: "open", id: "spending-v1", kind: "app" });
    expect(s.cards.at(-1)).toBeNull();
  });

  it("background selected posts the Selection notification with Undo", async () => {
    const s = setup();
    await s.run([{ kind: "selected", selection: selection("pilot"), token }]);
    expect(s.notes[0]?.title).toBe("v2 survived");
    expect(s.notes[0]?.reason).toBe("This version survived: 2 steps instead of 5.");
    expect(s.cards).toHaveLength(0);
    s.notes[0]?.undo?.();
    expect(s.inputs[0]).toMatchObject({ kind: "undoSelection", selectionId: "s1" });
  });

  it("extinct closes every window of the species and posts a notification whose Undo revives", async () => {
    const s = setup();
    await s.run([{ kind: "extinct", species: "spending", formerIncumbentId: "spending-v1", days: 9, token }]);
    expect(s.order.sort()).toEqual(["extinct:spending-v1", "extinct:spending-v2"]);
    expect(s.notes[0]?.title).toBe("Spending v1 went extinct");
    s.notes[0]?.undo?.();
    expect(s.inputs).toEqual([{ kind: "revive", genomeId: "spending-v1", at: AT }]);
  });

  it("revived posts a notification whose Undo restores the token", async () => {
    const s = setup();
    await s.run([{ kind: "revived", genomeId: "spending-v2", token }]);
    expect(s.notes[0]?.title).toBe("v2 is back");
    s.notes[0]?.undo?.();
    expect(s.inputs).toEqual([{ kind: "restore", token }]);
  });

  it("mutationDiscarded posts the outcome's title and reason, and cache_only names the demo apps", async () => {
    const s = setup();
    await s.run([
      { kind: "mutationDiscarded", species: "spending", mode: "live", reason: "touches-lock" },
      { kind: "mutationDiscarded", species: "spending", mode: "live", reason: "cache_only" },
    ]);
    expect(s.notes[0]?.title).toBe(t("evolution.no-mutation.title"));
    expect(s.notes[1]?.title).toBe(t("evolution.error.cache-only.title"));
    expect(s.notes[1]?.reason).toContain("demo apps");
  });
});
