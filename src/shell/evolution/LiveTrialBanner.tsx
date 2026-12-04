import type { Translator } from "../../i18n/translate";

export interface LiveTrialBannerProps {
  t: Translator;
  /** The Candidate's Hypothesis, shown as plain text. */
  hypothesis: string;
}

/** The line above the two windows of a Live_Trial, with the Hypothesis (Requirement 12.7). */
export function LiveTrialBanner({ t, hypothesis }: LiveTrialBannerProps) {
  return (
    <div
      role="status"
      data-testid="live-trial-banner"
      className="flex flex-col gap-1 rounded-control border border-border bg-surface px-4 py-3"
    >
      <p className="font-display text-[1.0625rem] text-ink">{t("evolution.live.banner")}</p>
      <p className="font-ui text-[0.8125rem] text-muted">{hypothesis}</p>
    </div>
  );
}
