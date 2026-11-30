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

function reducedFrom(): gsap.TweenVars {
  return isReducedMotion() ? { opacity: 0 } : { scale: WINDOW_SCALE_FROM, opacity: 0 };
}
