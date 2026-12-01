import type { AppGenome } from "../genome/schema";
import type { CollectionSchema } from "../store";
import type { Clock } from "../time/clock";
import type { Random } from "../time/random";
import type { FitnessConfig } from "./fitness-config";
import type { MutationProposal } from "./proposal";

/**
 * Types of the Evolution_Engine, as typed in the clayos-evolution design.
 * Pure types: no runtime code, no imports outside `src/core/`.
 */

/** `(key, values?) => string`; structurally compatible with the shell's translator, so the core never imports it. */
export type Translate = (key: string, values?: Record<string, string | number>) => string;

/** Focused counts time; Free ignores duration and measures effort only. */
export type FitnessMode = "focused" | "free";

export interface FitnessSummary {
  taskCount: number;
  medianSeconds: number;
  medianSteps: number;
  abandonRate: number;
  undoRate: number;
  reopenRate: number;
  searchRate: number;
}

export type SpecimenStatus = "alive" | "on trial" | "fossil" | "extinct";
export type TrialMode = "real-use" | "pilot" | "live" | "compressed";

export interface Trial {
  id: string;
  mode: TrialMode;
  incumbentId: string;
  candidateId: string;
  startedAt: string;
  hypothesis: string;
}

export type CauseOfDeath =
  | { kind: "lost"; sentence: string } // lost a Selection
  | { kind: "stopped"; sentence: string } // "Stop the mutation" or the Undo of a background Trial
  | { kind: "replaced"; by: string; sentence: string } // a Revival replaced it
  | { kind: "extinct"; days: number; sentence: string };

export interface Specimen {
  /** Equals `genome.id`. */
  id: string;
  species: string;
  /** Locked-list edits rewrite this field in place. */
  genome: AppGenome;
  status: SpecimenStatus;
  /** Specimen_Number, shown "Nº 0042"; never reused. */
  number: number;
  /** Version_Number. */
  version: number;
  /** At most 24 characters. */
  nickname: string;
  /** ISO; extinction counts from here or from the last Task. */
  enteredAt: string;
  /** Set when it becomes alive. */
  incumbentSince: string | null;
  /** Background-ask counting starts here. */
  askFrom: string | null;
  /** Ended Tasks since `askFrom` before the next ask. */
  askAfter: number;
  /** On the Candidate while it is on trial. */
  trial?: Trial;
  /** Fossils and extinct specimens only. */
  cause?: CauseOfDeath;
  /**
   * Lifecycle of `diedAt`: the instant the specimen stopped being the living
   * version. It is set at every transition of a living version to `fossil` or
   * `extinct` (revert, replaced by a Revival, extinction, lost Selection) and it
   * ends the survivor's Time_Recovered credit interval. It is cleared (or
   * restored to its previous value) when the specimen becomes `alive` again
   * through `revive`, `restore(token)` or Selection Undo.
   */
  diedAt?: string;
}

export interface TaskRecord {
  id: string;
  genomeId: string;
  species: string;
  startedAt: string;
  durationMs: number;
  steps: number;
  outcome: "finished" | "abandoned";
  undos: number;
  reopened: boolean;
  searched: boolean;
  trialId: string | null;
}

export interface OpenTask {
  genomeId: string;
  species: string;
  startedAt: string;
  lastEventAt: string;
  steps: number;
  undos: number;
  searched: boolean;
  trialId: string | null;
}

export type SelectionMetric = "steps" | "time" | "abandoned" | "regret" | "similar-steps" | "similar-abandoned" | "similar-regret" | "kept" | "untested" | "too-few";

export interface Selection {
  id: string;
  species: string;
  mode: TrialMode;
  at: string;
  incumbentId: string;
  candidateId: string;
  survivorId: string;
  fossilId: string;
  incumbentSummary: FitnessSummary;
  candidateSummary: FitnessSummary;
  /** The mode that decided the Selection; "focused" unless a caller passes free. */
  fitnessMode: FitnessMode;
  reason: { metric: SelectionMetric; survivor: number; other: number };
  /** The Survival_Sentence. */
  sentence: string;
}

/**
 * A Selection whose Fitness_Summaries and numbers were deleted from the
 * Memory_Window. It keeps who survived and a one-line sentence, nothing else.
 */
export interface ForgottenSelection {
  id: string;
  species: string;
  mode: TrialMode;
  at: string;
  incumbentId: string;
  candidateId: string;
  survivorId: string;
  fossilId: string;
  fitnessMode: FitnessMode;
  forgotten: true;
  reason: { metric: SelectionMetric };
  /** t("memory.forgotten.selection") */
  sentence: string;
}

export type SelectionEntry = Selection | ForgottenSelection;

export function isForgotten(s: SelectionEntry): s is ForgottenSelection {
  return "forgotten" in s && s.forgotten === true;
}

