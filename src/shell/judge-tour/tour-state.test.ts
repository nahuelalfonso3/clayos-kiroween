import { describe, expect, it } from "vitest";
import { initialTourState, tourReducer } from "./tour-state";

describe("tour state", () => {
  it("shows the card for a fresh record", () => {
    expect(initialTourState(null)).toEqual({ cardVisible: true, dismissed: false });
    expect(initialTourState({ dismissed: false }).cardVisible).toBe(true);
  });

  it("keeps the card visible when a step is pressed", () => {
    expect(tourReducer({ dismissed: false }, "stepPressed")).toEqual({
      cardVisible: true,
      dismissed: false,
    });
  });

  it("keeps the card hidden on osOpened after it was dismissed", () => {
    const afterDismiss = tourReducer({ dismissed: false }, "dismissed");
    expect(afterDismiss).toEqual({ cardVisible: false, dismissed: true });
    expect(tourReducer({ dismissed: afterDismiss.dismissed }, "osOpened")).toEqual({
      cardVisible: false,
      dismissed: true,
    });
  });

  it("shows the card on reopened with dismissed still true", () => {
    expect(tourReducer({ dismissed: true }, "reopened")).toEqual({
      cardVisible: true,
      dismissed: true,
    });
  });
});
