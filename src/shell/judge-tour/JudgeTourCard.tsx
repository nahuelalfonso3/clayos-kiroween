import { useEffect, useRef, type ReactNode } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { animateBlockIn, currentMotionDurationMs } from "../motion/motion";

/**
 * Judge tour card (Requirements 6.1, 6.2, 6.5, 6.7, 6.8, 6.9).
 *
 * A non-modal, props-driven card: no focus trap, no backdrop, and it stays after a step
 * is pressed until `onDismiss`. The parent decides visibility and wires the handlers.
 * It sits in the Work_Area above windows (z 9000) and below the Notifications (z 10000).
 * Below 640px it spans the Work_Area minus 16px per side, pinned to the top so the
 * Request_Bar and the Dock stay clear. From 640px up it anchors bottom-right above the
 * Dock, so it never covers the Desktop_Icon column or where windows spawn.
 */
export interface JudgeTourCardProps {
  readonly onAsk: () => void;
  readonly onMutate: () => void;
  readonly onVisual: () => void;
  readonly onDismiss: () => void;
  /** True when no Mutate_Ready_App exists: shows the `tour.needs-app` line. */
  readonly needsApp?: boolean;
}


const STEP =
  "flex min-h-(--clay-target) w-full items-center gap-3 rounded-[10px] px-3 text-left font-ui text-[0.875rem] text-ink hover:bg-ground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function Icon({ children }: { readonly children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-accent"
    >
      {children}
    </svg>
  );
}

export function JudgeTourCard({ onAsk, onMutate, onVisual, onDismiss, needsApp = false }: JudgeTourCardProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (ref.current) animateBlockIn(ref.current, currentMotionDurationMs(), 0);
  }, []);

  return (
    <section
      ref={ref}
      role="region"
      aria-labelledby="judge-tour-title"
      className="absolute top-3 right-4 left-4 z-[9000] rounded-[14px] border border-border bg-surface p-3 shadow-(--clay-shadow-window) min-[640px]:top-auto min-[640px]:right-4 min-[640px]:bottom-[104px] min-[640px]:left-auto min-[640px]:w-[340px]"
    >
      <div className="flex items-center gap-2">
        <h2 id="judge-tour-title" className="m-0 min-w-0 flex-1 pl-1 font-display text-[20px] leading-tight text-ink">
          {t("tour.title")}
        </h2>
        <button
          type="button"
          className="inline-flex min-h-(--clay-target) min-w-11 shrink-0 items-center justify-center rounded-[10px] text-ink hover:bg-ground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          aria-label={t("tour.dismiss")}
          onClick={onDismiss}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
        <li>
          <button type="button" className={STEP} data-tour-step="ask" onClick={onAsk}>
            <Icon>
              <path d="M4 5h16v11H9l-5 4z" />
            </Icon>
            <span>{t("tour.ask")}</span>
          </button>
        </li>
        <li>
          <button type="button" className={STEP} data-tour-step="mutate" onClick={onMutate}>
            <Icon>
              <circle cx="8" cy="12" r="4" />
              <circle cx="17" cy="12" r="3" />
            </Icon>
            <span>{t("tour.mutate")}</span>
          </button>
        </li>
        <li>
          <button type="button" className={STEP} data-tour-step="visual" onClick={onVisual}>
            <Icon>
              <path d="M12 3c5 0 9 3.6 9 8 0 2.8-2.2 4-4.5 4H14a2 2 0 0 0-1.5 3.3c.6.8 0 2.7-1.5 2.7-5 0-8-3.6-8-9s4-9 9-9z" />
            </Icon>
            <span>{t("tour.visual")}</span>
          </button>
        </li>
      </ul>
      {needsApp && (
        <p role="status" className="mt-2 px-3 font-ui text-[0.8125rem] text-muted">
          {t("tour.needs-app")}
        </p>
      )}
    </section>
  );
}
