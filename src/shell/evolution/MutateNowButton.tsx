import { useId } from "react";
import type { Translator } from "../../i18n/translate";

/** Why the control can't be used now: a running Trial, a pending ask or the Forming_State. */
export type MutateNowAvailability = "ready" | "trial" | "pending" | "forming";

export interface MutateNowButtonProps {
  t: Translator;
  availability: MutateNowAvailability;
  onPress: () => void;
}

/**
 * The 44px "Mutate now" control of an App_Window (Requirements 12.1, 12.2, 12.3).
 * Unavailable states stay focusable (`aria-disabled`) so the reason can be read; while the ask is
 * pending the waiting line replaces the label.
 */
export function MutateNowButton({ t, availability, onPress }: MutateNowButtonProps) {
  const reasonId = useId();
  const unavailable = availability !== "ready";
  const reason =
    availability === "trial"
      ? t("evolution.mutate-now.busy")
      : availability === "forming"
        ? t("evolution.mutate-now.forming")
        : availability === "pending"
          ? t("evolution.mutate-now.waiting")
          : null;
  const label = availability === "pending" ? t("evolution.mutate-now.waiting") : t("evolution.mutate-now");

  return (
    <>
      <button
        type="button"
        data-testid="mutate-now"
        aria-label={label}
        aria-disabled={unavailable}
        aria-describedby={reason ? reasonId : undefined}
        title={reason ?? undefined}
        onClick={() => {
          if (!unavailable) onPress();
        }}
        className={`flex h-11 min-w-11 max-w-[9rem] shrink-0 items-center justify-center gap-2 rounded-control px-3 font-ui text-[0.8125rem] focus-visible:outline-2 focus-visible:outline-accent ${
          unavailable ? "cursor-default text-muted" : "cursor-pointer text-accent hover:bg-accent-soft"
        }`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="size-4 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="5" cy="8" r="3" />
          <circle cx="11" cy="8" r="3" />
        </svg>
        <span className="truncate @max-[700px]:hidden">{label}</span>
      </button>
      {reason ? (
        <span id={reasonId} className="sr-only">
          {reason}
        </span>
      ) : null}
    </>
  );
}
