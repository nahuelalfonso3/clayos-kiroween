import { parseAppGenome } from "../../core/genome/validate";
import type { AppGenome } from "../../core/genome/schema";
import sevenMinuteWorkout from "./7-minute-workout-v1.json";
import spending from "./spending-v1.json";
import devNews from "./dev-news-v1.json";

/** Parses one bundled demo file; a file that fails validation is a build-time mistake. */
function parseDemo(input: unknown): AppGenome {
  const result = parseAppGenome(input);
  if (!result.ok) {
    const detail = result.errors.map((e) => `${e.path}: ${e.message}`).join("; ");
    throw new Error(`Demo genome is invalid: ${detail}`);
  }
  return result.value;
}

/** The three demo genomes, in Dock order: 7-Minute Workout, Spending, Dev News. */
export const DEMO_GENOMES: readonly AppGenome[] = Object.freeze([
  parseDemo(sevenMinuteWorkout),
  parseDemo(spending),
  parseDemo(devNews),
]);