export interface EvolutionState {
  specimens: readonly Specimen[];
  tasks: readonly TaskRecord[];
  /** By genome id; memory only. */
  openTasks: Readonly<Record<string, OpenTask>>;
  selections: readonly SelectionEntry[];
  pilotMode: boolean;
  nextSpecimenNumber: number;
  /** By species; memory only. */
  lastClosed: Readonly<Record<string, { genomeId: string; at: string }>>;
  /** By species; memory only. */
  pendingAsk: Readonly<Record<string, TrialMode>>;
}

export type DiscardReason =
  | "unknown-block"
  | "bad-position"
  | "custom-type"
  | "block-count"
  | "duplicate-id"
  | "no-change"
  | "invalid-genome"
  | "not-bindable"
  | "lost-binding"
  | "touches-lock";

/** Why no proposal came back. */
export type NoProposalWhy = "none" | "failed" | "cache_only" | "daily_cap_reached" | "rate_limited" | "error";

export type MutationOrigin = "model" | "fallback-model" | "cache";

/**
 * What `restore` needs to put things back: each affected Specimen's status,
 * cause and `diedAt` before the change, and the Trial that ended, if any.
 */
export interface UndoToken {
  specimens: readonly {
    id: string;
    status: SpecimenStatus;
    cause?: CauseOfDeath;
    diedAt?: string;
    trial?: Trial;
    incumbentSince?: string | null;
    askFrom?: string | null;
    askAfter?: number;
  }[];
  endedTrial?: Trial;
}

export type KitInputType = "taskStarted" | "step" | "taskFinished" | "abandoned" | "undo" | "search";

export type EvolutionInput =
  | { kind: "kit"; type: KitInputType; genomeId: string; at: Date }
  | { kind: "window"; action: "opened" | "closed"; genomeId: string; species: string; at: Date }
  | { kind: "tick"; at: Date }
  | { kind: "addNewborn"; genome: AppGenome; nickname: string; at: Date }
  | { kind: "removeNewborn"; genomeId: string }
  | { kind: "requestMutation"; species: string; mode: "live" }
  | {
      kind: "mutationAnswered";
      species: string;
      mode: TrialMode;
      proposal: MutationProposal | null;
      why?: NoProposalWhy;
    }
  | { kind: "stopTrial"; species: string; at: Date }
  | { kind: "revive"; genomeId: string; at: Date }
  | { kind: "revert"; species: string; at: Date }
  /**
   * Does nothing unless the Selection is the species' latest, no Trial is
   * running, the survivor is still `alive` and the loser is still a `fossil`
   * with a `lost` cause. When it applies it swaps statuses and causes back,
   * restores each version's previous `diedAt`, removes the Selection record and
   * resets the restored Incumbent's `askFrom` to the Undo instant and `askAfter`
   * to the mode's threshold.
   */
  | { kind: "undoSelection"; selectionId: string; at: Date }
  | { kind: "restore"; token: UndoToken }
  | { kind: "lockGene" | "unlockGene"; genomeId: string; path: string }
  | { kind: "setPilotMode"; on: boolean };

export type EvolutionEffect =
  | {
      kind: "askMutation";
      species: string;
      mode: TrialMode;
      incumbent: AppGenome;
      fitness: FitnessSummary;
      nextVersion: number;
    }
  | { kind: "trialStarted"; trial: Trial; fromVersion: number; toVersion: number }
  | { kind: "mutationDiscarded"; species: string; mode: TrialMode; reason: DiscardReason | NoProposalWhy }
  | { kind: "turnChanged"; species: string; genomeId: string }
  | { kind: "selected"; selection: Selection; token: UndoToken }
  | { kind: "extinct"; species: string; formerIncumbentId: string; days: number; token: UndoToken }
  | { kind: "revived"; genomeId: string; token: UndoToken }
  | { kind: "trialStopped"; species: string; candidateId: string };

export interface MutationSource {
  propose(input: {
    species: string;
    mode: TrialMode;
    incumbent: AppGenome;
    fitness: FitnessSummary;
    schema: readonly CollectionSchema[];
    nextVersion: number;
  }): Promise<
    | { proposal: MutationProposal; origin: MutationOrigin }
    | { proposal: null; why: NoProposalWhy }
  >;
}

export interface EngineContext {
  /** Stamping instants, idle and window checks. */
  clock: Clock;
  /** Record ids only. */
  random: Random;
  /** FITNESS_CONFIG unless a test injects another. */
  config: FitnessConfig;
  runMode: "interactive" | "compressed";
  /** "focused" by default; a later spec wires the user setting. */
  fitnessMode: FitnessMode;
  /** The mode in force for a species when its Selection is decided; wins over `fitnessMode`. */
  modeOf?: (species: string) => FitnessMode;
  /** Store_Schema, Internal_Collections excluded. */
  schema: readonly CollectionSchema[];
  /** For sentences. */
  t: Translate;
}
