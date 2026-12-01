import { describe, expect, it } from "vitest";
import enCatalog from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import type { AppGenome } from "../../core/genome/schema";
import type { EvolutionState, Specimen } from "../../core/evolution/types";
import { buildLabModel } from "./lab-model";

const t = createTranslator(enCatalog as Record<string, string>);

function genome(version: number, gen: number, parents: string[]): AppGenome {
  return {
    format: 1,
    id: `spending-v${version}`,
    species: "spending",
    gen,
    parents,
    born: "2026-11-24T09:12:00.000Z",
    request: "Track what I spend",
    purpose: "Log",
    environments: ["any"],
    blocks: [{ id: "log", type: "text", props: { template: "hi" } }],
    locked: [],
    hypothesis: null,
  } as AppGenome;
}

function specimen(version: number, gen: number, parents: string[], status: Specimen["status"], diedAt?: string): Specimen {
  return {
    id: `spending-v${version}`,
    species: "spending",
    genome: genome(version, gen, parents),
    status,
    number: version,
    version,
    nickname: `Nick${version}`,
    enteredAt: "2026-11-24T09:12:00.000Z",
    incumbentSince: null,
    askFrom: null,
    askAfter: 0,
    ...(diedAt ? { diedAt } : {}),
  };
}

const state: EvolutionState = {
  specimens: [
    specimen(1, 1, [], "fossil", "2026-11-25T10:00:00.000Z"),
    specimen(2, 2, ["spending-v1"], "alive"),
    specimen(3, 2, ["spending-v1"], "fossil", "2026-11-26T10:00:00.000Z"),
    specimen(4, 3, ["spending-v2", "spending-v3"], "alive"),
  ],
  tasks: [],
  openTasks: {},
  selections: [],
  pilotMode: false,
  nextSpecimenNumber: 5,
  lastClosed: {},
  pendingAsk: {},
};

describe("buildLabModel", () => {
  const model = buildLabModel(state, {
    species: "spending",
    installedOrder: ["a", "b", "c", "spending"],
    t,
    now: new Date("2026-11-27T00:00:00Z"),
    selectedId: "spending-v4",
  });

  it("labels the plate with a Roman numeral and counts the family", () => {
    expect(model.plate).toBe("PLATE IV · THE SPENDING FAMILY");
    expect(model.counts).toBe("2 alive · 2 fossils · 0 unborn");
  });

  it("lays out columns by gen and rows by number, with two-parent edges", () => {
    const byId = Object.fromEntries(model.tree.nodes.map((n) => [n.id, n]));
    expect(byId["spending-v3"]).toMatchObject({ column: 1, row: 1, title: "v3 · Nick3" });
    expect(byId["spending-v4"]?.column).toBe(2);
    expect(model.tree.edges.filter((e) => e.to === "spending-v4")).toHaveLength(2);
    expect(byId["spending-v2"]?.line).toBe("Gen 2 · Alive · 0 steps");
  });

  it("builds the card and the fossil record newest death first", () => {
    expect(model.card?.badge).toBe("ALIVE · DOMINANT");
    expect(model.card?.rows[1]?.value).toBe("v2 · Nick2, v3 · Nick3");
    expect(model.fossils.map((f) => f.id)).toEqual(["spending-v3", "spending-v1"]);
    expect(model.dividing).toBeNull();
    expect(model.families).toEqual([{ species: "spending", title: "Spending" }]);
  });
});

describe("buildLabModel: Why it survived", () => {
  const summary = (steps: number, seconds: number, abandon: number) => ({
    taskCount: 3,
    medianSeconds: seconds,
    medianSteps: steps,
    abandonRate: abandon,
    undoRate: 0,
    reopenRate: 0,
    searchRate: 0,
  });
  const withSelection: EvolutionState = {
    ...state,
    selections: [
      {
        id: "sel-1",
        species: "spending",
        mode: "live",
        at: "2026-11-26T10:00:00.000Z",
        incumbentId: "spending-v3",
        candidateId: "spending-v2",
        survivorId: "spending-v2",
        fossilId: "spending-v3",
        incumbentSummary: summary(5, 12, 0.5),
        candidateSummary: summary(2, 6, 0),
        fitnessMode: "focused",
        reason: { metric: "steps", survivor: 2, other: 5 },
        sentence: "This version survived: 2 taps instead of 5.",
      },
    ],
  };
  const model = buildLabModel(withSelection, {
    species: "spending",
    installedOrder: ["spending"],
    t,
    now: new Date("2026-11-27T00:00:00Z"),
    selectedId: "spending-v2",
  });

  it("shows the Survival_Sentence and before/after rows for the survivor", () => {
    const survived = model.card?.survived;
    expect(survived?.label).toBe("Why it survived");
    expect(survived?.sentence).toBe("This version survived: 2 taps instead of 5.");
    expect(survived?.changes[0]).toEqual({ label: "Steps to finish", before: "5", after: "2" });
    expect(survived?.changes[2]).toEqual({ label: "Left halfway", before: "50%", after: "0%" });
  });

  it("shows the stored sentence and no fitness numbers for a Forgotten_Selection", () => {
    const forgotten: EvolutionState = {
      ...state,
      selections: [
        {
          id: "sel-1",
          species: "spending",
          mode: "live",
          at: "2026-11-26T10:00:00.000Z",
          incumbentId: "spending-v3",
          candidateId: "spending-v2",
          survivorId: "spending-v2",
          fossilId: "spending-v3",
          fitnessMode: "focused",
          forgotten: true,
          reason: { metric: "steps" },
          sentence: "I forgot the numbers behind this one.",
        },
      ],
    };
    const m = buildLabModel(forgotten, {
      species: "spending",
      installedOrder: ["spending"],
      t,
      now: new Date("2026-11-27T00:00:00Z"),
      selectedId: "spending-v2",
    });
    expect(m.card?.survived).toMatchObject({
      sentence: "I forgot the numbers behind this one.",
      fitness: "",
      changes: [],
    });
  });

  it("has no survived block for a specimen that never won a Selection", () => {
    const other = buildLabModel(withSelection, {
      species: "spending",
      installedOrder: ["spending"],
      t,
      now: new Date("2026-11-27T00:00:00Z"),
      selectedId: "spending-v4",
    });
    expect(other.card?.survived).toBeNull();
  });
});
