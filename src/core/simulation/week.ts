import { toEnvironmentRecord } from "../environments/records";
import { toRecords } from "../evolution/records";
import type { AppGenome } from "../genome/schema";
import type { StoreRecord } from "../store/types";
import { toVisualRecords } from "../visual/visual-records";
import type { SimulationConfig } from "./config";
import type { SimulatedWeek, SimulationResult, WeekEvent } from "./types";
import { simulatedWeekId } from "./week-schema";

export { simulatedWeekId };

const clean = (value: object): StoreRecord => JSON.parse(JSON.stringify(value)) as StoreRecord;

/**
 * Turns a finished run into the Simulated_Week: the final records, the Week_Events (one per
 * outcome, with the catalog key and values the engine's host uses) and the content id
 * (Requirements 9.1 to 9.4).
 */
export function buildSimulatedWeek(result: SimulationResult): SimulatedWeek {
  const evolution = toRecords(result.evolution);
  const events: WeekEvent[] = result.outcomes
    .map((outcome, index) => ({ outcome, index }))
    // Stable sort: equal instants keep engine order.
    .sort((a, b) => (a.outcome.at < b.outcome.at ? -1 : a.outcome.at > b.outcome.at ? 1 : a.index - b.index))
    .map(({ outcome }) => ({ ...outcome, ids: [...outcome.ids], values: { ...outcome.values } }));

  const withoutId: Omit<SimulatedWeek, "id"> = {
    seed: result.seed,
    timeZone: result.config.timeZone,
    start: result.start,
    end: result.end,
    records: {
      specimens: [...evolution.specimens],
      tasks: [...evolution.tasks],
      selections: [...evolution.selections],
      visuals: toVisualRecords(result.visual, result.visual.generations.filter((g) => g.shipped).map((g) => g.genome)),
      lookSignals: result.lookSignals.map((s) => clean(s)),
      environment: toEnvironmentRecord(result.environment),
      environmentUse: result.uses.map((u) =>
        clean({ id: `use:${u.environment}:${u.day}:${u.species}`, ...u }),
      ),
    },
    events,
  };
  return { id: simulatedWeekId(withoutId), ...withoutId };
}

const str = (record: StoreRecord, field: string): unknown => (record as Record<string, unknown>)[field];

/** Names of the Week_Minimums the week does not meet; empty when it is good (Requirement 9.3). */
export function weekMinimumsMet(week: SimulatedWeek, min: SimulationConfig["minimums"]): string[] {
  const { records, events } = week;
  const wins = records.selections.filter((s) => str(s, "survivorId") === str(s, "candidateId")).length;
  const fossilsWithCause = records.specimens.filter(
    (s) => (str(s, "status") === "fossil" || str(s, "status") === "extinct") && str(s, "cause") !== undefined,
  ).length;
  const evolved = records.visuals.filter((v) => str(v, "kind") === "born" && str(v, "origin") === "evolved").length;
  const switchesTo = (id: string): number =>
    events.filter((e) => e.kind === "environment" && e.values.to === id).length;

  const counts: Record<keyof SimulationConfig["minimums"], number> = {
    selections: records.selections.length,
    candidateWins: wins,
    fossilsWithCause,
    extinctions: events.filter((e) => e.kind === "extinction").length,
    evolvedVisualGenerations: evolved,
    morningSwitches: switchesTo("morning"),
    nightSwitches: switchesTo("night"),
  };
  return (Object.keys(counts) as (keyof typeof counts)[]).filter((name) => counts[name] < min[name]);
}

/** The Incumbent genome of each living species at the end of the week (Requirement 11.1). */
export function weekIncumbents(week: SimulatedWeek): AppGenome[] {
  return week.records.specimens
    .filter((s) => str(s, "kind") === "specimen" && str(s, "status") === "alive")
    .map((s) => str(s, "genome") as AppGenome);
}
