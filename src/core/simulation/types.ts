import type { EnvironmentState } from "../environments/types";
import type { EnvironmentUse } from "../environments/featured";
import type { EvolutionState, MutationSource, Translate } from "../evolution/types";
import type { AppGenome } from "../genome/schema";
import type { CollectionSchema } from "../store";
import type { StoreRecord } from "../store/types";
import type { Clock } from "../time/clock";
import type { LookSignal } from "../visual/look-signal";
import type { VisualLineage } from "../visual/lineage";
import type { VisualGenome } from "../visual/schema";
import type { SimulationConfig } from "./config";

export type { SimulationConfig };

/** What the Simulated_User did to a Task beyond finishing it: the regret signals (Requirement 8.6). */
export interface RegretDraw {
  undo: boolean;
  search: boolean;
  reopen: boolean;
}

/** One dated thing of the week with its I18n_Catalog key and values (Requirement 9.2). */
export interface WeekEvent {
  /** ISO instant. */
  at: string;
  kind: "mutation" | "selection" | "extinction" | "visual" | "environment";
  /** Genome ids, generation ids or species the event concerns. */
  ids: string[];
  /** I18n_Catalog key of its Week_Sentence. */
  key: string;
  values: Record<string, string | number>;
}

/** What an engine decided during the run, in engine order; `buildSimulatedWeek` turns each into a WeekEvent. */
export type Outcome = WeekEvent;

export interface SimulatedWeek {
  /** Simulated_Week_Id: a hash of the content. */
  id: string;
  seed: number;
  timeZone: string;
  start: string;
  end: string;
  /** The final demo-Profile records the Simulation produced. */
  records: {
    specimens: StoreRecord[];
    tasks: StoreRecord[];
    selections: StoreRecord[];
    visuals: StoreRecord[];
    lookSignals: StoreRecord[];
    environment: StoreRecord;
    environmentUse: StoreRecord[];
  };
  /** In time order. */
  events: WeekEvent[];
}

export interface SimulationDeps {
  /** Defaults to SIMULATION_CONFIG. */
  config?: SimulationConfig;
  seed: number;
  /** DEMO_GENOMES. */
  demoGenomes: readonly AppGenome[];
  /** The Store_Schema the engine validates proposals against (DEMO_STORE_SCHEMA). */
  schema: readonly CollectionSchema[];
  /**
   * The Simulation_Mutation_Source, or a factory that receives the run's clock so the source
   * stamps Candidates with the simulated instant (its `clock` option).
   */
  source: MutationSource | ((clock: Clock) => MutationSource);
  /** SHIPPED_GENERATIONS. */
  shipped: readonly VisualGenome[];
  t: Translate;
}

export interface SimulationResult {
  evolution: EvolutionState;
  visual: VisualLineage;
  environment: EnvironmentState;
  uses: readonly EnvironmentUse[];
  /** The Look_Signals the hand edits left, in order. */
  lookSignals: readonly LookSignal[];
  /** Mutations, selections, extinctions, visuals and environment switches, in order. */
  outcomes: readonly Outcome[];
  config: SimulationConfig;
  seed: number;
  start: string;
  end: string;
}
