/**
 * The only file in the repo that holds the fitness constants, the Trial_Windows,
 * the mutation thresholds, the Extinction_Windows, the Task_Idle_Limit and the
 * Reopen interval (clayos-evolution Requirement 5.4).
 *
 * Values are the ones the mutation-critic accepted in critic-review.md.
 */
export const FITNESS_CONFIG = {
  stepWeight: 2, // seconds of effort one step costs
  abandonPenalty: 30, // seconds added at an abandon rate of 1 (a lost task)
  regretPenalty: 60, // seconds added per unit of (undoRate + reopenRate + searchRate)
  taskIdleLimitMs: 600_000, // a Task with no event for 10 minutes ends
  reopenIntervalMs: 120_000, // a reopen within 2 minutes counts as a Reopen
  /** Ended Tasks of the Incumbent before a background mutation is asked for. */
  mutationThreshold: { "real-use": 20, pilot: 5, compressed: 5 },
  /** When a Trial ends: Tasks per version, optional day limit and its Task floor. */
  trialWindow: {
    // Per version; at the 7-day limit each version needs at least 5 Tasks, else the Incumbent stays.
    "real-use": { tasksEach: 20, maxDays: 7, minTasksOnDayLimit: 5 },
    pilot: { tasksEach: 5 },
    live: { tasksEach: 3 },
    compressed: { tasksEach: 5, maxDays: 1 },
  },
  extinctionWindowDays: { "real-use": 14, pilot: 3, compressed: 2 },
} as const;

export type FitnessConfig = typeof FITNESS_CONFIG;
