import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { tourReducer, type TourAction, type TourRecord } from "./tour-state";

// Feature: clayos-judges, Property 2: A dismissed tour reappears only when reopened
describe("Property 2: A dismissed tour reappears only when reopened", () => {
  it("keeps the card hidden after a dismissal until a reopened action", () => {
    // **Validates: Requirements 7.6, 7.7**
    fc.assert(
      fc.property(
        fc.array(
          fc.constantFrom<TourAction>(
            "osOpened",
            "profileSwitched",
            "stepPressed",
            "dismissed",
            "reopened",
          ),
        ),
        (actions) => {
          let record: TourRecord = { dismissed: false };
          let everDismissed = false;
          // true when a `dismissed` occurred and no `reopened` followed it yet
          let hiddenByDismissal = false;
          let prevVisible = true;

          for (const action of actions) {
            const state = tourReducer(record, action);

            if (action === "dismissed") {
              everDismissed = true;
              hiddenByDismissal = true;
            } else if (action === "reopened" && everDismissed) {
              hiddenByDismissal = false;
            }

            if (everDismissed) {
              // Visible only if a reopened came after the latest dismissed.
              if (state.cardVisible) expect(hiddenByDismissal).toBe(false);
              // Non-reopening actions never turn a hidden card visible.
              if (
                !prevVisible &&
                (action === "osOpened" ||
                  action === "profileSwitched" ||
                  action === "stepPressed")
              ) {
                expect(state.cardVisible).toBe(false);
              }
            }

            prevVisible = state.cardVisible;
            record = { dismissed: state.dismissed };
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
