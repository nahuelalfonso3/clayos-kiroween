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
  onDragStart: (event: ReactPointerEvent<HTMLElement>) => void;
}

/** 48px strip: three dots, App_Title, optional Generation_Label, close control. */
export function TitleBar({ title, generationLabel, t, actions, onClose, onDragStart }: TitleBarProps) {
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
      <span aria-hidden="true" className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-full bg-(--clay-dot-clay)" />
        <span className="size-2.5 rounded-full bg-(--clay-dot-honey)" />
        <span className="size-2.5 rounded-full bg-(--clay-dot-sage)" />
      </span>
      <span className="min-w-0 flex-1 truncate font-display text-[17px] text-ink">{title}</span>
      {generationLabel ? (
        <span className="shrink-0 font-mono text-[12px] text-muted">{generationLabel}</span>
      ) : null}
      {actions}
      <button
        type="button"
        aria-label={t("window.close", { title })}
        onClick={onClose}
        className="-mr-3 flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-control text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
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
