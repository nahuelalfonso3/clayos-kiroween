import { describe, expect, it } from "vitest";
import spendingJson from "../../demo/genomes/spending-v1.json";
import { AppGenomeSchema } from "../genome/schema";
import { createEvolutionState } from "./engine";
import { diffRecords, fromRecords, META_ID, SelectionRecordSchema, toRecords } from "./records";
import type { EvolutionState, ForgottenSelection, Selection, Specimen, TaskRecord } from "./types";

const genome = AppGenomeSchema.parse(spendingJson);
const ISO = "2026-11-24T09:00:00.000Z";

const specimen = (over: Partial<Specimen> = {}): Specimen => ({
  id: genome.id,
  species: genome.species,
  genome,
  status: "alive",
  number: 1,
  version: 1,
  nickname: "Penny",
  enteredAt: ISO,
  incumbentSince: ISO,
  askFrom: ISO,
  askAfter: 20,
  ...over,
});

const task: TaskRecord = {
  id: "t1",
  genomeId: genome.id,
  species: genome.species,
  startedAt: ISO,
  durationMs: 4000,
  steps: 2,
  outcome: "finished",
  undos: 0,
  reopened: false,
  searched: false,
  trialId: null,
};

const summary = {
  taskCount: 3,
  medianSeconds: 4,
  medianSteps: 2,
  abandonRate: 0,
  undoRate: 0,
  reopenRate: 0,
  searchRate: 0,
};

const selection: Selection = {
  id: "s1",
  species: genome.species,
  mode: "live",
  at: ISO,
  incumbentId: genome.id,
  candidateId: "spending-v2",
  survivorId: genome.id,
  fossilId: "spending-v2",
  incumbentSummary: summary,
  candidateSummary: summary,
  fitnessMode: "focused",
  reason: { metric: "kept", survivor: 0, other: 0 },
  sentence: "This version stayed.",
};

const full = (): EvolutionState => ({
  ...createEvolutionState(),
  specimens: [specimen(), specimen({ id: "x", genome: { ...genome, id: "x" }, number: 2, status: "fossil", cause: { kind: "lost", sentence: "s" }, diedAt: ISO })],
  tasks: [task],
  selections: [selection],
  pilotMode: true,
  nextSpecimenNumber: 3,
});

const forgotten: ForgottenSelection = {
  id: "s2",
  species: genome.species,
  mode: "live",
  at: ISO,
  incumbentId: genome.id,
  candidateId: "spending-v2",
  survivorId: genome.id,
  fossilId: "spending-v2",
  fitnessMode: "focused",
  forgotten: true,
  reason: { metric: "kept" },
  sentence: "I forgot the numbers.",
};

describe("Forgotten_Selection records", () => {
  it("passes SelectionRecordSchema and round-trips", () => {
    expect(SelectionRecordSchema.safeParse(forgotten).success).toBe(true);
    const state: EvolutionState = { ...full(), selections: [selection, forgotten] };
    expect(fromRecords(toRecords(state)).selections).toEqual([selection, forgotten]);
  });

  it("rejects a decided record marked forgotten and a forgotten record with summaries", () => {
    expect(SelectionRecordSchema.safeParse({ ...selection, forgotten: true }).success).toBe(false);
    expect(
      SelectionRecordSchema.safeParse({ ...forgotten, incumbentSummary: summary, candidateSummary: summary }).success,
    ).toBe(false);
  });
});

