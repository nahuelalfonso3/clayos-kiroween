import type { CollectionSchema, DataStore } from "../../core/store";
import { EXPENSES_COLLECTION } from "../../demo/store-schema";
import { APPS_COLLECTION, UNBORN_COLLECTION } from "../birth/birth-handler";

/**
 * The Collections the shell defines in every Profile: the ones Specs 2 to 5 use
 * plus the four this spec adds. Schemas are structure, not data.
 */
export const SHELL_COLLECTIONS: readonly CollectionSchema[] = Object.freeze([
  EXPENSES_COLLECTION,
  {
    name: APPS_COLLECTION,
    // Every key of an App_Genome: the record is the genome, and sync rejects keys the schema lacks.
    fields: ["format", "species", "gen", "parents", "born", "request", "purpose", "environments", "blocks", "end", "locked", "hypothesis"],
    systemSource: false,
  },
  { name: UNBORN_COLLECTION, fields: ["request", "needs", "closest", "savedAt"], systemSource: false },
  {
    name: "specimens",
    fields: ["kind", "species", "genome", "status", "number", "version", "nickname", "enteredAt", "incumbentSince", "askFrom", "askAfter", "trial", "cause", "diedAt", "pilotMode", "nextSpecimenNumber"],
    systemSource: false,
  },
  {
    name: "tasks",
    fields: ["genomeId", "species", "startedAt", "durationMs", "steps", "outcome", "undos", "reopened", "searched", "trialId"],
    systemSource: false,
  },
  {
    name: "selections",
    fields: ["species", "mode", "at", "incumbentId", "candidateId", "survivorId", "fossilId", "incumbentSummary", "candidateSummary", "fitnessMode", "reason", "sentence", "forgotten"],
    systemSource: false,
  },
  {
    name: "visuals",
    fields: ["kind", "genome", "genomeId", "origin", "status", "enteredAt", "replacedAt", "cause", "locked", "pattern", "at", "signalIds", "generationId"],
    systemSource: false,
  },
  { name: "look-signals", fields: ["at", "groundLuminanceDelta", "scaleDelta"], systemSource: false },
  {
    name: "environment",
    fields: ["current", "since", "pin", "hold", "homeLook", "lookHabits", "appRules"],
    systemSource: false,
  },
  {
    name: "environment-use",
    fields: ["species", "environment", "day", "count", "lastAt"],
    systemSource: false,
  },
  {
    name: "study-blocks",
    fields: ["kind", "start", "end", "at", "found", "skipped"],
    systemSource: false,
  },
  { name: "settings", fields: ["systemMode", "appModes"], systemSource: false },
  {
    name: "demo-week",
    fields: ["kind", "weekId", "loadedAt", "shiftDays", "genomeIds"],
    systemSource: false,
  },
  {
    name: "hybrids",
    fields: ["genomeId", "parents", "parentSpecies", "titleValues", "reasonValues", "cut", "bornAt"],
    systemSource: false,
  },
  {
    name: "pieces",
    fields: ["format", "name", "html", "reads", "writes", "recordedWith", "recordedAt"],
    systemSource: false,
  },
  { name: "desktop-icons", fields: ["cells"], systemSource: false },
  {
    name: "sync-journal",
    fields: ["collection", "recordId", "changedAt", "deleted"],
    systemSource: false,
  },
]);

/** Defines every shell Collection in one Profile. Defining an equal schema twice is a no-op. */
export function defineShellCollections(store: DataStore, profileId: string): void {
  for (const schema of SHELL_COLLECTIONS) {
    store.defineCollection(profileId, { ...schema, fields: [...schema.fields] });
  }
}
