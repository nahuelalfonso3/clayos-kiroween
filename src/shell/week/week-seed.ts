import { z } from "zod";
import { DEMO_PROFILE_ID } from "../../core/store";
import type { DataStore, StoreRecord } from "../../core/store";
import type { ParsedSimulatedWeek } from "../../core/simulation/week-schema";
import { shiftInstant, weekShift } from "../../core/time/week-shift";
import { defineShellCollections } from "../profile/shell-collections";

export const DEMO_WEEK_COLLECTION = "demo-week";
export const WEEK_SEED_ID = "week-seed";

/** The one record that says "this device already loaded this week". */
export const WeekSeedRecordSchema = z.strictObject({
  id: z.literal(WEEK_SEED_ID),
  kind: z.literal("seed"),
  weekId: z.string().min(1),
  loadedAt: z.iso.datetime(),
  shiftDays: z.int().min(0),
  genomeIds: z.array(z.string()),
});
export type WeekSeedRecord = z.infer<typeof WeekSeedRecordSchema>;

/** True when `records` hold a valid Week_Seed for `weekId`. */
export function isWeekSeeded(records: readonly unknown[], weekId: string): boolean {
  return records.some((r) => {
    const parsed = WeekSeedRecordSchema.safeParse(r);
    return parsed.success && parsed.data.weekId === weekId;
  });
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const DAY_MS = 86_400_000;

/** Shifts every ISO instant string found anywhere in `value`, including nested ones. */
function shiftDeep<T>(value: T, days: number): T {
  if (typeof value === "string") {
    return (ISO_INSTANT.test(value) ? shiftInstant(value, days) : value) as T;
  }
  if (Array.isArray(value)) return value.map((v) => shiftDeep(v, days)) as T;
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = shiftDeep(v, days);
    return out as T;
  }
  return value;
}

function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Environment-use records carry a local calendar `day` (and repeat it inside the id). */
function shiftUse(record: StoreRecord, days: number): StoreRecord {
  const shifted = shiftDeep(record, days);
  const day = record["day"];
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return shifted;
  const next = shiftDay(day, days);
  return { ...shifted, day: next, id: record.id.split(day).join(next) };
}

async function replaceCollection(
  store: DataStore,
  profileId: string,
  collection: string,
  records: readonly StoreRecord[],
): Promise<void> {
  for (const old of await store.read(profileId, collection)) {
    await store.remove(profileId, collection, old.id);
  }
  for (const record of records) await store.put(profileId, collection, record);
}

export interface LoadWeekDeps {
  store: DataStore;
  profileId: string;
  week: ParsedSimulatedWeek;
  now: Date;
}

/**
 * Loads the bundled week into the demo Profile once per week id: shifts it so it ends within
 * the 24 hours before `now`, replaces the week's collections, then writes the Week_Seed.
 * Never touches any Profile but the demo one (Requirement 12.6).
 */
export async function loadWeekIntoProfile(deps: LoadWeekDeps): Promise<{ loaded: boolean; shiftDays: number }> {
  const { store, profileId, week, now } = deps;
  if (profileId !== DEMO_PROFILE_ID) return { loaded: false, shiftDays: 0 };

  defineShellCollections(store, profileId);
  const existing = await store.read(profileId, DEMO_WEEK_COLLECTION);
  if (isWeekSeeded(existing, week.id)) return { loaded: false, shiftDays: 0 };

  const days = weekShift(new Date(week.end), now);
  const r = week.records;
  const asRecords = (list: readonly unknown[]): StoreRecord[] => shiftDeep(list, days) as StoreRecord[];

  await replaceCollection(store, profileId, "specimens", asRecords(r.specimens));
  await replaceCollection(store, profileId, "tasks", asRecords(r.tasks));
  await replaceCollection(store, profileId, "selections", asRecords(r.selections));
  await replaceCollection(store, profileId, "visuals", asRecords(r.visuals));
  await replaceCollection(store, profileId, "look-signals", asRecords(r.lookSignals));
  await replaceCollection(store, profileId, "environment", asRecords([r.environment]));
  await replaceCollection(
    store,
    profileId,
    "environment-use",
    (r.environmentUse as unknown as StoreRecord[]).map((u) => shiftUse(u, days)),
  );

  const genomeIds = r.specimens.flatMap((s) => {
    const genome = (s as { genome?: { id?: unknown } }).genome;
    return typeof genome?.id === "string" ? [genome.id] : [];
  });
  const seed: WeekSeedRecord = {
    id: WEEK_SEED_ID,
    kind: "seed",
    weekId: week.id,
    loadedAt: now.toISOString(),
    shiftDays: days,
    genomeIds,
  };
  await store.put(profileId, DEMO_WEEK_COLLECTION, WeekSeedRecordSchema.parse(seed));
  return { loaded: true, shiftDays: days };
}
