import { trialTasks } from "../../core/evolution/trials";
import { summarize } from "../../core/evolution/fitness";
import type { EvolutionState, TaskRecord, Trial } from "../../core/evolution/types";
import type { Translator } from "../../i18n/translate";

/** Live_Trial Tasks per version. */
export const LIVE_TRIAL_TASKS = 3;

/** Regret_Signals of a set of Tasks: undos, reopens and searches, each counted once per Task. */
export function regretCount(records: readonly TaskRecord[]): number {
  return records.reduce((sum, r) => sum + (r.undos > 0 ? 1 : 0) + (r.reopened ? 1 : 0) + (r.searched ? 1 : 0), 0);
}

/** "6 sec" with `Intl`: one decimal under 10 seconds ("4.6 sec"), whole seconds from 10. */
export function formatSeconds(seconds: number, locale?: string): string {
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "second",
    unitDisplay: "short",
    maximumFractionDigits: seconds < 10 ? 1 : 0,
  }).format(
    seconds,
  );
}

/** A number with `Intl`, at most one decimal (medians can be x.5). */
export function formatCount(value: number, locale?: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);
}

export interface TrialMeterProps {
  t: Translator;
  state: EvolutionState;
  trial: Trial;
  /** The version this window shows. */
  genomeId: string;
  locale?: string;
}

/** "Task 2 of 3 · 6 sec · 3 steps · 0 regrets", read from the recorder state (Requirement 13.3). */
export function TrialMeter({ t, state, trial, genomeId, locale }: TrialMeterProps) {
  const records = trialTasks(state, trial, genomeId);
  const summary = summarize(records);
  const n = Math.min(records.length + 1, LIVE_TRIAL_TASKS);
  return (
    <p data-testid="trial-meter" className="font-mono text-[0.75rem] text-muted">
      {t("evolution.live.meter", {
        n,
        time: formatSeconds(summary.medianSeconds, locale),
        steps: formatCount(summary.medianSteps, locale),
        regrets: regretCount(records),
      })}
    </p>
  );
}
