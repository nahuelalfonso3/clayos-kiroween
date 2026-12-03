// @vitest-environment jsdom
import gsap from "gsap";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  animateBlockIn,
  animateExtinction,
  animateIconAppear,
  animateMitosis,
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

describe("animateIconAppear", () => {
  it("scales from 0.9 and fades in with the genome duration", () => {
    mockMatchMedia(false);
    const spy = vi.spyOn(gsap, "fromTo");
    animateIconAppear(el, 200);
    const [, from, to] = spy.mock.calls[0] as unknown as [unknown, gsap.TweenVars, gsap.TweenVars];
    expect(from).toEqual({ scale: 0.9, opacity: 0 });
    expect(to).toMatchObject({ scale: 1, opacity: 1, duration: 0.2, ease: MOTION_EASE });
  });

  it("is a fade only under reduced motion", () => {
    mockMatchMedia(true);
    const spy = vi.spyOn(gsap, "fromTo");
    animateIconAppear(el, 200);
    const [, from, to] = spy.mock.calls[0] as unknown as [unknown, gsap.TweenVars, gsap.TweenVars];
    expect(from).toEqual({ opacity: 0 });
    expect(to).toMatchObject({ opacity: 1 });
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

function overlay(): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg") as SVGSVGElement;
  svg.innerHTML =
    '<rect data-cell="incumbent"/><rect data-cell="candidate"/><rect data-waist="" x="70" width="60"/>';
  document.body.append(svg);
  return svg;
}

describe("animateMitosis", () => {
  it("separates the two cells with attr tweening and narrows the waist", async () => {
    mockMatchMedia(false);
    const svg = overlay();
    const spy = vi.spyOn(gsap, "fromTo");
    await animateMitosis(svg, { durationMs: 20 });
    // Timeline-driven tweens are created on the timeline, so check the end state.
    expect(svg.querySelector('[data-cell="candidate"]')?.getAttribute("x")).toBe("104");
    expect(svg.querySelector('[data-cell="incumbent"]')?.getAttribute("width")).toBe("96");
    expect(Number(svg.querySelector("[data-waist]")?.getAttribute("width"))).toBe(0);
    expect(spy).not.toHaveBeenCalled();
    svg.remove();
  });

  it("only fades under reduced motion", async () => {
    mockMatchMedia(true);
    const svg = overlay();
    const spy = vi.spyOn(gsap, "fromTo");
    await animateMitosis(svg, { durationMs: 20 });
    const [, from] = spy.mock.calls[0] as unknown as [unknown, gsap.TweenVars];
    expect(from).toEqual({ opacity: 0 });
    expect(svg.querySelector('[data-cell="candidate"]')?.getAttribute("x")).toBeNull();
    svg.remove();
  });
});

describe("animateExtinction", () => {
  it("sinks and fades out, resolving at the end", async () => {
    mockMatchMedia(false);
    el.style.setProperty("--clay-motion-duration-ms", "20");
    document.documentElement.style.setProperty("--clay-motion-duration-ms", "20");
    await animateExtinction(el, null);
    expect(Number(el.style.opacity)).toBe(0);
    document.documentElement.style.removeProperty("--clay-motion-duration-ms");
  });

  it("fades only under reduced motion", async () => {
    mockMatchMedia(true);
    document.documentElement.style.setProperty("--clay-motion-duration-ms", "20");
    const spy = vi.spyOn(gsap, "to");
    await animateExtinction(el, null);
    const vars = spy.mock.calls[0]?.[1] as gsap.TweenVars;
    expect(vars.opacity).toBe(0);
    expect(vars).not.toHaveProperty("scale");
    document.documentElement.style.removeProperty("--clay-motion-duration-ms");
  });
});

describe("currentMotionDurationMs", () => {
  it("reads the genome duration from the CSS variable and falls back to 240", () => {
    expect(currentMotionDurationMs(el)).toBe(240);
    el.style.setProperty("--clay-motion-duration-ms", "180");
    expect(currentMotionDurationMs(el)).toBe(180);
  });
});
