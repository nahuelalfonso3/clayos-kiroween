import { SimulatedWeekSchema } from "../../core/simulation/week-schema";
import type { ParsedSimulatedWeek } from "../../core/simulation/week-schema";
import weekJson from "../../demo/week/simulated-week.json";

/** The Simulated_Week that ships in the client build, parsed once with the strict schema. */
export const BUNDLED_WEEK: ParsedSimulatedWeek = SimulatedWeekSchema.parse(weekJson);