describe("records", () => {
  it("round-trips the persistent part of a state", () => {
    const state = full();
    const back = fromRecords(toRecords(state));
    expect(back).toEqual(state);
  });

  it("round-trips a fixture holding every record kind", () => {
    const trial = {
      id: "tr1",
      mode: "live" as const,
      incumbentId: genome.id,
      candidateId: "spending-v2",
      startedAt: ISO,
      hypothesis: "Fewer taps.",
    };
    const state: EvolutionState = {
      ...createEvolutionState(),
      specimens: [
        specimen({ number: 1 }),
        specimen({ id: "spending-v2", genome: { ...genome, id: "spending-v2" }, number: 2, version: 2, status: "on trial", trial }),
        specimen({
          id: "spending-v3",
          genome: { ...genome, id: "spending-v3" },
          number: 3,
          version: 3,
          status: "extinct",
          cause: { kind: "extinct", days: 30, sentence: "Quiet." },
          diedAt: ISO,
        }),
        specimen({
          id: "spending-v4",
          genome: { ...genome, id: "spending-v4" },
          number: 4,
          version: 4,
          status: "fossil",
          cause: { kind: "replaced", by: genome.id, sentence: "Replaced." },
          diedAt: ISO,
        }),
      ],
      tasks: [task, { ...task, id: "t2", trialId: "tr1", outcome: "abandoned" }],
      selections: [selection],
      pilotMode: true,
      nextSpecimenNumber: 5,
    };
    expect(fromRecords(toRecords(state))).toEqual(state);
  });

  it("skips a corrupt record and keeps the valid ones", () => {
    const rec = toRecords(full());
    const back = fromRecords({ ...rec, specimens: [{ nonsense: true }, ...rec.specimens] });
    expect(back.specimens).toHaveLength(2);
  });

  it("lists only the changed records", () => {
    const prev = full();
    const next: EvolutionState = {
      ...prev,
      specimens: prev.specimens.map((s) => (s.id === "x" ? { ...s, nickname: "Renamed" } : s)),
    };
    const d = diffRecords(prev, next);
    expect(d.puts.specimens.map((r) => r.id)).toEqual(["x"]);
    expect(d.puts.tasks).toEqual([]);
    expect(d.puts.selections).toEqual([]);
    expect(d.removes).toEqual({ specimens: [], tasks: [], selections: [] });
  });

  it("keeps open tasks, lastClosed and pendingAsk out of the records", () => {
    const state: EvolutionState = {
      ...full(),
      openTasks: { a: { genomeId: "a", species: "s", startedAt: ISO, lastEventAt: ISO, steps: 0, undos: 0, searched: false, trialId: null } },
      lastClosed: { s: { genomeId: "a", at: ISO } },
      pendingAsk: { s: "live" },
    };
    const back = fromRecords(toRecords(state));
    expect(back.openTasks).toEqual({});
    expect(back.lastClosed).toEqual({});
    expect(back.pendingAsk).toEqual({});
    expect(toRecords(state).specimens.some((r) => r.id === META_ID)).toBe(true);
  });

  it("skips records that fail their schema", () => {
    const rec = toRecords(full());
    const back = fromRecords({
      specimens: [...rec.specimens, { id: "bad", kind: "specimen" }, { ...rec.specimens[0], extra: 1 }],
      tasks: [...rec.tasks, { id: "t2" }],
      selections: [...rec.selections, 42],
    });
    expect(back.specimens).toHaveLength(2);
    expect(back.tasks).toHaveLength(1);
    expect(back.selections).toHaveLength(1);
  });

  it("never lets the counter fall behind the highest Specimen_Number", () => {
    const rec = toRecords(full());
    const back = fromRecords({ ...rec, specimens: rec.specimens.filter((r) => r.id !== META_ID) });
    expect(back.nextSpecimenNumber).toBe(3);
    expect(back.pilotMode).toBe(false);
  });

  it("diffs puts and removes per collection", () => {
    const prev = full();
    expect(diffRecords(prev, prev)).toEqual({
      puts: { specimens: [], tasks: [], selections: [] },
      removes: { specimens: [], tasks: [], selections: [] },
    });
    const next: EvolutionState = {
      ...prev,
      specimens: [prev.specimens[0]!],
      tasks: [...prev.tasks, { ...task, id: "t2" }],
      selections: [],
      nextSpecimenNumber: 4,
    };
    const d = diffRecords(prev, next);
    expect(d.removes).toEqual({ specimens: ["x"], tasks: [], selections: ["s1"] });
    expect(d.puts.tasks.map((r) => r.id)).toEqual(["t2"]);
    expect(d.puts.specimens.map((r) => r.id)).toEqual([META_ID]);
  });
});
