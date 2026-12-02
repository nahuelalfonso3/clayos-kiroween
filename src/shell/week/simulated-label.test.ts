import { describe, expect, it } from "vitest";
import { DEMO_PROFILE_ID } from "../../core/store";
import { demoWeekActive, isSimulatedSpecimen } from "./simulated-label";

const seed = {
  id: "week-seed",
  kind: "seed",
  weekId: "w1",
  loadedAt: "2025-01-01T00:00:00.000Z",
  shiftDays: 3,
  genomeIds: ["spending-v2"],
};

describe("simulated-label", () => {
  it("is active only for the demo profile holding the seed for that week", () => {
    expect(demoWeekActive(DEMO_PROFILE_ID, [seed], "w1")).toBe(true);
    expect(demoWeekActive(DEMO_PROFILE_ID, [seed], "w2")).toBe(false);
    expect(demoWeekActive(DEMO_PROFILE_ID, [], "w1")).toBe(false);
    expect(demoWeekActive(DEMO_PROFILE_ID, [{ id: "x" }, null], "w1")).toBe(false);
    expect(demoWeekActive("own-0123456789abcdef", [seed], "w1")).toBe(false);
  });

  it("is false for an Own_Profile, a demo Profile with no seed and a stale week id", () => {
    expect(demoWeekActive("own-0123456789abcdef", [seed], "w1")).toBe(false);
    expect(demoWeekActive(DEMO_PROFILE_ID, [], "w1")).toBe(false);
    expect(demoWeekActive(DEMO_PROFILE_ID, [{ ...seed, weekId: "old" }], "w1")).toBe(false);
  });

  it("flags only genome ids the seed lists", () => {
    expect(isSimulatedSpecimen(seed, "spending-v2")).toBe(true);
    expect(isSimulatedSpecimen(seed, "spending-v3")).toBe(false);
    expect(isSimulatedSpecimen(null, "spending-v2")).toBe(false);
  });
});
