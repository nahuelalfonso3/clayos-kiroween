import { describe, expect, it } from "vitest";
import { fixedClock, scriptedClock, systemClock } from "./clock";

// Unit tests for the injectable clocks (Requirements 12.1, 12.4).
// Dates are built with explicit arguments so the determinism scan stays quiet.

const T0 = "2026-01-01T00:00:00Z";
const T1 = "2026-01-02T12:30:00Z";
const T2 = "2026-01-03T23:59:59Z";

describe("fixedClock", () => {
  it("returns the instant it was given", () => {
    const instant = new Date(T0);
    const clock = fixedClock(instant);

    expect(clock.now()).toEqual(instant);
    expect(clock.now().toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });

  it("returns the same instant on every call", () => {
    const clock = fixedClock(new Date(T1));

    const first = clock.now().getTime();
    for (let i = 0; i < 5; i += 1) {
      expect(clock.now().getTime()).toBe(first);
    }
  });

  it("returns a fresh Date each call, so mutating one does not affect the clock", () => {
    const clock = fixedClock(new Date(T0));

    const first = clock.now();
    first.setUTCFullYear(1999);
    const second = clock.now();

    expect(second).not.toBe(first);
    expect(second.toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });

  it("copies the instant on the way in, so mutating the source does not affect the clock", () => {
    const source = new Date(T0);
    const clock = fixedClock(source);

    source.setUTCFullYear(1999);

    expect(clock.now().toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });
});

describe("scriptedClock", () => {
  it("returns the instants in the order given", () => {
    const clock = scriptedClock([new Date(T0), new Date(T1), new Date(T2)]);

    expect(clock.now().toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(clock.now().toISOString()).toBe("2026-01-02T12:30:00.000Z");
    expect(clock.now().toISOString()).toBe("2026-01-03T23:59:59.000Z");
  });

  it("keeps returning the last instant once the list is exhausted", () => {
    const clock = scriptedClock([new Date(T0), new Date(T1)]);

    clock.now();
    clock.now();

    for (let i = 0; i < 5; i += 1) {
      expect(clock.now().toISOString()).toBe("2026-01-02T12:30:00.000Z");
    }
  });

  it("with a single instant, returns it on every call", () => {
    const clock = scriptedClock([new Date(T2)]);

    for (let i = 0; i < 3; i += 1) {
      expect(clock.now().toISOString()).toBe("2026-01-03T23:59:59.000Z");
    }
  });

  it("rejects an empty list with a RangeError", () => {
    expect(() => scriptedClock([])).toThrow(RangeError);
  });

  it("returns a fresh Date each call, so mutating one does not affect the clock", () => {
    const clock = scriptedClock([new Date(T0), new Date(T1)]);

    const first = clock.now();
    first.setUTCFullYear(1999);

    // The next call returns the second scripted instant, untouched.
    expect(clock.now().toISOString()).toBe("2026-01-02T12:30:00.000Z");

    // Once exhausted, mutating the returned last instant does not leak either.
    const last = clock.now();
    last.setUTCFullYear(1999);
    expect(clock.now().toISOString()).toBe("2026-01-02T12:30:00.000Z");
  });

  it("copies the list and its dates on the way in", () => {
    const first = new Date(T0);
    const second = new Date(T1);
    const list = [first, second];
    const clock = scriptedClock(list);

    first.setUTCFullYear(1999);
    list.length = 0;

    expect(clock.now().toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(clock.now().toISOString()).toBe("2026-01-02T12:30:00.000Z");
  });
});

describe("systemClock", () => {
  it("returns a valid, fresh Date on each call", () => {
    const first = systemClock.now();
    const second = systemClock.now();

    expect(first).toBeInstanceOf(Date);
    expect(Number.isNaN(first.getTime())).toBe(false);
    expect(second).not.toBe(first);
  });
});
