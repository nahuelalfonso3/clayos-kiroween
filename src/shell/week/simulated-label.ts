import { DEMO_PROFILE_ID } from "../../core/store";

/** Minimal structural view of the Week_Seed record (see week-seed.ts for the schema). */
export interface WeekSeedLike {
  readonly id: string;
  readonly kind: string;
  readonly weekId: string;
  readonly genomeIds: readonly string[];
}

function isWeekSeed(record: unknown): record is WeekSeedLike {
  if (typeof record !== "object" || record === null) return false;
  const r = record as Record<string, unknown>;
  return (
    r.id === "week-seed" &&
    r.kind === "seed" &&
    typeof r.weekId === "string" &&
    Array.isArray(r.genomeIds)
  );
}

/** True only for the demo Profile while it holds a Week_Seed for `weekId`. */
export function demoWeekActive(
  profileId: string,
  seedRecords: readonly unknown[],
  weekId: string,
): boolean {
  if (profileId !== DEMO_PROFILE_ID) return false;
  return seedRecords.some((r) => isWeekSeed(r) && r.weekId === weekId);
}

/** True for a genome id the Week_Seed listed. */
export function isSimulatedSpecimen(seed: WeekSeedLike | null, genomeId: string): boolean {
  return seed !== null && seed.genomeIds.includes(genomeId);
}
