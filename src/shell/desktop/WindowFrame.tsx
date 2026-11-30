import { useCallback, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { animateWindowClose, animateWindowOpen, currentMotionDurationMs } from "../motion/motion";
import type { Translator } from "../../i18n/translate";
import { ResizeHandle } from "./ResizeHandle";
import { TitleBar } from "./TitleBar";
import type { ManagedWindow } from "./window-manager";

export interface WindowFrameProps {
  window: ManagedWindow;
  title: string;
  generationLabel?: string;
  /** Optional one-sentence reason this genome version survived. */
  survivalReason?: string;
  focused: boolean;
  t: Translator;
  /** Controls drawn in the Title_Bar before the close button. */
  titleActions?: ReactNode;
  /** A line under the Title_Bar, such as the Trial meter. */
  trialLine?: ReactNode;
  /** Makes the content unreachable, as for the window that is not the Turn window. */
  inertContent?: boolean;
  onFocus: () => void;
  onClose: () => void;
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
  focused,
  t,
  titleActions,
  trialLine,
  inertContent,
  onFocus,
  onClose,
  onMoveStart,
  onResizeStart,
  children,
}: WindowFrameProps) {
  const ref = useRef<HTMLElement>(null);
  const closing = useRef(false);
  // Only appearance is animated: position, size, z-index and focus stay as the reducer sets them.
  useLayoutEffect(() => {
    if (ref.current) animateWindowOpen(ref.current, currentMotionDurationMs());
  }, []);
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
      onPointerDownCapture={() => {
        if (!focused) onFocus();
      }}
      style={{ left: win.x, top: win.y, width: win.width, height: win.height, zIndex: win.z }}
      className="absolute flex flex-col overflow-hidden rounded-window border border-border bg-surface text-ink shadow-(--clay-shadow-window)"
    >
      <TitleBar
        title={title}
        generationLabel={generationLabel}
        t={t}
        actions={titleActions}
        onClose={close}
        onDragStart={onMoveStart}
      />
      {trialLine ? <div className="shrink-0 border-b border-border px-4 py-2">{trialLine}</div> : null}
      <div
        inert={inertContent ? true : undefined}
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-5"
      >
        {children}
      </div>
      {survivalReason ? (
        <p className="shrink-0 border-t border-border px-4 py-2.5 text-[13px] text-muted">
          {survivalReason}
        </p>
      ) : null}
      <ResizeHandle title={title} t={t} onResizeStart={onResizeStart} />
    </section>
  );
}
