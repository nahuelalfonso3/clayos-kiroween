import { createContext, useContext } from "react";
import { WeekSeedRecordSchema, type WeekSeedRecord } from "./week-seed";

/** What surfaces that draw the Simulated_Label need to know about the demo week. */
export interface DemoWeekValue {
  /** True only for the demo Profile while it holds a Week_Seed for the bundled week. */
  readonly active: boolean;
  /** The Week_Seed record, or null when there is none. */
  readonly seed: WeekSeedRecord | null;
  /** The raw `demo-week` records. */
  readonly records: readonly unknown[];
}

export const NO_DEMO_WEEK: DemoWeekValue = { active: false, seed: null, records: [] };

export const DemoWeekContext = createContext<DemoWeekValue>(NO_DEMO_WEEK);

export function useDemoWeek(): DemoWeekValue {
  return useContext(DemoWeekContext);
}

/** The valid Week_Seed among `records`, or null. */
export function seedFrom(records: readonly unknown[]): WeekSeedRecord | null {
  for (const r of records) {
    const parsed = WeekSeedRecordSchema.safeParse(r);
    if (parsed.success) return parsed.data;
  }
  return null;
}
