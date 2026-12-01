import { EnvironmentUseRecordSchema, loadEnvironmentState, toEnvironmentRecord } from "../environments/records";
import type { EnvironmentState } from "../environments/types";
import type { FactEdit, MemoryOptions, ProfileRecords, RecordPlan } from "./types";

const EMPTY: RecordPlan = { removes: [], puts: [] };
const HABIT_PREFIX = "app-habit:";
const RULE_PREFIX = "app-rule:";
const LOOK_PREFIX = "look-habit:";

/**
 * The records to rewrite when the user edits a fact. Only `app-habit` and `look-habit` facts can be edited;
 * anything else (or an edit that does not match the fact) returns an empty plan.
 */
export function planEdit(
  records: ProfileRecords,
  factId: string,
  edit: FactEdit,
  opts: MemoryOptions,
): RecordPlan {
  const now = opts.now.toISOString();
  const state = loadEnvironmentState(records.environment, opts.now);

  if (edit.kind === "app-habit") {
    let species: string;
    let habitEnvironment: string | null = null;
    if (factId.startsWith(RULE_PREFIX)) {
      species = factId.slice(RULE_PREFIX.length);
    } else if (factId.startsWith(HABIT_PREFIX)) {
      const rest = factId.slice(HABIT_PREFIX.length);
      const cut = rest.lastIndexOf(":");
      if (cut <= 0) return EMPTY;
      species = rest.slice(0, cut);
      habitEnvironment = rest.slice(cut + 1);
    } else {
      return EMPTY;
    }
    if (species === "") return EMPTY;

    const next: EnvironmentState = {
      ...state,
      appRules: { ...state.appRules, [species]: { environment: edit.environment, setAt: now } },
    };
    const removes =
      habitEnvironment === null
        ? []
        : records["environment-use"]
            .filter((record) => {
              const parsed = EnvironmentUseRecordSchema.safeParse(record);
              return parsed.success && parsed.data.species === species && parsed.data.environment === habitEnvironment;
            })
            .map((record) => ({ collection: "environment-use" as const, id: record.id }));
    return { removes, puts: [{ collection: "environment", record: toEnvironmentRecord(next) }] };
  }

  if (!factId.startsWith(LOOK_PREFIX)) return EMPTY;
  const slot = factId.slice(LOOK_PREFIX.length);
  const choice = { generationId: edit.generationId, setAt: now, by: "edit" as const };
  let next: EnvironmentState;
  if (slot === "home") next = { ...state, homeLook: choice };
  else if (slot === "study" || slot === "night") next = { ...state, lookHabits: { ...state.lookHabits, [slot]: choice } };
  else return EMPTY;
  return { removes: [], puts: [{ collection: "environment", record: toEnvironmentRecord(next) }] };
}
