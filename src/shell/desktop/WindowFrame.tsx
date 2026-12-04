import { useCallback, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { animateWindowClose, animateWindowOpen, currentMotionDurationMs } from "../motion/motion";
import type { AccentToken } from "../../core/genome";
import { accentVars } from "../../core/genome";
import type { Translator } from "../../i18n/translate";
import { ResizeHandle } from "./ResizeHandle";
import { TitleBar } from "./TitleBar";
import type { ManagedWindow, WindowState } from "./window-manager";

export interface WindowFrameProps {
  window: ManagedWindow;
  title: string;
  generationLabel?: string;
  /** Optional one-sentence reason this genome version survived. */
  survivalReason?: string;
  /** Undoes the Selection that made this version the survivor; shown in the footer. */
  footerUndo?: () => void;
  focused: boolean;
  /** The app accent (a palette token); draws the header strip. */
  accent?: AccentToken;
  t: Translator;
  /** Controls drawn in the Title_Bar before the close button. */
  titleActions?: ReactNode;
  /** A line under the Title_Bar, such as the Trial meter. */
  trialLine?: ReactNode;
  /** Makes the content unreachable, as for the window that is not the Turn window. */
  inertContent?: boolean;
  onFocus: () => void;
  onClose: () => void;
  /** Window_State of this window; defaults to normal. */
  windowState?: WindowState;
  onMinimize?: () => void;
  onToggleMaximize?: () => void;
  onMoveStart: (event: ReactPointerEvent<HTMLElement>) => void;
  onResizeStart: (event: ReactPointerEvent<HTMLElement>) => void;
  children?: ReactNode;
}

/**
 * One window: fixed Title_Bar, vertically scrolling body, optional footer.
 * Position, size and z-index come straight from the reducer state.
 */
export function WindowFrame({
  window: win,
  title,
  generationLabel,
  survivalReason,
  footerUndo,
  focused,
  accent,
  t,
  titleActions,
  trialLine,
  inertContent,
  onFocus,
  onClose,
  windowState,
  onMinimize,
  onToggleMaximize,
  onMoveStart,
  onResizeStart,
  children,
}: WindowFrameProps) {
  const state = windowState ?? win.state ?? "normal";
  const minimized = state === "minimized";
  const maximized = state === "maximized";
  const ref = useRef<HTMLElement>(null);
  const closing = useRef(false);
  // Only appearance is animated: position, size, z-index and focus stay as the reducer sets them.
  useLayoutEffect(() => {
    if (ref.current) animateWindowOpen(ref.current, currentMotionDurationMs());
  }, []);
  // Restoring from minimized plays the open animation again.
  const wasMinimized = useRef(minimized);
  useLayoutEffect(() => {
    if (wasMinimized.current && !minimized && ref.current) {
      animateWindowOpen(ref.current, currentMotionDurationMs());
    }
    wasMinimized.current = minimized;
  }, [minimized]);
  const close = useCallback((): void => {
    if (closing.current) return;
    closing.current = true;
    const el = ref.current;
    if (!el) {
      onClose();
      return;
    }
    void animateWindowClose(el, currentMotionDurationMs()).then(onClose);
  }, [onClose]);
  return (
    <section
      ref={ref}
      aria-label={title}
      data-window-id={win.id}
      data-focused={focused ? "true" : "false"}
      data-window-state={state}
      hidden={minimized}
      inert={minimized ? true : undefined}
      onPointerDownCapture={() => {
        if (!focused) onFocus();
      }}
      style={{ left: win.x, top: win.y, width: win.width, height: win.height, zIndex: win.z }}
      className={`@container absolute ${minimized ? "hidden" : "flex"} flex-col overflow-hidden ${maximized ? "rounded-none" : "rounded-window"} border border-border bg-surface text-ink shadow-(--clay-shadow-window)`}
    >
      {accent ? (
        <div
          aria-hidden="true"
          data-window-accent={accent}
          className="h-1 shrink-0"
          style={{ background: accentVars(accent).strong }}
        />
      ) : null}
      <TitleBar
        title={title}
        generationLabel={generationLabel}
        t={t}
        actions={titleActions}
        onClose={close}
        onMinimize={onMinimize}
        onToggleMaximize={onToggleMaximize}
        onDragStart={onMoveStart}
      />
      {trialLine ? <div className="shrink-0 border-b border-border px-4 py-2">{trialLine}</div> : null}
      <div
        inert={inertContent ? true : undefined}
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-5"
      >
        {children}
      </div>
      {survivalReason || footerUndo ? (
        <div className="flex shrink-0 items-center gap-3 border-t border-border px-4 py-3 text-[0.8125rem] text-muted">
          {survivalReason ? <p className="min-w-0 flex-1">{survivalReason}</p> : <span className="flex-1" />}
          {footerUndo ? (
            <button
              type="button"
              onClick={footerUndo}
              className="flex h-11 shrink-0 cursor-pointer items-center rounded-control px-3 font-ui text-[0.875rem] text-accent hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
            >
              {t("notification.undo")}
            </button>
          ) : null}
        </div>
      ) : null}
      {maximized ? null : <ResizeHandle title={title} t={t} onResizeStart={onResizeStart} />}
    </section>
  );
}
