import { VISUAL_EVOLUTION_CONFIG } from "../visual/visual-evolution-config";

/** The only file that holds the Environment_Engine numbers and words (Requirement 3.9). */
export const ENVIRONMENT_CONFIG = {
  morningWindow: { startHour: 5, endHour: 10 },
  /** 21:00 to 05:00, the same object as Spec 5 (Requirement 3.9). */
  nightWindow: VISUAL_EVOLUTION_CONFIG.nightWindow,
  studyWords: ["study", "class", "lecture", "exam", "seminar", "lesson", "homework", "revision", "tutorial", "lab"],
  appHabit: { tasks: 3, withinDays: 14 },
  import: { maxBytes: 1_048_576, horizonDays: 180, maxBlocks: 2_000 },
  defaultLooks: { study: "visual-library", night: "visual-dusk" },
  homeLookDefault: "visual-arcilla-viva",
  firstUpLimit: 3,
} as const;

export type EnvironmentConfig = typeof ENVIRONMENT_CONFIG;
