import type { EnvironmentConfig } from "../environments/config";
import type { EnvironmentId } from "../environments/types";
import type { FitnessSummary, Translate } from "../evolution/types";
import type { StoreRecord } from "../store";
import type { LookPattern } from "../visual/look-detector";
import type { VisualGenome } from "../visual/schema";

/** The Collections the Memory module reads and rewrites. */
export const MEMORY_COLLECTIONS = [
  "environment",
  "environment-use",
  "visuals",
  "look-signals",
  "specimens",
  "tasks",
  "selections",
] as const;
export type MemoryCollection = (typeof MEMORY_COLLECTIONS)[number];
export type ProfileRecords = Readonly<Record<MemoryCollection, readonly StoreRecord[]>>;

/** A stored thing. `part` names an entry inside a record (an App_Rule, a Look_Habit, a Selection's numbers). */
export interface RecordRef {
  collection: MemoryCollection;
  id: string;
  part?: string;
}

export type FactKind = "app-habit" | "look-habit" | "look-signal" | "look-proposal" | "fitness-pattern";
export type FactSource = "learned" | "set-by-you" | "you-changed-look" | "i-changed-look" | "from-use-of-app";

export type FactSubject =
  | {
      kind: "app-habit";
      species: string;
      environment: "morning" | "study" | "night" | "none";
      rule: boolean;
      tasks: number;
    }
  | { kind: "look-habit"; slot: "home" | "study" | "night"; generationId: string; generationName: string | null }
  | { kind: "look-signal"; at: string; dimmed: boolean; enlarged: boolean }
  | {
      kind: "look-proposal";
      pattern: LookPattern;
      signals: number;
      generationId: string | null;
      generationName: string | null;
    }
  | { kind: "fitness-pattern"; species: string; summary: FitnessSummary };

export type DerivedItem =
  | { kind: "featured-place"; species: string; environment: EnvironmentId } // computed, never stored
  | { kind: "future-wears"; slot: "home" | "study" | "night" } // computed, never stored
  | { kind: "look-proposal"; ref: RecordRef }
  | { kind: "generation"; ref: RecordRef; name: string }
  | { kind: "selection-numbers"; ref: RecordRef }
  | { kind: "cause-numbers"; ref: RecordRef }
  | { kind: "trial-counts"; trialId: string; refs: RecordRef[] };

export interface LearnedFact {
  id: string;
  kind: FactKind;
  source: FactSource;
  /** The instant of the newest Evidence. */
  date: string;
  subject: FactSubject;
  evidence: RecordRef[];
  derived: DerivedItem[];
}

export interface RecordPlan {
  /** Whole records (no `part`). */
  removes: readonly RecordRef[];
  puts: readonly { collection: MemoryCollection; record: StoreRecord }[];
}

export interface MemoryOptions {
  now: Date;
  timeZone: string;
  shipped: readonly VisualGenome[];
  t: Translate;
  config?: EnvironmentConfig;
}

export type FactEdit =
  | { kind: "app-habit"; environment: "morning" | "study" | "night" | "none" }
  | { kind: "look-habit"; generationId: string };
