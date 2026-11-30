import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  initDesktop,
  windowReducer,
  MIN_WIDTH,
  MIN_HEIGHT,
  NARROW,
  type DesktopState,
  type WindowAction,
  type WorkArea,
} from "./window-manager";

const IDS = ["a", "b", "c", "d"] as const;

const arbId = fc.constantFrom(...IDS);

/** Mostly realistic sizes, plus some below NARROW and below the minimum window size. */
const arbWorkArea: fc.Arbitrary<WorkArea> = fc.oneof(
  fc.record({ width: fc.integer({ min: 320, max: 2560 }), height: fc.integer({ min: 200, max: 1600 }) }),
  fc.record({ width: fc.integer({ min: 1, max: NARROW - 1 }), height: fc.integer({ min: 1, max: 1200 }) }),
  fc.record({ width: fc.integer({ min: 0, max: MIN_WIDTH - 1 }), height: fc.integer({ min: 0, max: MIN_HEIGHT - 1 }) }),
);

/** Targets that may be negative or far out of bounds. */
const arbCoord = fc.integer({ min: -5000, max: 5000 });

const arbGeometryActions: fc.Arbitrary<WindowAction[]> = fc.array(
  fc.oneof(
    fc.record({ type: fc.constant("moveTo" as const), id: arbId, x: arbCoord, y: arbCoord }),
    fc.record({ type: fc.constant("resizeTo" as const), id: arbId, width: arbCoord, height: arbCoord }),
    fc.record({ type: fc.constant("snap" as const), id: arbId, side: fc.constantFrom("left" as const, "right" as const) }),
    fc.record({ type: fc.constant("sideBySide" as const), a: arbId, b: arbId }),
    fc.record({ type: fc.constant("viewportResize" as const), work: arbWorkArea }),
  ),
  { maxLength: 40 },
);

function assertContained(state: DesktopState): void {
  const { work } = state;
  for (const w of state.windows) {
    expect(w.x).toBeGreaterThanOrEqual(0);
    expect(w.y).toBeGreaterThanOrEqual(0);
    expect(w.width).toBeGreaterThanOrEqual(0);
    expect(w.height).toBeGreaterThanOrEqual(0);
    expect(w.x + w.width).toBeLessThanOrEqual(work.width);
    expect(w.y + w.height).toBeLessThanOrEqual(work.height);
  }
}

describe("window geometry", () => {
  // Feature: clayos-desktop, Property 2: Windows stay inside the Work_Area
  // **Validates: Requirements 3.6**
  it("keeps every open window fully inside the Work_Area after every action", () => {
    fc.assert(
      fc.property(
        arbWorkArea,
        fc.integer({ min: 1, max: IDS.length }),
        arbGeometryActions,
        (work, openCount, actions) => {
          let state = initDesktop(work);
          for (const id of IDS.slice(0, openCount)) {
            state = windowReducer(state, { type: "open", id, kind: "app" });
          }
          assertContained(state);
          for (const action of actions) {
            state = windowReducer(state, action);
            assertContained(state);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
