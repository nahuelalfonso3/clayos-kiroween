import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from "react";
import type { Dispatch, PointerEvent as ReactPointerEvent, RefObject } from "react";
import {
  NARROW,
  initDesktop,
  windowReducer,
  type DesktopState,
  type WindowAction,
} from "./window-manager";
import { isDoublePress, type PressSample } from "./double-press";
import { animateWindowMinimize } from "../motion/motion";

/** Distance from a Work_Area edge, in px, within which a released drag snaps. */
export const SNAP_DISTANCE = 16;

/** Movement, in px, before a press on a maximized Title_Bar becomes a drag. */
const DRAG_THRESHOLD = 4;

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
  /** Animates the window toward its Dock tile, then minimizes it. */
  minimize: (id: string) => Promise<void>;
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

  const lastTapRef = useRef<{ id: string; sample: PressSample } | null>(null);

  const startDrag = useCallback(
    (kind: DragKind, id: string, event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const win = stateRef.current.windows.find((w) => w.id === id);
      if (!win) return;
      cleanupRef.current?.();

      const el = event.currentTarget;
      const { pointerId } = event;
      let startX = event.clientX;
      let startY = event.clientY;
      const pressX = event.clientX;
      const pressY = event.clientY;
      const bar = el.getBoundingClientRect();
      const ratio = bar.width > 0 ? Math.min(Math.max((pressX - bar.left) / bar.width, 0), 1) : 0.5;
      const wasMaximized = kind === "move" && win.state === "maximized";
      let origin = { x: win.x, y: win.y, width: win.width, height: win.height };
      let moved = false;
      // After a maximized window is restored under the pointer, wait for the new rect, then follow.
      let rebase: { x: number; y: number } | null = null;
      let restored = false;

      try {
        el.setPointerCapture?.(pointerId);
      } catch {
        // The pointer is already gone; the drag simply ends on the next event.
      }

      const onMove = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return;
        if (wasMaximized && !restored) {
          if (Math.hypot(e.clientX - pressX, e.clientY - pressY) <= DRAG_THRESHOLD) return;
          const area = workAreaRef.current?.getBoundingClientRect();
          moved = true;
          restored = true;
          rebase = { x: e.clientX, y: e.clientY };
          dispatch({
            type: "restoreUnder",
            id,
            px: e.clientX - (area?.left ?? 0),
            py: e.clientY - (area?.top ?? 0),
            ratio,
          });
          return;
        }
        if (rebase) {
          const now = stateRef.current.windows.find((w) => w.id === id);
          if (!now || now.state === "maximized") return;
          origin = { x: now.x, y: now.y, width: now.width, height: now.height };
          startX = rebase.x;
          startY = rebase.y;
          rebase = null;
        }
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
        el.removeEventListener("pointermove", onMove);
        el.removeEventListener("pointerup", onUp);
        el.removeEventListener("pointercancel", onCancel);
        el.removeEventListener("lostpointercapture", onCancel);
        try {
          if (el.hasPointerCapture?.(pointerId)) el.releasePointerCapture(pointerId);
        } catch {
          // Already released.
        }
        if (cleanupRef.current === stop) cleanupRef.current = null;
      };

      const onUp = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return;
        stop();
        if (kind !== "move") return;
        if (!moved) {
          // A tap. Two taps on the same Title_Bar make a double press.
          const sample: PressSample = { target: el, clientX: e.clientX, clientY: e.clientY, timeStamp: e.timeStamp };
          const prev = lastTapRef.current;
          if (prev && prev.id === id && isDoublePress(prev.sample, sample)) {
            lastTapRef.current = null;
            dispatch({ type: "toggleMaximize", id });
          } else {
            lastTapRef.current = { id, sample };
          }
          return;
        }
        lastTapRef.current = null;
        if (wasMaximized) return; // no edge snapping for a drag that started maximized
        const area = workAreaRef.current?.getBoundingClientRect();
        if (!area || area.width < NARROW) return;
        const px = e.clientX - area.left;
        if (px <= SNAP_DISTANCE) dispatch({ type: "snap", id, side: "left" });
        else if (px >= area.width - SNAP_DISTANCE) dispatch({ type: "snap", id, side: "right" });
      };

      const onCancel = (e: PointerEvent) => {
        if (e.pointerId === pointerId) stop();
      };

      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerup", onUp);
      el.addEventListener("pointercancel", onCancel);
      el.addEventListener("lostpointercapture", onCancel);
      cleanupRef.current = stop;
    },
    [],
  );

  const minimize = useCallback(async (id: string) => {
    const escaped = id.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
    const el = workAreaRef.current?.querySelector<HTMLElement>(`[data-window-id="${escaped}"]`) ?? null;
    const tile = globalThis.document?.querySelector<HTMLElement>(`[data-app-tile-id="${escaped}"]`) ?? null;
    if (el) await animateWindowMinimize(el, tile);
    dispatch({ type: "minimize", id });
  }, []);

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

  return { state, dispatch, workAreaRef, startMove, startResize, minimize };
}
