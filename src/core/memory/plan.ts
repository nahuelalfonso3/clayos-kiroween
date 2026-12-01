import type { StoreRecord } from "../store";
import type { MemoryOptions, ProfileRecords, RecordPlan, RecordRef, MemoryCollection } from "./types";
import { MEMORY_COLLECTIONS } from "./types";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** Apply a plan: removes first, then puts (a put replaces the record with the same id, else appends). Returns new arrays. */
export function applyPlan(records: ProfileRecords, plan: RecordPlan): ProfileRecords {
  const next = {} as Record<MemoryCollection, StoreRecord[]>;
  for (const collection of MEMORY_COLLECTIONS) {
    const removed = new Set(
      plan.removes.filter((ref) => ref.collection === collection && ref.part === undefined).map((ref) => ref.id),
    );
    next[collection] = records[collection].filter((record) => !removed.has(record.id));
  }
  for (const { collection, record } of plan.puts) {
    const list = next[collection];
    const index = list.findIndex((existing) => existing.id === record.id);
    if (index >= 0) list[index] = record;
    else list.push(record);
  }
  return next;
}

/** Union of removes; for each record the last put wins. */
export function mergePlans(...plans: readonly RecordPlan[]): RecordPlan {
  const removes: RecordRef[] = [];
  const seen = new Set<string>();
  for (const plan of plans) {
    for (const ref of plan.removes) {
      const key = `${ref.collection}\u0000${ref.id}\u0000${ref.part ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      removes.push(ref);
    }
  }
  const puts = new Map<string, RecordPlan["puts"][number]>();
  for (const plan of plans) {
    for (const put of plan.puts) {
      const key = `${put.collection}\u0000${put.record.id}`;
      puts.delete(key); // keep insertion order of the last put
      puts.set(key, put);
    }
  }
  return { removes, puts: [...puts.values()] };
}

/** Is the thing still stored? A whole record exists, or the named `part` of it is present. */
export function holdsRef(records: ProfileRecords, ref: RecordRef, opts: MemoryOptions): boolean {
  const record = records[ref.collection].find((candidate) => candidate.id === ref.id);
  if (record === undefined) return false;
  const part = ref.part;
  if (part === undefined) return true;

  if (part.startsWith("appRules.")) {
    const rules = record["appRules"];
    return isObject(rules) && Object.hasOwn(rules, part.slice("appRules.".length));
  }
  if (part.startsWith("lookHabits.")) {
    const habits = record["lookHabits"];
    return isObject(habits) && Object.hasOwn(habits, part.slice("lookHabits.".length));
  }
  if (part === "homeLook") return record["homeLook"] != null;
  if (part === "numbers") {
    // A Selection still holds its numbers until it is rewritten as a Forgotten_Selection.
    return record["forgotten"] !== true && isObject(record["incumbentSummary"]);
  }
  if (part === "cause") {
    const cause = record["cause"];
    if (!isObject(cause) || cause["kind"] !== "lost") return false;
    const sentence = typeof cause["sentence"] === "string" ? cause["sentence"] : "";
    return !sentence.includes(opts.t("memory.forgotten.cause"));
  }
  return Object.hasOwn(record, part);
}
