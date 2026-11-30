import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  initDesktop,
  windowReducer,
  MIN_WIDTH,
  MIN_HEIGHT,
  NARROW,
  type WindowAction,
  type WorkArea,
} from "./window-manager";

const IDS = ["a", "b", "c", "d", "e"] as const;
const arbId = fc.constantFrom(...IDS);

/** Positive work areas, including widths below NARROW and sizes below the minimum. */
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

const arbWindowAction: fc.Arbitrary<WindowAction> = fc.oneof(
  fc.record({
    type: fc.constant("open" as const),
    id: arbId,
    kind: fc.constantFrom("app" as const, "placeholder" as const),
  }),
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
);

const arbWindowActions = fc.array(arbWindowAction, { maxLength: 60 });

describe("window manager properties", () => {
  // Feature: clayos-desktop, Property 1: Window z-order and focus invariant
  it("keeps z-indexes distinct and focusedId on an open window after every action", () => {
    // **Validates: Requirements 2.10**
    fc.assert(
      fc.property(arbWorkArea, arbWindowActions, (work, actions) => {
        let state = initDesktop(work);
        for (const action of actions) {
          state = windowReducer(state, action);
          const zs = state.windows.map((w) => w.z);
          expect(new Set(zs).size).toBe(zs.length);
          if (state.focusedId !== null) {
            expect(state.windows.some((w) => w.id === state.focusedId)).toBe(true);
          }
        }
      }),
      { numRuns: 200 },
    );
  });
});
