import type { ReactNode, RefObject } from "react";
import type { Translator } from "../../i18n/translate";

export interface WorkAreaProps {
  /** From `useWindowManager().workAreaRef`. */
  areaRef: RefObject<HTMLDivElement | null>;
  t: Translator;
  children?: ReactNode;
}

/** The region below the Top_Bar where windows are placed. */
export function WorkArea({ areaRef, t, children }: WorkAreaProps) {
  return (
    <div
      ref={areaRef}
      role="region"
      aria-label={t("window.work-area")}
      className="relative min-h-0 flex-1 overflow-hidden"
    >
      {children}
    </div>
  );
}
