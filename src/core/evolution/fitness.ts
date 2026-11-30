import type { FitnessConfig } from "./fitness-config";
import type { FitnessMode, FitnessSummary, TaskRecord } from "./types";

export type { FitnessMode, FitnessSummary };

/** Median; the mean of the two middle values for an even count; 0 when empty. */
function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Fraction of records matching `pred`, in [0, 1]. */
function rate(records: readonly TaskRecord[], pred: (r: TaskRecord) => boolean): number {
  return records.length === 0 ? 0 : records.filter(pred).length / records.length;
}

/** Aggregates Task_Records into the numbers the Fitness_Formula reads. Empty gives all zeros. */
export function summarize(records: readonly TaskRecord[]): FitnessSummary {
  return {
    taskCount: records.length,
    medianSeconds: median(records.map((r) => r.durationMs / 1000)),
    medianSteps: median(records.map((r) => r.steps)),
    abandonRate: rate(records, (r) => r.outcome === "abandoned"),
    undoRate: rate(records, (r) => r.undos > 0),
    reopenRate: rate(records, (r) => r.reopened),
    searchRate: rate(records, (r) => r.searched),
  };
}

/**
 * Fitness_Formula (lower is better):
 * median(duration) + stepWeight × median(steps) + abandonPenalty × abandonRate
 * + regretPenalty × (undoRate + reopenRate + searchRate).
 * `free` leaves out the duration term. Returns null when there are no Tasks.
 */
export function fitnessScore(
  summary: FitnessSummary,
  config: { [K in "stepWeight" | "abandonPenalty" | "regretPenalty"]: number },
  mode: FitnessMode = "focused",
): number | null {
  if (summary.taskCount === 0) return null;
  const duration = mode === "free" ? 0 : summary.medianSeconds;
  return (
    duration +
    config.stepWeight * summary.medianSteps +
    config.abandonPenalty * summary.abandonRate +
    config.regretPenalty * (summary.undoRate + summary.reopenRate + summary.searchRate)
  );
}
