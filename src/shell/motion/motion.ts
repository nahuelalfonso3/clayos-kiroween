import gsap from "gsap";

/**
 * Window and block motion (Requirement 23). Every animation reads the current
 * Visual_Genome's `motion.durationMs`, uses `power2.out`, and goes through one
 * shared `gsap.matchMedia`: under `(prefers-reduced-motion: reduce)` only
 * opacity is animated, never scale or translation.
 */
export const MOTION_EASE = "power2.out";
export const WINDOW_SCALE_FROM = 0.96;
/** Gap between the entrances of consecutive new blocks (Requirement 21.3). */
export const BLOCK_STAGGER_MS = 40;
export const DEFAULT_DURATION_MS = 240;

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

let media: gsap.MatchMedia | null = null;
let mediaSource: unknown = null;
let reduced = false;

/** True while Reduced_Motion is set. Tracked by the shared `gsap.matchMedia`. */
function isReducedMotion(): boolean {
  if (globalThis.document?.documentElement.getAttribute("data-motion") === "reduced") return true;
  const source: unknown = typeof globalThis.matchMedia === "function" ? globalThis.matchMedia : null;
  if (source === null) return false;
  if (media === null || mediaSource !== source) {
    media?.revert();
    media = gsap.matchMedia();
    mediaSource = source;
    media.add({ reduce: REDUCED_QUERY }, (context) => {
      reduced = Boolean(context.conditions?.reduce);
      return () => {
        reduced = false;
      };
    });
  }
  return reduced;
}

/** The current genome's `motion.durationMs`, read from the CSS variable the Theme_Applier writes. */
export function currentMotionDurationMs(root: HTMLElement | undefined = globalThis.document?.documentElement): number {
  if (root === undefined) return DEFAULT_DURATION_MS;
  const raw = root.style.getPropertyValue("--clay-motion-duration-ms").trim();
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_DURATION_MS;
}

/** Scale 0.96 → 1 and opacity 0 → 1 (opacity only under Reduced_Motion). */
export function animateWindowOpen(el: HTMLElement, durationMs: number): gsap.core.Tween {
  const from: gsap.TweenVars = reducedFrom();
  return gsap.fromTo(
    el,
    from,
    { scale: 1, opacity: 1, duration: durationMs / 1000, ease: MOTION_EASE, clearProps: "transform,opacity" },
  );
}

export const ICON_SCALE_FROM = 0.9;

/** Scale 0.9 → 1 and opacity 0 → 1 for a new Desktop_Icon (opacity only under Reduced_Motion). */
export function animateIconAppear(el: HTMLElement, durationMs: number): gsap.core.Tween {
  const from: gsap.TweenVars = isReducedMotion() ? { opacity: 0 } : { scale: ICON_SCALE_FROM, opacity: 0 };
  return gsap.fromTo(
    el,
    from,
    { scale: 1, opacity: 1, duration: durationMs / 1000, ease: MOTION_EASE, clearProps: "transform,opacity" },
  );
}

/** The open animation in reverse. Resolves when it is done. */
export function animateWindowClose(el: HTMLElement, durationMs: number): Promise<void> {
  const to: gsap.TweenVars = reducedFrom();
  return new Promise<void>((resolve) => {
    gsap.to(el, {
      ...to,
      duration: durationMs / 1000,
      ease: MOTION_EASE,
      onComplete: () => resolve(),
      onInterrupt: () => resolve(),
    });
  });
}

/**
 * Minimize (Requirement 3.3): shrink and fade toward the window's Dock tile; only a fade
 * under Reduced_Motion. Resolves when done; the inline transform is cleared one frame later
 * so a later restore starts clean.
 */
export function animateWindowMinimize(el: HTMLElement, dockTile: HTMLElement | null): Promise<void> {
  const duration = currentMotionDurationMs() / 1000;
  return new Promise<void>((resolve) => {
    const clear = () => {
      const run = () => gsap.set(el, { clearProps: "transform,opacity" });
      if (typeof globalThis.requestAnimationFrame === "function") globalThis.requestAnimationFrame(run);
      else run();
    };
    const done = () => {
      resolve();
      clear();
    };
    if (isReducedMotion()) {
      gsap.to(el, { opacity: 0, duration, ease: MOTION_EASE, onComplete: done, onInterrupt: done });
      return;
    }
    let dx = 0;
    let dy = 0;
    if (dockTile !== null) {
      const from = el.getBoundingClientRect();
      const to = dockTile.getBoundingClientRect();
      dx = to.left + to.width / 2 - (from.left + from.width / 2);
      dy = to.top + to.height / 2 - (from.top + from.height / 2);
    }
    gsap.to(el, { x: dx, y: dy, scale: 0.1, opacity: 0, duration, ease: MOTION_EASE, onComplete: done, onInterrupt: done });
  });
}

/** Opacity 0 → 1 after `delayMs`. */
export function animateBlockIn(el: HTMLElement, durationMs: number, delayMs: number): void {
  isReducedMotion();
  gsap.fromTo(
    el,
    { opacity: 0 },
    {
      opacity: 1,
      duration: durationMs / 1000,
      delay: delayMs / 1000,
      ease: MOTION_EASE,
      clearProps: "opacity",
    },
  );
}

