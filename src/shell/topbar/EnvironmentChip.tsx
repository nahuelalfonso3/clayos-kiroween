import { forwardRef } from "react";
import type { EnvironmentId } from "../../core/environments";

/**
 * Environment chip (Requirements 5.1, 5.2, 20.1, 20.4): a button with the dot
 * of the Current_Environment, its name and the time it started, plus a drawn
 * pin icon while pinned. Text arrives already translated.
 */
export interface EnvironmentChipProps {
  readonly environment: EnvironmentId;
  readonly name: string;
  /** For example "since 7:42". */
  readonly since: string;
  /** The accessible name of the whole button. */
  readonly label: string;
  readonly pinned: boolean;
  /** The accessible name of the pin icon. */
  readonly pinnedLabel: string;
  readonly expanded: boolean;
  readonly onToggle: () => void;
}

const DOT: Record<EnvironmentId, string> = {
  everyday: "bg-(--clay-dot-sage)",
  morning: "bg-(--clay-dot-honey)",
  study: "bg-(--clay-dot-clay)",
  night: "bg-(--clay-color-ink)",
};

export const EnvironmentChip = forwardRef<HTMLButtonElement, EnvironmentChipProps>(function EnvironmentChip(
  { environment, name, since, label, pinned, pinnedLabel, expanded, onToggle },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      aria-haspopup="menu"
      aria-expanded={expanded}
      aria-label={label}
      data-environment={environment}
      onClick={onToggle}
      className="flex min-h-(--clay-target) items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 font-ui text-[0.8125rem] text-ink"
    >
      <span data-testid="environment-dot" aria-hidden="true" className={`size-2 rounded-full ${DOT[environment]}`} />
      <span>{name}</span>
      <span className="font-mono text-[0.75rem] text-muted max-[479px]:hidden">{since}</span>
      {pinned ? (
        <svg
          role="img"
          aria-label={pinnedLabel}
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M9 3h6l-1 6 3 3H7l3-3-1-6z" />
          <path d="M12 12v9" />
        </svg>
      ) : null}
    </button>
  );
});
