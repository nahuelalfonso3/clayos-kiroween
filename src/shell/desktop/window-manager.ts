/**
 * Window manager: a pure, deterministic reducer. No DOM, clock or randomness.
 * Total: unknown ids are ignored, bad numbers are clamped, it never throws.
 */

export interface WorkArea {
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type WindowState = "normal" | "maximized" | "minimized";

export interface ManagedWindow {
  id: string;
  kind: "app" | "placeholder";
  x: number;
  y: number;
  width: number;
  height: number;
  z: number;
  openOrder: number;
  state: WindowState;
  /** Rect to return to: set while maximized, and kept while minimized from maximized. */
  restoreRect: Rect | null;
}

export interface DesktopState {
  windows: ManagedWindow[];
  focusedId: string | null;
  work: WorkArea;
  nextZ: number;
  nextOpenOrder: number;
}

export type WindowAction =
  | { type: "open"; id: string; kind: ManagedWindow["kind"]; width?: number; fullHeight?: boolean }
  | { type: "focus"; id: string }
  | { type: "close"; id: string }
  | { type: "moveTo"; id: string; x: number; y: number }
  | { type: "resizeTo"; id: string; width: number; height: number }
  | { type: "minimize"; id: string }
  | { type: "toggleMaximize"; id: string }
  | { type: "restoreUnder"; id: string; px: number; py: number; ratio: number }
  | { type: "snap"; id: string; side: "left" | "right" }
  | { type: "sideBySide"; a: string; b: string }
  | { type: "rename"; from: string; to: string }
  | { type: "viewportResize"; work: WorkArea };

export const MIN_WIDTH = 320;
export const MIN_HEIGHT = 200;
export const CASCADE = 32;
export const NARROW = 640;
/** Left edge of the first window on wide work areas: clear of the Desktop_Icons column. */
export const ICON_COLUMN = 120;
/** Gap kept above and below a window opened at the full Work_Area height. */
export const EDGE_MARGIN = 16;

const DEFAULT_WIDTH = 560;
const DEFAULT_HEIGHT = 640;

/** Finite number or the fallback; keeps the reducer total on bad input. */
function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function between(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function cleanWork(work: WorkArea | undefined, fallback: WorkArea): WorkArea {
  return {
    width: Math.max(0, num(work?.width, fallback.width)),
    height: Math.max(0, num(work?.height, fallback.height)),
  };
}

/** Fit size to the minimum (or the Work_Area when smaller), then position inside the Work_Area. */
export function clampRect(work: WorkArea, rect: Rect): Rect {
  const { x, y, width, height } = rect;
  const w = between(width, Math.min(MIN_WIDTH, work.width), work.width);
  const h = between(height, Math.min(MIN_HEIGHT, work.height), work.height);
  return {
    width: w,
    height: h,
    x: between(x, 0, work.width - w),
    y: between(y, 0, work.height - h),
  };
}

/** Windows that are on screen (not minimized). */
export function visibleWindows(state: DesktopState): ManagedWindow[] {
  return state.windows.filter((w) => w.state !== "minimized");
}

function topVisibleId(windows: readonly ManagedWindow[]): string | null {
  return (
    windows
      .filter((w) => w.state !== "minimized")
      .reduce<ManagedWindow | undefined>((best, w) => (!best || w.z > best.z ? w : best), undefined)?.id ?? null
  );
}

function fullRect(work: WorkArea): Rect {
  return { x: 0, y: 0, width: work.width, height: work.height };
}

export function initDesktop(work: WorkArea): DesktopState {
  return {
    windows: [],
    focusedId: null,
    work: cleanWork(work, { width: 0, height: 0 }),
    nextZ: 1,
    nextOpenOrder: 1,
  };
}

function find(state: DesktopState, id: string): ManagedWindow | undefined {
  return state.windows.find((w) => w.id === id);
}

function replace(state: DesktopState, next: ManagedWindow): DesktopState {
  return { ...state, windows: state.windows.map((w) => (w.id === next.id ? next : w)) };
}

function focus(state: DesktopState, id: string): DesktopState {
  const win = find(state, id);
  if (!win) return state;
  if (state.focusedId === id && win.state !== "minimized") return state;
  let next: ManagedWindow = { ...win, z: state.nextZ };
  if (win.state === "minimized") {
    next = win.restoreRect
      ? { ...next, ...fullRect(state.work), state: "maximized" }
      : { ...next, ...clampRect(state.work, win), state: "normal" };
  }
  return {
    ...replace(state, next),
    focusedId: id,
    nextZ: state.nextZ + 1,
  };
}

function open(
  state: DesktopState,
  id: string,
  kind: ManagedWindow["kind"],
  preferredWidth?: number,
  fullHeight = false,
): DesktopState {
  if (typeof id !== "string") return state;
  if (find(state, id)) return focus(state, id);
  const safeKind = kind === "placeholder" ? "placeholder" : "app";
  const { work } = state;

  const latest = state.windows.reduce<ManagedWindow | undefined>(
    (best, w) => (!best || w.openOrder > best.openOrder ? w : best),
    undefined,
  );
  const originX = work.width < NARROW ? 0 : ICON_COLUMN;
  const x = latest ? latest.x + CASCADE : originX;
  const full = fullHeight || work.width < NARROW;
  const y = full ? EDGE_MARGIN : latest ? latest.y + CASCADE : CASCADE;
  const height = Math.max(
    MIN_HEIGHT,
    full ? work.height - 2 * EDGE_MARGIN : Math.min(DEFAULT_HEIGHT, work.height - 2 * EDGE_MARGIN),
  );
  const width = work.width < NARROW ? work.width : (preferredWidth ?? DEFAULT_WIDTH);

  const win: ManagedWindow = {
    id,
    kind: safeKind,
    ...clampRect(work, { x, y, width, height }),
    z: state.nextZ,
    openOrder: state.nextOpenOrder,
    state: "normal",
    restoreRect: null,
  };
  return {
    ...state,
    windows: [...state.windows, win],
    focusedId: id,
    nextZ: state.nextZ + 1,
    nextOpenOrder: state.nextOpenOrder + 1,
  };
}

function close(state: DesktopState, id: string): DesktopState {
  if (!find(state, id)) return state;
  const windows = state.windows.filter((w) => w.id !== id);
  let focusedId = state.focusedId;
  if (focusedId === id) {
    focusedId = topVisibleId(windows);
  }
  return { ...state, windows, focusedId };
}

/** Rect of the first or second half: left/right at full height, or top/bottom below NARROW. */
function half(work: WorkArea, index: 0 | 1): Rect {
  if (work.width >= NARROW) {
    const left = Math.floor(work.width / 2);
    return index === 0
      ? { x: 0, y: 0, width: left, height: work.height }
      : { x: left, y: 0, width: work.width - left, height: work.height };
  }
  const top = Math.floor(work.height / 2);
  return index === 0
    ? { x: 0, y: 0, width: work.width, height: top }
    : { x: 0, y: top, width: work.width, height: work.height - top };
}

export function windowReducer(state: DesktopState, action: WindowAction): DesktopState {
  try {
    switch (action.type) {
      case "open":
        return open(state, action.id, action.kind, action.width, action.fullHeight === true);
      case "focus":
        return focus(state, action.id);
      case "close":
        return close(state, action.id);
      case "moveTo": {
        const win = find(state, action.id);
        if (!win || win.state !== "normal") return state;
        return replace(state, {
          ...win,
          ...clampRect(state.work, {
            x: num(action.x, win.x),
            y: num(action.y, win.y),
            width: win.width,
            height: win.height,
          }),
        });
      }
      case "resizeTo": {
        const win = find(state, action.id);
        if (!win || win.state !== "normal") return state;
        return replace(state, {
          ...win,
          ...clampRect(state.work, {
            x: win.x,
            y: win.y,
            width: num(action.width, win.width),
            height: num(action.height, win.height),
          }),
        });
      }
      case "minimize": {
        const win = find(state, action.id);
        if (!win || win.state === "minimized") return state;
        const windows = state.windows.map((w) => (w.id === win.id ? { ...w, state: "minimized" as const } : w));
        const focusedId = state.focusedId === win.id ? topVisibleId(windows) : state.focusedId;
        return { ...state, windows, focusedId };
      }
      case "toggleMaximize": {
        const win = find(state, action.id);
        if (!win || win.state === "minimized") return state;
        if (win.state === "normal") {
          const saved: Rect = { x: win.x, y: win.y, width: win.width, height: win.height };
          return focus(
            replace(state, { ...win, ...fullRect(state.work), state: "maximized", restoreRect: saved }),
            win.id,
          );
        }
        const back = clampRect(state.work, win.restoreRect ?? win);
        return focus(replace(state, { ...win, ...back, state: "normal", restoreRect: null }), win.id);
      }
      case "restoreUnder": {
        const win = find(state, action.id);
        if (!win || win.state !== "maximized") return state;
        const size = clampRect(state.work, win.restoreRect ?? win);
        const width = state.work.width < NARROW ? state.work.width : size.width;
        const ratio = Math.min(Math.max(num(action.ratio, 0.5), 0), 1);
        const rect = clampRect(state.work, {
          x: num(action.px, 0) - ratio * width,
          y: num(action.py, 0) - 24,
          width,
          height: size.height,
        });
        return focus(replace(state, { ...win, ...rect, state: "normal", restoreRect: null }), win.id);
      }
      case "snap": {
        const win = find(state, action.id);
        if (!win) return state;
        const rect = half(state.work, action.side === "right" ? 1 : 0);
        return focus(replace(state, { ...win, ...rect, state: "normal", restoreRect: null }), action.id);
      }
      case "sideBySide": {
        const a = find(state, action.a);
        const b = find(state, action.b);
        if (!a || !b || a.id === b.id) return state;
        const next = replace(
          replace(state, { ...a, ...half(state.work, 0), state: "normal", restoreRect: null }),
          { ...b, ...half(state.work, 1), state: "normal", restoreRect: null },
        );
        return next;
      }
      case "rename": {
        if (typeof action.to !== "string" || !find(state, action.from) || find(state, action.to)) return state;
        return {
          ...state,
          windows: state.windows.map((w) => (w.id === action.from ? { ...w, id: action.to } : w)),
          focusedId: state.focusedId === action.from ? action.to : state.focusedId,
        };
      }
      case "viewportResize": {
        const work = cleanWork(action.work, state.work);
        return {
          ...state,
          work,
          windows: state.windows.map((w) => {
            if (w.state === "maximized" || (w.state === "minimized" && w.restoreRect)) {
              return { ...w, ...fullRect(work) };
            }
            if (w.state === "minimized") return w;
            return { ...w, ...clampRect(work, w) };
          }),
        };
      }
      default:
        return state;
    }
  } catch {
    return state;
  }
}