/** Overlay geometry, in the overlay's own viewBox units (see MitosisOverlay). */
export const MITOSIS_VIEWBOX = { width: 200, height: 100 } as const;
export const MITOSIS_CELL_WIDTH = 96;
export const MITOSIS_CELL_RADIUS = 18;
const MITOSIS_WAIST_WIDTH = 60;

/**
 * Mitosis (Requirements 12.5, 12.6): the two rounded rects of the overlay start fully
 * overlapped and are tweened apart with core GSAP `attr` tweening while the waist narrows.
 * Under Reduced_Motion the overlay only fades in. Resolves when the motion is done.
 */
export function animateMitosis(overlay: SVGSVGElement, opts: { durationMs: number }): Promise<void> {
  const duration = opts.durationMs / 1000;
  const incumbent = overlay.querySelector<SVGRectElement>('[data-cell="incumbent"]');
  const candidate = overlay.querySelector<SVGRectElement>('[data-cell="candidate"]');
  const waist = overlay.querySelector<SVGRectElement>("[data-waist]");
  const full = MITOSIS_VIEWBOX.width;
  const gap = full - 2 * MITOSIS_CELL_WIDTH;
  return new Promise<void>((resolve) => {
    const done = { onComplete: () => resolve(), onInterrupt: () => resolve() };
    if (isReducedMotion() || incumbent === null || candidate === null) {
      gsap.fromTo(overlay, { opacity: 0 }, { opacity: 1, duration, ease: MOTION_EASE, ...done });
      return;
    }
    const tl = gsap.timeline({ defaults: { duration, ease: MOTION_EASE }, ...done });
    tl.fromTo(
      incumbent,
      { attr: { x: 0, width: full, rx: MITOSIS_CELL_RADIUS } },
      { attr: { x: 0, width: MITOSIS_CELL_WIDTH, rx: MITOSIS_CELL_RADIUS } },
      0,
    );
    tl.fromTo(
      candidate,
      { attr: { x: 0, width: full, rx: MITOSIS_CELL_RADIUS } },
      { attr: { x: MITOSIS_CELL_WIDTH + gap, width: MITOSIS_CELL_WIDTH, rx: MITOSIS_CELL_RADIUS } },
      0,
    );
    if (waist !== null) {
      tl.fromTo(
        waist,
        { attr: { x: (full - MITOSIS_WAIST_WIDTH) / 2, width: MITOSIS_WAIST_WIDTH } },
        { attr: { x: full / 2, width: 0 } },
        0,
      );
    }
  });
}

/**
 * Extinction (Requirements 13.5, 14.4): desaturate to the fossil color, then sink toward
 * the Fossil_Record_Tile. Under Reduced_Motion the window only fades out. Resolves when done.
 */
export function animateExtinction(win: HTMLElement, dockTarget: HTMLElement | null): Promise<void> {
  const duration = currentMotionDurationMs() / 1000;
  return new Promise<void>((resolve) => {
    const done = { onComplete: () => resolve(), onInterrupt: () => resolve() };
    if (isReducedMotion()) {
      gsap.to(win, { opacity: 0, duration, ease: MOTION_EASE, ...done });
      return;
    }
    let dx = 0;
    let dy = 0;
    if (dockTarget !== null) {
      const from = win.getBoundingClientRect();
      const to = dockTarget.getBoundingClientRect();
      dx = to.left + to.width / 2 - (from.left + from.width / 2);
      dy = to.top + to.height / 2 - (from.top + from.height / 2);
    }
    const fossil = globalThis.document
      ? getComputedStyle(globalThis.document.documentElement).getPropertyValue("--clay-color-fossil").trim()
      : "";
    const tl = gsap.timeline({ defaults: { ease: MOTION_EASE }, ...done });
    tl.to(win, { filter: "grayscale(1)", ...(fossil ? { backgroundColor: fossil } : {}), duration: duration * 0.4 });
    tl.to(win, { x: dx, y: dy, scale: 0.1, opacity: 0, duration: duration * 0.6 });
  });
}

/**
 * Tweens a number from `from` to `to` linearly over `durationSeconds` (the Time_Slider
 * sweep, Requirement 13.4). It moves a number, not a layout property, so it is the same
 * under Reduced_Motion. `stop()` halts it without calling `onComplete`.
 */
export function animateNumber(
  from: number,
  to: number,
  opts: { durationSeconds: number; onUpdate: (value: number) => void; onComplete?: () => void },
): { stop: () => void } {
  const proxy = { value: from };
  const tween = gsap.to(proxy, {
    value: to,
    duration: opts.durationSeconds,
    ease: "none",
    onUpdate: () => opts.onUpdate(proxy.value),
    onComplete: () => {
      opts.onUpdate(to);
      opts.onComplete?.();
    },
  });
  return { stop: () => void tween.kill() };
}

function reducedFrom(): gsap.TweenVars {
  return isReducedMotion() ? { opacity: 0 } : { scale: WINDOW_SCALE_FROM, opacity: 0 };
}
