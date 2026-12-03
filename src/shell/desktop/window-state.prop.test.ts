import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  initDesktop,
  windowReducer,
  clampRect,
  MIN_WIDTH,
  MIN_HEIGHT,
  NARROW,
  type DesktopState,
  type ManagedWindow,
  type Rect,
  type WindowAction,
  type WorkArea,
} from "./window-manager";

// Same generators as window-manager.prop.test.ts (that file does not export them).
const arbId = fc.constantFrom("a", "b", "c", "d", "e");

const arbWorkArea: fc.Arbitrary<WorkArea> = fc.record({
  width: fc.oneof(
    fc.integer({ min: 1, max: MIN_WIDTH - 1 }),
    fc.integer({ min: MIN_WIDTH, max: NARROW - 1 }),
    fc.integer({ min: NARROW, max: 3000 }),
  ),
  height: fc.oneof(
    fc.integer({ min: 1, max: MIN_HEIGHT - 1 }),
    fc.integer({ min: MIN_HEIGHT, max: 2000 }),
  ),
});

const arbAction: fc.Arbitrary<WindowAction> = fc.oneof(
  fc.record({ type: fc.constant("open" as const), id: arbId, kind: fc.constantFrom("app" as const, "placeholder" as const) }),
  fc.record({ type: fc.constant("focus" as const), id: arbId }),
  fc.record({ type: fc.constant("close" as const), id: arbId }),
  fc.record({
    type: fc.constant("moveTo" as const),
    id: arbId,
    x: fc.integer({ min: -5000, max: 5000 }),
    y: fc.integer({ min: -5000, max: 5000 }),
  }),
  fc.record({
    type: fc.constant("resizeTo" as const),
    id: arbId,
    width: fc.integer({ min: -100, max: 5000 }),
    height: fc.integer({ min: -100, max: 5000 }),
  }),
  fc.record({ type: fc.constant("snap" as const), id: arbId, side: fc.constantFrom("left" as const, "right" as const) }),
  fc.record({ type: fc.constant("sideBySide" as const), a: arbId, b: arbId }),
  fc.record({ type: fc.constant("minimize" as const), id: arbId }),
  fc.record({ type: fc.constant("toggleMaximize" as const), id: arbId }),
  fc.record({
    type: fc.constant("restoreUnder" as const),
    id: arbId,
    px: fc.integer({ min: -3000, max: 6000 }),
    py: fc.integer({ min: -3000, max: 6000 }),
    ratio: fc.double({ min: 0, max: 1, noNaN: true }),
  }),
  fc.record({ type: fc.constant("viewportResize" as const), work: arbWorkArea }),
);

const rectOf = (w: ManagedWindow): Rect => ({ x: w.x, y: w.y, width: w.width, height: w.height });

interface Model {
  /** Restore_Rect: the rect saved when the window was maximized from normal. */
  r: Rect | null;
  /** Rect when minimized from normal. */
  m: Rect | null;
  minimizedFromMax: boolean;
}

const get = (s: DesktopState, id: string) => s.windows.find((w) => w.id === id);

describe("Window_State properties", () => {
  // Feature: clayos-os-layer, Property 2: Window_State keeps z-order, focus and the Restore_Rect
  it("keeps z-order, focus and the Restore_Rect through any sequence", () => {
    // **Validates: Requirements 3.9, 3.3, 3.4, 3.5, 3.7, 3.8**
    fc.assert(
      fc.property(arbWorkArea, fc.array(arbAction, { maxLength: 60 }), (work0, actions) => {
        let state = initDesktop(work0);
        const model = new Map<string, Model>();

        for (const action of actions) {
          const before = state;
          const ids = action.type === "sideBySide" ? [action.a] : "id" in action ? [action.id] : [];
          const target = ids[0] !== undefined ? get(before, ids[0]) : undefined;
          const m = target ? model.get(target.id) : undefined;

          state = windowReducer(before, action);
          const after = state;
          const work = after.work;
          const w = target ? get(after, target.id) : undefined;

          // Model updates and per-action expectations.
          switch (action.type) {
            case "open":
              if (!target) {
                model.set(action.id, { r: null, m: null, minimizedFromMax: false });
              } else if (target.state === "minimized" && m) {
                expectComeBack(w, m, work);
                m.minimizedFromMax = false;
              }
              break;
            case "focus":
              if (target?.state === "minimized" && m) {
                expectComeBack(w, m, work);
                m.minimizedFromMax = false;
              }
              break;
            case "close":
              model.delete(action.id);
              break;
            case "minimize":
              if (target && m && target.state !== "minimized") {
                if (target.state === "maximized") m.minimizedFromMax = true;
                else {
                  m.m = rectOf(target);
                  m.minimizedFromMax = false;
                }
              }
              break;
            case "toggleMaximize":
              if (target && m && target.state === "normal") {
                m.r = rectOf(target);
                expect(w?.state).toBe("maximized");
              } else if (target && m && target.state === "maximized") {
                expect(w?.state).toBe("normal");
                expect(w && rectOf(w)).toEqual(clampRect(work, m.r ?? rectOf(target)));
                m.r = null;
              }
              break;
            case "restoreUnder":
              if (target && m && target.state === "maximized") {
                const size = clampRect(work, m.r ?? rectOf(target));
                expect(w?.state).toBe("normal");
                expect(w?.height).toBe(size.height);
                expect(w?.width).toBe(work.width < NARROW ? work.width : size.width);
                m.r = null;
              }
              break;
            case "snap": {
              if (m) {
                m.r = null;
                m.minimizedFromMax = false;
              }
              break;
            }
            case "sideBySide":
              for (const id of [action.a, action.b]) {
                const mm = model.get(id);
                if (mm && action.a !== action.b && get(before, action.a) && get(before, action.b)) {
                  mm.r = null;
                  mm.minimizedFromMax = false;
                }
              }
              break;
            default:
              break;
          }

          // Universal invariants.
          const zs = after.windows.map((x) => x.z);
          expect(new Set(zs).size).toBe(zs.length);
          if (after.focusedId !== null) {
            const f = get(after, after.focusedId);
            expect(f).toBeDefined();
            expect(f?.state).not.toBe("minimized");
          }
        }
      }),
      { numRuns: 200 },
    );
  });
});

function expectComeBack(w: ManagedWindow | undefined, m: Model, work: WorkArea): void {
  expect(w).toBeDefined();
  if (!w) return;
  if (m.minimizedFromMax) {
    expect(w.state).toBe("maximized");
    expect(rectOf(w)).toEqual({ x: 0, y: 0, width: work.width, height: work.height });
  } else if (m.m) {
    expect(w.state).toBe("normal");
    expect(rectOf(w)).toEqual(clampRect(work, m.m));
  }
}
