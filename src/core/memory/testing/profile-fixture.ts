import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import en from "../../../i18n/en.json";
import { createTranslator } from "../../../i18n/translate";
import spendingRaw from "../../../demo/genomes/spending-v1.json";
import { toEnvironmentRecord } from "../../environments/records";
import type { EnvironmentState } from "../../environments/types";
import type { StoreRecord } from "../../store";
import { VisualGenomeSchema, type VisualGenome } from "../../visual/schema";
import type { MemoryOptions, ProfileRecords } from "../types";

/** One fixed Profile for the example tests of facts, deletions and edits. */

const rec = (value: Record<string, unknown>): StoreRecord => value as StoreRecord;

function readVisual(file: string): VisualGenome {
  // Resolved from the project root so it also works under jsdom, where `import.meta.url` is not a file URL.
  const path = resolve(process.cwd(), "genomes/visual", file);
  return VisualGenomeSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}

export const ARCILLA = readVisual("arcilla-viva.json");
export const DUSK = readVisual("dusk.json");
export const LIBRARY = readVisual("library.json");

export const NOW = new Date("2026-11-25T12:00:00.000Z");

export const OPTIONS: MemoryOptions = {
  now: NOW,
  timeZone: "UTC",
  shipped: [ARCILLA, DUSK, LIBRARY],
  t: createTranslator(en as Record<string, string>),
};

function born(id: string, name: string, gen: number, parent: string): VisualGenome {
  return { ...structuredClone(ARCILLA), id, name, gen, parents: [parent], locked: [] };
}

export const NIGHT_1 = born("visual-night-1", "Night one", 3, DUSK.id);
export const NIGHT_2 = born("visual-night-2", "Night two", 4, NIGHT_1.id);

const environmentState: EnvironmentState = {
  current: "everyday",
  since: "2026-11-25T08:00:00.000Z",
  pin: null,
  hold: null,
  homeLook: { generationId: DUSK.id, setAt: "2026-11-24T23:00:00.000Z", by: "look-change" },
  lookHabits: { study: { generationId: LIBRARY.id, setAt: "2026-11-24T15:00:00.000Z", by: "edit" } },
  appRules: { spending: { environment: "morning", setAt: "2026-11-24T07:00:00.000Z" } },
};

const use = (env: string, day: string, species: string, count: number) =>
  rec({ id: `use:${env}:${day}:${species}`, species, environment: env, day, count, lastAt: `${day}T08:30:00.000Z` });

const summary = (medianSeconds: number) => ({
  taskCount: 20,
  medianSeconds,
  medianSteps: 3,
  abandonRate: 0,
  undoRate: 0,
  reopenRate: 0,
  searchRate: 0,
});

const SPENDING_V1 = spendingRaw as unknown as Record<string, unknown>;
const SPENDING_V2 = {
  ...SPENDING_V1,
  id: "spending-v2",
  gen: 2,
  parents: ["spending-v1"],
  hypothesis: "Showing the total first answers the question in one glance.",
};

const specimen = (genome: Record<string, unknown>, fields: Record<string, unknown>) =>
  rec({
    id: genome["id"],
    kind: "specimen",
    species: "spending",
    genome,
    askFrom: null,
    askAfter: 0,
    enteredAt: "2026-11-23T08:00:00.000Z",
    ...fields,
  });

const task = (id: string, startedAt: string) =>
  rec({
    id,
    genomeId: "spending-v2",
    species: "spending",
    startedAt,
    durationMs: 10_000,
    steps: 2,
    outcome: "finished",
    undos: 0,
    reopened: false,
    searched: false,
    trialId: null,
  });

const signal = (id: string, at: string) => rec({ id, at, groundLuminanceDelta: -0.1, scaleDelta: 0 });

export function buildProfile(): ProfileRecords {
  return {
    environment: [toEnvironmentRecord(environmentState)],
    "environment-use": [
      use("morning", "2026-11-22", "workout", 1),
      use("morning", "2026-11-23", "workout", 1),
      use("morning", "2026-11-24", "workout", 1),
      use("night", "2026-11-23", "spending", 2),
      use("night", "2026-11-24", "spending", 2),
    ],
    visuals: [
      rec({
        id: `gen:${NIGHT_1.id}`,
        kind: "born",
        genome: NIGHT_1,
        origin: "evolved",
        status: "fossil",
        enteredAt: "2026-11-24T23:00:00.000Z",
        replacedAt: "2026-11-25T09:00:00.000Z",
        cause: { byName: "Night two", byGen: 4 },
      }),
      rec({
        id: `gen:${NIGHT_2.id}`,
        kind: "born",
        genome: NIGHT_2,
        origin: "edited",
        status: "current",
        enteredAt: "2026-11-25T09:00:00.000Z",
      }),
      rec({
        id: "proposal:night-dimming@2026-11-24T23:00:00.000Z",
        kind: "proposal",
        pattern: "night-dimming",
        at: "2026-11-24T23:00:00.000Z",
        signalIds: ["sig-1", "sig-2", "sig-3"],
        generationId: NIGHT_1.id,
      }),
    ],
    "look-signals": [
      signal("sig-1", "2026-11-24T22:00:00.000Z"),
      signal("sig-2", "2026-11-23T22:00:00.000Z"),
      signal("sig-3", "2026-11-22T22:00:00.000Z"),
    ],
    specimens: [
      specimen(SPENDING_V1, {
        status: "fossil",
        number: 1,
        version: 1,
        nickname: "First",
        incumbentSince: "2026-11-23T08:00:00.000Z",
        diedAt: "2026-11-24T10:00:00.000Z",
        cause: { kind: "lost", sentence: "Lost to v2: 2 taps instead of 5." },
      }),
      specimen(SPENDING_V2, {
        status: "alive",
        number: 2,
        version: 2,
        nickname: "Second",
        incumbentSince: "2026-11-24T10:00:00.000Z",
      }),
    ],
    tasks: [
      task("task-1", "2026-11-24T11:00:00.000Z"),
      task("task-2", "2026-11-24T12:00:00.000Z"),
      task("task-3", "2026-11-25T09:00:00.000Z"),
    ],
    selections: [
      rec({
        id: "sel-1",
        species: "spending",
        mode: "real-use",
        at: "2026-11-24T10:00:00.000Z",
        incumbentId: "spending-v1",
        candidateId: "spending-v2",
        survivorId: "spending-v2",
        fossilId: "spending-v1",
        incumbentSummary: summary(20),
        candidateSummary: summary(10),
        fitnessMode: "focused",
        reason: { metric: "steps", survivor: 2, other: 5 },
        sentence: "This version survived: 2 taps instead of 5.",
      }),
    ],
  };
}
