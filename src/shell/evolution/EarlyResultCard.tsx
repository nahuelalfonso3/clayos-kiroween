import { isForgotten, type FitnessSummary, type SelectionEntry } from "../../core/evolution/types";
import type { Translator } from "../../i18n/translate";
import { LIVE_TRIAL_TASKS, formatCount, formatSeconds } from "./TrialMeter";

export interface EarlyResultCardProps {
  t: Translator;
  selection: SelectionEntry;
  /** Version_Numbers of the two versions, for the column titles. */
  versions: { incumbent: number; candidate: number };
  onUndo: () => void;
  /** Closes the card; the Desktop also calls it after about 10 seconds. */
  onClose?: () => void;
  locale?: string;
}

function regrets(summary: FitnessSummary): number {
  return Math.round((summary.undoRate + summary.reopenRate + summary.searchRate) * summary.taskCount);
}

/** Both versions' numbers as plain text with the unit words from the catalog (Requirement 13.9). */
function numbers(t: Translator, summary: FitnessSummary, locale?: string): string {
  return t("evolution.early-result.meter", {
    n: Math.min(summary.taskCount, LIVE_TRIAL_TASKS),
    time: formatSeconds(summary.medianSeconds, locale),
    steps: formatCount(summary.medianSteps, locale),
    regrets: regrets(summary),
  });
}

/** The Early_Result_Card: label, both versions' numbers, the Survival_Sentence and an Undo (Requirements 13.4, 13.6, 13.9). */
export function EarlyResultCard({ t, selection, versions, onUndo, onClose, locale }: EarlyResultCardProps) {
  const rows = isForgotten(selection)
    ? []
    : [
        { id: selection.incumbentId, version: versions.incumbent, summary: selection.incumbentSummary },
        { id: selection.candidateId, version: versions.candidate, summary: selection.candidateSummary },
      ];
  return (
    <section
      data-testid="early-result-card"
      aria-label={t("evolution.early-result.label")}
      className="flex flex-col gap-3 rounded-window border border-border bg-surface p-4 shadow-(--clay-shadow-window)"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="font-mono text-[0.75rem] uppercase text-muted">{t("evolution.early-result.label")}</p>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label={t("evolution.early-result.close")}
            className="-mr-2 -mt-2 flex h-11 w-11 cursor-pointer items-center justify-center rounded-control text-[1.0625rem] text-muted hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span aria-hidden="true">×</span>
          </button>
        ) : null}
      </div>
      <ul className="flex flex-col gap-2">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-col gap-1">
            <span className={`font-display text-[1.0625rem] ${row.id === selection.survivorId ? "text-life" : "text-fossil"}`}>
              v{row.version}
            </span>
            <span className="font-mono text-[0.8125rem] text-ink">{numbers(t, row.summary, locale)}</span>
          </li>
        ))}
      </ul>
      <p className="font-ui text-[0.875rem] text-ink">{selection.sentence}</p>
      <button
        type="button"
        onClick={onUndo}
        className="flex h-11 cursor-pointer items-center self-start rounded-control px-3 font-ui text-[0.875rem] text-accent hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
      >
        {t("notification.undo")}
      </button>
    </section>
  );
}
