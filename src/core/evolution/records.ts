import { z } from "zod";
import { AppGenomeSchema } from "../genome/schema";
import type { StoreRecord } from "../store";
import { createEvolutionState } from "./engine";
import type { EvolutionState, SelectionEntry, Specimen, TaskRecord } from "./types";

/**
 * Store records of the Evolution_Engine (design, "Store records").
 *
 * `specimens` holds one record per Specimen plus one reserved meta record, so the
 * Internal_Collections stay at five. Open Tasks, `lastClosed` and `pendingAsk` are
 * memory only and never written.
 */

export const META_ID = "evolution-meta";

export const EVOLUTION_COLLECTIONS = ["specimens", "tasks", "selections"] as const;
export type EvolutionCollection = (typeof EVOLUTION_COLLECTIONS)[number];

const Iso = z.string().min(1);
const Count = z.number().finite();

const TrialSchema = z.strictObject({
  id: z.string(),
  mode: z.enum(["real-use", "pilot", "live", "compressed"]),
  incumbentId: z.string(),
  candidateId: z.string(),
  startedAt: Iso,
  hypothesis: z.string(),
});

const CauseSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("lost"), sentence: z.string() }),
  z.strictObject({ kind: z.literal("stopped"), sentence: z.string() }),
  z.strictObject({ kind: z.literal("replaced"), by: z.string(), sentence: z.string() }),
  z.strictObject({ kind: z.literal("extinct"), days: Count, sentence: z.string() }),
]);

const SpecimenRecordSchema = z.strictObject({
  id: z.string().min(1),
  kind: z.literal("specimen"),
  species: z.string(),
  genome: AppGenomeSchema,
  status: z.enum(["alive", "on trial", "fossil", "extinct"]),
  number: z.int(),
  version: z.int(),
  nickname: z.string(),
  enteredAt: Iso,
  incumbentSince: z.string().nullable(),
  askFrom: z.string().nullable(),
  askAfter: Count,
  trial: TrialSchema.exactOptional(),
  cause: CauseSchema.exactOptional(),
  diedAt: Iso.exactOptional(),
});

const MetaRecordSchema = z.strictObject({
  id: z.literal(META_ID),
  kind: z.literal("meta"),
  pilotMode: z.boolean(),
  nextSpecimenNumber: z.int().min(1),
});

export const SpecimensRecordSchema = z.discriminatedUnion("kind", [SpecimenRecordSchema, MetaRecordSchema]);

const SummarySchema = z.strictObject({
  taskCount: Count,
  medianSeconds: Count,
  medianSteps: Count,
  abandonRate: Count,
  undoRate: Count,
  reopenRate: Count,
  searchRate: Count,
});

export const TaskRecordSchema = z.strictObject({
  id: z.string().min(1),
  genomeId: z.string(),
  species: z.string(),
  startedAt: Iso,
  durationMs: Count,
  steps: Count,
  outcome: z.enum(["finished", "abandoned"]),
  undos: Count,
  reopened: z.boolean(),
  searched: z.boolean(),
  trialId: z.string().nullable(),
});

const SelectionMetricSchema = z.enum(["steps", "time", "abandoned", "regret", "similar-steps", "similar-abandoned", "similar-regret", "kept", "untested", "too-few"]);

const DecidedSelectionRecordSchema = z.strictObject({
  id: z.string().min(1),
  species: z.string(),
  mode: z.enum(["real-use", "pilot", "live", "compressed"]),
  at: Iso,
  incumbentId: z.string(),
  candidateId: z.string(),
  survivorId: z.string(),
  fossilId: z.string(),
  incumbentSummary: SummarySchema,
  candidateSummary: SummarySchema,
  fitnessMode: z.enum(["focused", "free"]),
  reason: z.strictObject({
    metric: SelectionMetricSchema,
    survivor: Count,
    other: Count,
  }),
  sentence: z.string(),
});

/** A Selection whose summaries and numbers were forgotten: no summaries, only the metric and a sentence. */
const ForgottenSelectionRecordSchema = z.strictObject({
  id: z.string().min(1),
  species: z.string(),
  mode: z.enum(["real-use", "pilot", "live", "compressed"]),
  at: Iso,
  incumbentId: z.string(),
  candidateId: z.string(),
  survivorId: z.string(),
  fossilId: z.string(),
  fitnessMode: z.enum(["focused", "free"]),
  forgotten: z.literal(true),
  reason: z.strictObject({ metric: SelectionMetricSchema }),
  sentence: z.string(),
});

