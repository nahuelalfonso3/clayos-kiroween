import type { PointerEventHandler, ReactNode, RefObject } from "react";
import type { Translator } from "../../i18n/translate";

export interface WorkAreaProps {
  /** From `useWindowManager().workAreaRef`. */
  areaRef: RefObject<HTMLDivElement | null>;
  t: Translator;
  children?: ReactNode;
  onPointerDown?: PointerEventHandler<HTMLDivElement>;
}

/** The region below the Top_Bar where windows are placed. */
export function WorkArea({ areaRef, t, children, onPointerDown }: WorkAreaProps) {
  return (
    <div
      ref={areaRef}
      onPointerDown={onPointerDown}
      role="region"
      aria-label={t("window.work-area")}
      className="relative min-h-0 flex-1 overflow-hidden"
    >
      {children}
    </div>
  );
}
