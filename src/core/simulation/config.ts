/**
 * The only file that holds the Simulated_User's behavior (Requirements 8.1, 8.2, 9.3).
 *
 * It says what the person does: which app, on which day, at which local minute, which look
 * edits they make at night, and when they stop opening an app. It never names a Selection
 * winner, a Fossil, an Extinction or a look generation; the engines decide those.
 */
export const SIMULATION_CONFIG = {
  defaultSeed: 7,
  /** The Simulation_Time_Zone: one fixed IANA zone. */
  timeZone: "America/Argentina/Buenos_Aires",
  /** A Monday at 00:00 in `timeZone` (UTC-3, no daylight saving), as a fixed instant. */
  start: "2026-11-23T03:00:00.000Z",
  days: 7,
  user: {
    /** Day 0 is the Monday of `start`; `atLocalMinute` is the minute of the local day. */
    sessions: [
      { day: 0, species: "7-minute-workout", atLocalMinute: 420, intent: true },
      { day: 0, species: "dev-news", atLocalMinute: 490, intent: true },
      { day: 0, species: "dev-news", atLocalMinute: 1335, intent: true },
      { day: 0, species: "spending", atLocalMinute: 1170, intent: true },
      { day: 0, species: "7-minute-workout", atLocalMinute: 1110, intent: true },
      { day: 1, species: "7-minute-workout", atLocalMinute: 420, intent: true },
      { day: 1, species: "dev-news", atLocalMinute: 490, intent: true },
      { day: 1, species: "dev-news", atLocalMinute: 1335, intent: true },
      { day: 1, species: "spending", atLocalMinute: 1170, intent: true },
      { day: 2, species: "7-minute-workout", atLocalMinute: 420, intent: true },
      { day: 2, species: "dev-news", atLocalMinute: 490, intent: true },
      { day: 2, species: "dev-news", atLocalMinute: 1335, intent: true },
      { day: 2, species: "spending", atLocalMinute: 1170, intent: true },
      { day: 2, species: "7-minute-workout", atLocalMinute: 1110, intent: true },
      { day: 3, species: "7-minute-workout", atLocalMinute: 420, intent: true },
      { day: 3, species: "dev-news", atLocalMinute: 490, intent: true },
      { day: 3, species: "dev-news", atLocalMinute: 1335, intent: true },
      { day: 3, species: "spending", atLocalMinute: 1170, intent: true },
      { day: 4, species: "7-minute-workout", atLocalMinute: 420, intent: true },
      { day: 4, species: "spending", atLocalMinute: 1170, intent: true },
      { day: 4, species: "7-minute-workout", atLocalMinute: 1110, intent: true },
      { day: 5, species: "7-minute-workout", atLocalMinute: 420, intent: true },
      { day: 5, species: "spending", atLocalMinute: 1170, intent: true },
      { day: 6, species: "7-minute-workout", atLocalMinute: 420, intent: true },
      { day: 6, species: "spending", atLocalMinute: 1170, intent: true },
      { day: 6, species: "7-minute-workout", atLocalMinute: 1110, intent: true },
    ],
    /** Hand edits of one Gene at night; each passes Visual_Acceptance. */
    nightDimEdits: [
      { day: 1, atLocalMinute: 1350 },
      { day: 2, atLocalMinute: 1355 },
      { day: 3, atLocalMinute: 1360 },
    ],
    /** The last day index on which the user still opens the species; later days have no session. */
    dropAfterDay: { "dev-news": 3 },
  },
  /** The Week_Minimums every Simulated_Week must hold. */
  minimums: {
    selections: 2,
    candidateWins: 1,
    fossilsWithCause: 1,
    extinctions: 1,
    evolvedVisualGenerations: 1,
    morningSwitches: 1,
    nightSwitches: 1,
  },
} as const;

export type SimulationConfig = typeof SIMULATION_CONFIG;
