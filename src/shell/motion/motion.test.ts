// @vitest-environment jsdom
import gsap from "gsap";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  animateBlockIn,
  animateWindowClose,
  animateWindowOpen,
  currentMotionDurationMs,
  MOTION_EASE,
  WINDOW_SCALE_FROM,
} from "./motion";

function mockMatchMedia(reduce: boolean): void {
  const fn = (query: string) => ({
    matches: reduce && query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  });
  Object.defineProperty(window, "matchMedia", { value: fn, configurable: true, writable: true });
  Object.defineProperty(globalThis, "matchMedia", { value: fn, configurable: true, writable: true });
}

let el: HTMLElement;

beforeEach(() => {
  el = document.createElement("div");
  document.body.append(el);
});

afterEach(() => {
  vi.restoreAllMocks();
  el.remove();
});

describe("animateWindowOpen", () => {
  it("scales from 0.96 and fades in with the genome duration and power2.out", () => {
    mockMatchMedia(false);
    const spy = vi.spyOn(gsap, "fromTo");
    animateWindowOpen(el, 300);
    const [, from, to] = spy.mock.calls[0] as unknown as [unknown, gsap.TweenVars, gsap.TweenVars];
    expect(from).toEqual({ scale: WINDOW_SCALE_FROM, opacity: 0 });
    expect(to).toMatchObject({ scale: 1, opacity: 1, duration: 0.3, ease: MOTION_EASE });
  });

  it("animates opacity only under reduced motion", () => {
    mockMatchMedia(true);
    const spy = vi.spyOn(gsap, "fromTo");
    animateWindowOpen(el, 240);
    const [, from] = spy.mock.calls[0] as unknown as [unknown, gsap.TweenVars];
    expect(from).toEqual({ opacity: 0 });
    expect(from).not.toHaveProperty("scale");
  });
});

describe("animateWindowClose", () => {
  it("plays the reverse and resolves only after it finishes", async () => {
    mockMatchMedia(false);
    const spy = vi.spyOn(gsap, "to");
    let done = false;
    const p = animateWindowClose(el, 60).then(() => {
      done = true;
    });
    const vars = spy.mock.calls[0]?.[1] as gsap.TweenVars;
    expect(vars).toMatchObject({ scale: WINDOW_SCALE_FROM, opacity: 0, duration: 0.06, ease: MOTION_EASE });
    expect(done).toBe(false);
    await p;
    expect(done).toBe(true);
  });

  it("closes with opacity only under reduced motion", async () => {
    mockMatchMedia(true);
    const spy = vi.spyOn(gsap, "to");
    await animateWindowClose(el, 30);
    const vars = spy.mock.calls[0]?.[1] as gsap.TweenVars;
    expect(vars.opacity).toBe(0);
    expect(vars).not.toHaveProperty("scale");
  });
});

describe("animateBlockIn", () => {
  it("fades opacity 0 to 1 with the delay and duration in seconds", () => {
    mockMatchMedia(false);
    const spy = vi.spyOn(gsap, "fromTo");
    animateBlockIn(el, 240, 80);
    const [, from, to] = spy.mock.calls[0] as unknown as [unknown, gsap.TweenVars, gsap.TweenVars];
    expect(from).toEqual({ opacity: 0 });
    expect(to).toMatchObject({ opacity: 1, duration: 0.24, delay: 0.08, ease: MOTION_EASE });
  });
});

describe("currentMotionDurationMs", () => {
  it("reads the genome duration from the CSS variable and falls back to 240", () => {
    expect(currentMotionDurationMs(el)).toBe(240);
    el.style.setProperty("--clay-motion-duration-ms", "180");
    expect(currentMotionDurationMs(el)).toBe(180);
  });
});
