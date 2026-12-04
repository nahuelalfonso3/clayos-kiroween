import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import type { Translator } from "../../i18n/translate";

export interface TitleBarProps {
  title: string;
  /** Generation_Label text; omitted for placeholder windows. */
  generationLabel?: string;
  t: Translator;
  /** Extra controls before the close button, such as "Mutate now". */
  actions?: ReactNode;
  onClose: () => void;
  onMinimize?: () => void;
  /** Reserved for the double press on the bar, wired by the window manager. */
  onToggleMaximize?: () => void;
  onDragStart: (event: ReactPointerEvent<HTMLElement>) => void;
}

/** 48px strip: App_Title, optional Generation_Label, close control. */
export function TitleBar({ title, generationLabel, t, actions, onClose, onMinimize, onDragStart }: TitleBarProps) {
  return (
    <div
      role="group"
      aria-label={t("window.title-bar", { title })}
      onPointerDown={(event) => {
        if ((event.target as HTMLElement).closest("button")) return;
        onDragStart(event);
      }}
      className="flex h-12 shrink-0 touch-none select-none items-center gap-3 border-b border-border px-4"
    >
      <span className="min-w-[6rem] flex-1 truncate font-display text-[1.0625rem] text-ink">{title}</span>
      {generationLabel ? (
        <span className="min-w-0 shrink truncate font-mono text-[0.75rem] text-muted">{generationLabel}</span>
      ) : null}
      {actions}
      {onMinimize ? (
        <button
          type="button"
          aria-label={t("window.minimize", { title })}
          onClick={onMinimize}
          className="flex size-11 min-h-(--clay-target) min-w-(--clay-target) shrink-0 cursor-pointer items-center justify-center rounded-control text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="size-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          >
            <path d="M3.5 8h9" />
          </svg>
        </button>
      ) : null}
      <button
        type="button"
        aria-label={t("window.close", { title })}
        onClick={onClose}
        className="-mr-3 flex size-11 min-h-(--clay-target) min-w-(--clay-target) shrink-0 cursor-pointer items-center justify-center rounded-control text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="size-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        >
          <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
        </svg>
      </button>
    </div>
  );
}
