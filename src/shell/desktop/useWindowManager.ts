import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from "react";
import type { Dispatch, PointerEvent as ReactPointerEvent, RefObject } from "react";
import {
  NARROW,
  initDesktop,
  windowReducer,
  type DesktopState,
  type WindowAction,
} from "./window-manager";

/** Distance from a Work_Area edge, in px, within which a released drag snaps. */
export const SNAP_DISTANCE = 16;

type DragKind = "move" | "resize";

export interface WindowManagerApi {
  state: DesktopState;
  dispatch: Dispatch<WindowAction>;
  /** Attach to the Work_Area element; its size feeds `viewportResize`. */
  workAreaRef: RefObject<HTMLDivElement | null>;
  /** Pointer-down handler for a window's Title_Bar. */
  startMove: (id: string, event: ReactPointerEvent<HTMLElement>) => void;
  /** Pointer-down handler for a window's Resize_Handle. */
  startResize: (id: string, event: ReactPointerEvent<HTMLElement>) => void;
}

/**
 * React binding for the window reducer. It measures the Work_Area and turns
 * pointer drags into reducer actions. All geometry (clamping, minimum size,
 * snapping rectangles) stays in the reducer; nothing is animated while dragging.
 */
export function useWindowManager(): WindowManagerApi {
  const [state, dispatch] = useReducer(windowReducer, undefined, () =>
    initDesktop({ width: 0, height: 0 }),
  );
  const workAreaRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const cleanupRef = useRef<(() => void) | null>(null);

  // Measure the Work_Area now and on every size change.
  useLayoutEffect(() => {
    const el = workAreaRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      dispatch({ type: "viewportResize", work: { width: rect.width, height: rect.height } });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) dispatch({ type: "viewportResize", work: { width: box.width, height: box.height } });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Drop any drag still in progress on unmount.
  useEffect(() => () => cleanupRef.current?.(), []);

  const startDrag = useCallback(
    (kind: DragKind, id: string, event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const win = stateRef.current.windows.find((w) => w.id === id);
      if (!win) return;
      cleanupRef.current?.();

      const { pointerId, clientX: startX, clientY: startY } = event;
      const origin = { x: win.x, y: win.y, width: win.width, height: win.height };
      let moved = false;

      const onMove = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (dx !== 0 || dy !== 0) moved = true;
        if (kind === "move") {
          dispatch({ type: "moveTo", id, x: origin.x + dx, y: origin.y + dy });
        } else {
          dispatch({ type: "resizeTo", id, width: origin.width + dx, height: origin.height + dy });
        }
      };

      const stop = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        cleanupRef.current = null;
      };

      const onUp = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return;
        stop();
        if (kind !== "move" || !moved) return;
        const area = workAreaRef.current?.getBoundingClientRect();
        if (!area || area.width < NARROW) return;
        const px = e.clientX - area.left;
        if (px <= SNAP_DISTANCE) dispatch({ type: "snap", id, side: "left" });
        else if (px >= area.width - SNAP_DISTANCE) dispatch({ type: "snap", id, side: "right" });
      };

      const onCancel = (e: PointerEvent) => {
        if (e.pointerId === pointerId) stop();
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      cleanupRef.current = stop;
    },
    [],
  );

  const startMove = useCallback(
    (id: string, event: ReactPointerEvent<HTMLElement>) => startDrag("move", id, event),
    [startDrag],
  );
  const startResize = useCallback(
    (id: string, event: ReactPointerEvent<HTMLElement>) => {
      event.stopPropagation();
      event.preventDefault();
      startDrag("resize", id, event);
    },
    [startDrag],
  );

  return { state, dispatch, workAreaRef, startMove, startResize };
}
