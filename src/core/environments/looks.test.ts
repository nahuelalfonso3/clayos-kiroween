import { describe, expect, it } from "vitest";
import { learnLook, lookFor } from "./looks";
import type { EnvironmentState, LookChoice } from "./types";

const AT = "2026-11-24T21:30:00Z";

const state = (over: Partial<EnvironmentState> = {}): EnvironmentState => ({
  current: "everyday",
  since: "2026-11-24T00:00:00Z",
  pin: null,
  hold: null,
  homeLook: null,
  lookHabits: {},
  appRules: {},
  ...over,
});

const choice = (generationId: string): LookChoice => ({ generationId, setAt: "2026-11-01T00:00:00Z", by: "look-change" });

describe("lookFor", () => {
  it("defaults to Arcilla viva, Library and Dusk", () => {
    const s = state();
    expect(lookFor(s, "everyday")).toBe("visual-arcilla-viva");
    expect(lookFor(s, "morning")).toBe("visual-arcilla-viva");
    expect(lookFor(s, "study")).toBe("visual-library");
    expect(lookFor(s, "night")).toBe("visual-dusk");
  });

  it("returns learned values", () => {
    const s = state({
      homeLook: choice("visual-home"),
      lookHabits: { study: choice("visual-s"), night: choice("visual-n") },
    });
    expect(lookFor(s, "everyday")).toBe("visual-home");
    expect(lookFor(s, "morning")).toBe("visual-home");
    expect(lookFor(s, "study")).toBe("visual-s");
    expect(lookFor(s, "night")).toBe("visual-n");
  });
});

describe("learnLook", () => {
  it("writes Night's Look_Habit during Night and returns what it replaced", () => {
    const old = choice("visual-old");
    const s = state({ current: "night", lookHabits: { night: old } });
    const out = learnLook(s, "visual-new", AT, "edit");
    expect(out.state.lookHabits.night).toEqual({ generationId: "visual-new", setAt: AT, by: "edit" });
    expect(out.state.homeLook).toBeNull();
    expect(out.replaced).toEqual({ slot: "night", previous: old });
    expect(s.lookHabits.night).toBe(old);
  });

  it("returns a null previous when Night had nothing learned", () => {
    const out = learnLook(state({ current: "night" }), "visual-new", AT, "look-change");
    expect(out.replaced).toEqual({ slot: "night", previous: null });
  });

  it("writes the Home_Look during Morning", () => {
    const old = choice("visual-old");
    const s = state({ current: "morning", homeLook: old });
    const out = learnLook(s, "visual-new", AT, "look-change");
    expect(out.state.homeLook).toEqual({ generationId: "visual-new", setAt: AT, by: "look-change" });
    expect(out.state.lookHabits).toEqual({});
    expect(out.replaced).toEqual({ slot: "home", previous: old });
  });
});
