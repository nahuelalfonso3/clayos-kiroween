import type { PointerEvent as ReactPointerEvent } from "react";
import type { Translator } from "../../i18n/translate";

export interface ResizeHandleProps {
  title: string;
  t: Translator;
  onResizeStart: (event: ReactPointerEvent<HTMLElement>) => void;
}

/** Bottom-right corner control; a 44px touch target with a small drawn grip. */
export function ResizeHandle({ title, t, onResizeStart }: ResizeHandleProps) {
  return (
    <div
      role="presentation"
      aria-label={t("window.resize", { title })}
      title={t("window.resize", { title })}
      onPointerDown={onResizeStart}
      className="absolute right-0 bottom-0 flex size-11 cursor-nwse-resize touch-none items-end justify-end p-1.5 text-muted"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 12 12"
        className="size-3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      >
        <path d="M11 4L4 11M11 8l-3 3" />
      </svg>
    </div>
  );
}
