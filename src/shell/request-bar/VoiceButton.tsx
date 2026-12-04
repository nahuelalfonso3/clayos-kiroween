import { useId } from "react";
import { useI18n } from "../i18n/I18nProvider";

/**
 * Voice_Button (Requirements 7.1, 7.5, 7.7, 17.2, 17.3): a native 44 x 44 button, so Enter and
 * Space press it. It only reports the press; the Request_Bar owns the recognition.
 */
export interface VoiceButtonProps {
  readonly listening: boolean;
  readonly onPress: () => void;
  /** "ghost" is the 36px icon button used inside the Launcher. */
  readonly variant?: "bar" | "ghost";
}

export function VoiceButton({ listening, onPress, variant = "bar" }: VoiceButtonProps) {
  const { t } = useI18n();
  const tooltipId = useId();
  const label = listening ? t("voice.stop") : t("voice.start");
  return (
    <>
      <button
        type="button"
        onClick={onPress}
        aria-label={label}
        aria-pressed={listening}
        aria-describedby={tooltipId}
        title={t("voice.tooltip")}
        className={`relative grid shrink-0 place-items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
          variant === "ghost"
            ? `size-9 rounded-control ${listening ? "bg-accent text-on-accent" : "text-ink hover:bg-accent-soft"}`
            : "size-11 rounded-full text-ink"
        }`}
      >
        {listening ? (
          <span
            aria-hidden="true"
            data-testid="voice-ring"
            className="absolute inset-0.5 rounded-full border-2 border-accent motion-safe:animate-pulse"
          />
        ) : null}
        <svg
          aria-hidden="true"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0" />
          <path d="M12 18v3" />
        </svg>
      </button>
      <span id={tooltipId} className="sr-only">
        {t("voice.tooltip")}
      </span>
      {listening ? (
        <span role="status" className="sr-only">
          {t("voice.listening")}
        </span>
      ) : null}
    </>
  );
}
