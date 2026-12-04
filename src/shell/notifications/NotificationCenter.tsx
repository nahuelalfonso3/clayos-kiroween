import { useState } from "react";
import { useI18n } from "../i18n/I18nProvider";
import { visible, type ShellNotification } from "./notifications";

/**
 * Notification center (Requirements 8.1 to 8.9).
 *
 * A controlled component: the shell owns the list (newest first, see
 * `notifications.ts`) and handles `onDismiss` and `onUndo`. It shows the three
 * newest cards at the top right of the Work_Area, above every window, and
 * announces each title and reason through a polite live region.
 */
export interface NotificationCenterProps {
  readonly notifications: readonly ShellNotification[];
  readonly onDismiss: (id: string) => void;
  /** The shell runs the notification's undo action and removes it. */
  readonly onUndo: (id: string) => void;
}


const BUTTON =
  "inline-flex min-h-(--clay-target) min-w-11 items-center justify-center rounded-[10px] px-3 font-ui text-[0.8125rem] text-ink hover:bg-ground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function NotificationCard({
  notification,
  onDismiss,
  onUndo,
}: {
  readonly notification: ShellNotification;
  readonly onDismiss: (id: string) => void;
  readonly onUndo: (id: string) => void;
}) {
  const { t } = useI18n();
  const [explained, setExplained] = useState(false);
  const { id, title, reason, explanation, undo } = notification;
  const explanationId = `notification-${id}-explanation`;

  return (
    <li className="pointer-events-auto rounded-[14px] border border-border bg-surface p-3 shadow-(--clay-shadow-window)">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 py-2 pl-1">
          <p className="font-display text-[1.0625rem] leading-tight text-ink">{title}</p>
          <p className="mt-1 font-ui text-[0.8125rem] text-muted">{reason}</p>
        </div>
        <button
          type="button"
          className={`${BUTTON} shrink-0 px-0`}
          aria-label={t("notification.dismiss")}
          onClick={() => onDismiss(id)}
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
      {(undo || explanation) && (
        <div className="mt-1 flex flex-wrap gap-1">
          {undo && (
            <button type="button" className={`${BUTTON} text-accent`} onClick={() => onUndo(id)}>
              {t("notification.undo")}
            </button>
          )}
          {explanation && (
            <button
              type="button"
              className={BUTTON}
              aria-expanded={explained}
              aria-controls={explanationId}
              onClick={() => setExplained(true)}
            >
              {t("notification.why")}
            </button>
          )}
        </div>
      )}
      {explanation && explained && (
        <p id={explanationId} className="mt-1 px-1 font-ui text-[0.8125rem] text-ink">
          {explanation}
        </p>
      )}
    </li>
  );
}

export function NotificationCenter({ notifications, onDismiss, onUndo }: NotificationCenterProps) {
  const { t } = useI18n();
  const shown = visible(notifications);

  return (
    <>
      <div
        role="region"
        aria-label={t("notification.region")}
        className="pointer-events-none absolute top-[60px] right-3 z-[10000] w-[min(360px,calc(100%-24px))]"
      >
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {shown.map((n) => (
            <NotificationCard key={n.id} notification={n} onDismiss={onDismiss} onUndo={onUndo} />
          ))}
        </ul>
      </div>
      <div aria-live="polite" role="status" className="sr-only">
        {shown.map((n) => (
          <p key={n.id}>{`${n.title}. ${n.reason}`}</p>
        ))}
      </div>
    </>
  );
}
