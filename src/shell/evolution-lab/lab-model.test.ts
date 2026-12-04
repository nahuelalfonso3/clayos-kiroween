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

describe("buildLabModel: es-419 dates", () => {
  it("formats the born date and the fossil death date in the given locale", () => {
    const model = buildLabModel(state, {
      species: "spending",
      installedOrder: ["spending"],
      t,
      locale: "es-419",
      now: new Date("2026-11-27T00:00:00Z"),
      selectedId: "spending-v4",
    });
    const format = (iso: string, locale: string) =>
      new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
    expect(model.card?.rows[0]?.value).toBe(format("2026-11-24T09:12:00.000Z", "es-419"));
    expect(model.card?.rows[0]?.value).not.toBe(format("2026-11-24T09:12:00.000Z", "en"));
    expect(model.fossils[0]?.diedAtLabel).toBe(format("2026-11-26T10:00:00.000Z", "es-419"));
    expect(model.fossils[0]?.diedAtLabel).toMatch(/nov/i);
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

describe("buildLabModel: a Hybrid's Family", () => {
  const hybridGenome = (): AppGenome =>
    ({ ...genome(1, 3, ["spending-v1", "dev-news-v1"]), id: "mix-v1", species: "mix" }) as AppGenome;
  const hybrid: Specimen = {
    ...specimen(1, 3, [], "alive"),
    id: "mix-v1",
    species: "mix",
    nickname: "Chimera",
    genome: hybridGenome(),
  };
  const parentA: Specimen = { ...specimen(1, 1, [], "alive"), id: "spending-v1", species: "spending" };
  const parentB: Specimen = {
    ...specimen(1, 2, [], "alive"),
    id: "dev-news-v1",
    species: "dev-news",
    genome: { ...genome(1, 2, []), id: "dev-news-v1", species: "dev-news" } as AppGenome,
  };
  const hybridState: EvolutionState = { ...state, specimens: [parentA, parentB, hybrid] };
  const model = buildLabModel(hybridState, {
    species: "mix",
    installedOrder: ["spending", "dev-news", "mix"],
    t,
    now: new Date("2026-11-27T00:00:00Z"),
    hybrids: [
      {
        genomeId: "mix-v1",
        reasonValues: { a: "Spending", b: "Dev News", aTypes: ["form", "text"], bTypes: ["cards"] },
      },
    ],
  });

  it("has two foreign parent nodes labeled with their own species, linked to the Hybrid", () => {
    const foreign = model.tree.nodes.filter((n) => n.foreign);
    expect(foreign.map((n) => n.foreign?.species).sort()).toEqual(["dev-news", "spending"]);
    expect(foreign.every((n) => n.column === 0)).toBe(true);
    expect(foreign.map((n) => n.foreign?.title).sort()).toEqual(["Dev News", "Spending"]);
    expect(model.tree.edges.filter((e) => e.to === "mix-v1").map((e) => e.from).sort()).toEqual([
      "dev-news-v1",
      "spending-v1",
    ]);
  });

  it("names both parents in the card and shows the reason", () => {
    expect(model.card?.parents).toBe("Parents: Spending v1 and Dev News v1");
    expect(model.card?.hybridReason).toBe(
      "Why this hybrid: It took the form and text from Spending, and the cards from Dev News.",
    );
  });
});
