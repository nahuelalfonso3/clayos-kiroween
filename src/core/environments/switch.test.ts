import { describe, expect, it } from "vitest";
import {
  pinEnvironment,
  stepEnvironment,
  undoSwitch,
  unpinEnvironment,
  type StepContext,
} from "./switch";
import type { EnvironmentState } from "./types";

const noon = new Date("2026-11-24T12:00:00Z");
const ctx = (over: Partial<StepContext> = {}): StepContext => ({
  at: noon,
  timeZone: "UTC",
  blocks: [],
  switchId: "sw-1",
  ...over,
});
const state = (over: Partial<EnvironmentState> = {}): EnvironmentState => ({
  current: "everyday",
  since: "2026-11-24T08:00:00.000Z",
  pin: null,
  hold: null,
  homeLook: null,
  lookHabits: {},
  appRules: {},
  ...over,
});

describe("stepEnvironment", () => {
  it("emits no switch and keeps since when nothing changes", () => {
    const s = state();
    const r = stepEnvironment(s, ctx());
    expect(r.switch).toBeNull();
    expect(r.state.since).toBe(s.since);
    expect(r.state.current).toBe("everyday");
  });

  it("emits a switch and moves since when the Environment changes", () => {
    const r = stepEnvironment(state(), ctx({ at: new Date("2026-11-24T21:00:00Z") }));
    expect(r.switch).toMatchObject({ id: "sw-1", from: "everyday", to: "night", cause: "clock-night" });
    expect(r.state.since).toBe("2026-11-24T21:00:00.000Z");
    expect(r.switch?.undo).toEqual({ since: "2026-11-24T08:00:00.000Z", pin: null });
  });
});

describe("pin, unpin and undo", () => {
  it("undo of a pin switch clears the Pin", () => {
    const s = state();
    const r = pinEnvironment(s, "morning", ctx());
    expect(r.switch?.cause).toBe("pin");
    expect(r.state.pin).toBe("morning");
    const undone = undoSwitch(r.state, r.switch!);
    expect(undone.current).toBe("everyday");
    expect(undone.pin).toBeNull();
    expect(undone.since).toBe(s.since);
    expect(undone.hold).toEqual({ kept: "everyday", undone: "morning" });
  });

  it("undo of an unpin switch restores the Pin", () => {
    const pinned = state({ current: "night", pin: "night" });
    const r = unpinEnvironment(pinned, ctx());
    expect(r.switch?.cause).toBe("unpin");
    expect(r.switch?.values.unpinned).toBe("night");
    expect(r.state.pin).toBeNull();
    const undone = undoSwitch(r.state, r.switch!);
    expect(undone.current).toBe("night");
    expect(undone.pin).toBe("night");
  });

  it("a stale undo changes nothing", () => {
    const first = pinEnvironment(state(), "morning", ctx());
    const second = pinEnvironment(first.state, "night", ctx({ switchId: "sw-2" }));
    expect(undoSwitch(second.state, first.switch!)).toBe(second.state);
  });

  it("pinning clears a Hold", () => {
    const held = state({ hold: { kept: "everyday", undone: "night" } });
    const r = pinEnvironment(held, "study", ctx());
    expect(r.state.hold).toBeNull();
    expect(r.state.current).toBe("study");
  });
});

describe("determinism", () => {
  it("the same script twice gives deep-equal switches", () => {
    const run = () => {
      let s = state();
      const out = [];
      for (const [i, step] of [
        () => pinEnvironment(s, "study", ctx({ switchId: "a" })),
        () => unpinEnvironment(s, ctx({ switchId: "b", at: new Date("2026-11-24T21:30:00Z") })),
        () => stepEnvironment(s, ctx({ switchId: "c", at: new Date("2026-11-25T06:00:00Z") })),
      ].entries()) {
        void i;
        const r = step();
        s = r.state;
        out.push(r);
      }
      return out;
    };
    expect(run()).toEqual(run());
  });
});
