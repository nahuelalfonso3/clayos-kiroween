import { describe, expect, it, vi } from "vitest";
import type { SimulatedWeek } from "../../core/simulation/types";

const tweens = vi.hoisted(() => ({
  calls: [] as { from: number; to: number; durationSeconds: number }[],
  stops: { count: 0 },
}));

vi.mock("../motion/motion", () => ({
  animateNumber: (
    from: number,
    to: number,
    o: { durationSeconds: number; onUpdate: (v: number) => void; onComplete?: () => void },
  ) => {
    tweens.calls.push({ from, to, durationSeconds: o.durationSeconds });
    o.onUpdate((from + to) / 2);
    o.onUpdate(to);
    o.onComplete?.();
    return { stop: () => void tweens.stops.count++ };
  },
}));

import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { createSliderController, PLAY_DURATION_SECONDS } from "./slider-model";

const week = { start: "2025-03-03T00:00:00.000Z", end: "2025-03-10T00:00:00.000Z" } as SimulatedWeek;

const t = createTranslator(en);

describe("slider controller", () => {
  it("starts at the end, clamps, and has seven day ticks", () => {
    const c = createSliderController(week, { reducedMotion: false, t });
    expect(c.instant().toISOString()).toBe(week.end);
    c.setInstant(new Date("2000-01-01"));
    expect(c.instant().toISOString()).toBe(week.start);
    c.setInstant(new Date("2100-01-01"));
    expect(c.instant().toISOString()).toBe(week.end);
    c.setInstant(new Date("not a date"));
    expect(c.instant().toISOString()).toBe(week.end);
    const ticks = c.dayTicks();
    expect(ticks.map((d) => d.label)).toEqual(["Day 1", "Day 2", "Day 3", "Day 4", "Day 5", "Day 6", "Day 7"]);
    expect(ticks[0]?.at.toISOString()).toBe(week.start);
    expect(ticks[6]?.at.toISOString()).toBe("2025-03-09T00:00:00.000Z");
  });

  it("play advances to the end, also under reduced motion", () => {
    const c = createSliderController(week, { reducedMotion: true, t });
    c.setInstant(new Date(week.start));
    const frames: number[] = [];
    c.play((at) => frames.push(at.getTime()));
    expect(frames.length).toBeGreaterThan(1);
    expect(c.instant().toISOString()).toBe(week.end);
  });

  it("play sweeps from the instant to the end over 30 seconds, then is stopped (nothing left to pause)", () => {
    tweens.calls.length = 0;
    tweens.stops.count = 0;
    const c = createSliderController(week, { reducedMotion: false, t });
    const mid = new Date("2025-03-06T12:00:00.000Z");
    c.setInstant(mid);
    c.play(() => {});
    expect(PLAY_DURATION_SECONDS).toBe(30);
    expect(tweens.calls).toEqual([{ from: mid.getTime(), to: new Date(week.end).getTime(), durationSeconds: 30 }]);
    expect(c.instant().toISOString()).toBe(week.end);
    c.pause();
    expect(tweens.stops.count).toBe(0);
  });

  it("playing from the end starts the week again", () => {
    tweens.calls.length = 0;
    const c = createSliderController(week, { reducedMotion: false, t });
    c.play(() => {});
    expect(tweens.calls[0]?.from).toBe(new Date(week.start).getTime());
  });
});