export const SelectionRecordSchema = z.union([DecidedSelectionRecordSchema, ForgottenSelectionRecordSchema]);

export type EvolutionRecords = Readonly<Record<EvolutionCollection, readonly StoreRecord[]>>;

/** Puts and removes (record ids) per Collection. */
export interface RecordDiff {
  puts: Readonly<Record<EvolutionCollection, readonly StoreRecord[]>>;
  removes: Readonly<Record<EvolutionCollection, readonly string[]>>;
}

/** Drops `undefined` fields so the record is plain JSON. */
function clean<T extends object>(value: T): StoreRecord {
  return JSON.parse(JSON.stringify(value)) as StoreRecord;
}

function specimenRecord(s: Specimen): StoreRecord {
  return clean({ ...s, id: s.id, kind: "specimen" });
}

/** The persisted form of a state: Specimens, the meta record, Task_Records and Selections. */
export function toRecords(state: EvolutionState): EvolutionRecords {
  return {
    specimens: [
      ...state.specimens.map(specimenRecord),
      clean({
        id: META_ID,
        kind: "meta",
        pilotMode: state.pilotMode,
        nextSpecimenNumber: state.nextSpecimenNumber,
      }),
    ],
    tasks: state.tasks.map((t) => clean(t)),
    selections: state.selections.map((s) => clean(s)),
  };
}

/**
 * Rebuilds a state from stored Collections. A record that fails its strict schema
 * (or whose id disagrees with its genome id) is skipped, so one corrupt record never
 * blocks the Desktop. Specimens come back ordered by Specimen_Number and Selections
 * by instant; Task_Records keep their stored order.
 */
export function fromRecords(collections: Partial<Record<EvolutionCollection, readonly unknown[]>>): EvolutionState {
  const specimens: Specimen[] = [];
  const seen = new Set<string>();
  let meta: z.infer<typeof MetaRecordSchema> | null = null;

  for (const raw of collections.specimens ?? []) {
    const parsed = SpecimensRecordSchema.safeParse(raw);
    if (!parsed.success) continue;
    const rec = parsed.data;
    if (rec.kind === "meta") {
      meta = rec;
      continue;
    }
    if (rec.id !== rec.genome.id || seen.has(rec.id)) continue;
    seen.add(rec.id);
    const { kind: _kind, ...specimen } = rec;
    specimens.push(specimen as Specimen);
  }
  specimens.sort((a, b) => a.number - b.number);

  const tasks: TaskRecord[] = [];
  for (const raw of collections.tasks ?? []) {
    const parsed = TaskRecordSchema.safeParse(raw);
    if (parsed.success) tasks.push(parsed.data);
  }

  const selections: SelectionEntry[] = [];
  for (const raw of collections.selections ?? []) {
    const parsed = SelectionRecordSchema.safeParse(raw);
    if (parsed.success) selections.push(parsed.data);
  }
  selections.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));

  const highest = specimens.reduce((max, s) => Math.max(max, s.number), 0);
  return {
    ...createEvolutionState(),
    specimens,
    tasks,
    selections,
    pilotMode: meta?.pilotMode ?? false,
    nextSpecimenNumber: Math.max(meta?.nextSpecimenNumber ?? 1, highest + 1),
  };
}

/** Structural JSON equality that ignores key order. */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => sameJson(v, b[i]));
  }
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => k in b && sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** What to write to go from the records of `prev` to those of `next`: changed or new records, and removed ids. */
export function diffRecords(prev: EvolutionState, next: EvolutionState): RecordDiff {
  const before = toRecords(prev);
  const after = toRecords(next);
  const puts = { specimens: [], tasks: [], selections: [] } as Record<EvolutionCollection, StoreRecord[]>;
  const removes = { specimens: [], tasks: [], selections: [] } as Record<EvolutionCollection, string[]>;

  for (const name of EVOLUTION_COLLECTIONS) {
    const old = new Map(before[name].map((r) => [r.id, r]));
    const current = new Set<string>();
    for (const rec of after[name]) {
      current.add(rec.id);
      const prior = old.get(rec.id);
      if (prior === undefined || !sameJson(prior, rec)) puts[name].push(rec);
    }
    for (const id of old.keys()) if (!current.has(id)) removes[name].push(id);
  }
  return { puts, removes };
}
