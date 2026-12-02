import { SIMULATION_CONFIG, type SimulationConfig } from "../config";

/**
 * A short Simulation_Config for tests: three simulated days, with many sessions per day so each
 * species reaches the compressed thresholds quickly. Dev News is opened only on day 0, so it
 * goes extinct inside the window. The Week_Minimums are the real ones.
 */
type Session = { day: number; species: string; atLocalMinute: number; intent: true };

const sessionsFor = (species: string, day: number, count: number, from: number, every: number): Session[] =>
  Array.from({ length: count }, (_, i) => ({ day, species, atLocalMinute: from + i * every, intent: true }));

const sessions: Session[] = [];
for (const day of [0, 1, 2]) {
  sessions.push(...sessionsFor("7-minute-workout", day, 8, 420, 20));
  sessions.push(...sessionsFor("spending", day, 8, 600, 20));
}
sessions.push(...sessionsFor("dev-news", 0, 6, 490, 15));

// The real config's literal types fix `days` at 7, so the shorter fixture is cast to its shape.
export const FIXTURE_CONFIG = {
  ...SIMULATION_CONFIG,
  days: 3,
  user: {
    sessions,
    nightDimEdits: [
      { day: 0, atLocalMinute: 1350 },
      { day: 1, atLocalMinute: 1355 },
      { day: 2, atLocalMinute: 1360 },
    ],
    dropAfterDay: { "dev-news": 0 },
  },
} as unknown as SimulationConfig;
