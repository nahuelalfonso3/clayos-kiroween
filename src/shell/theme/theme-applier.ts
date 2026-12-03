import gsap from "gsap";
import { toCssVariables, toWallpaperVariables, type VisualGenome } from "../../core/visual";

/**
 * Theme_Applier (Requirements 24.1 to 24.5). Applies a Visual_Genome by writing
 * its CSS variables onto a root element. Components never branch on the theme.
 */
export interface ApplyThemeOptions {
  /** Tween colors when a theme is already applied. Default true. */
  readonly animate?: boolean;
  /** Overrides the `prefers-reduced-motion: reduce` check. */
  readonly reducedMotion?: boolean;
}

export const THEME_TWEEN_SECONDS = 0.4;

const COLOR_PREFIX = "--clay-color-";
const HEX = /^#[0-9A-Fa-f]{6}$/;

const applied = new WeakSet<Element>();
const running = new WeakMap<Element, gsap.core.Tween>();

type StyledRoot = HTMLElement;

function prefersReducedMotion(): boolean {
  return (
    typeof globalThis.matchMedia === "function" &&
    globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function mix(from: string, to: string, t: number): string {
  const a = channels(from);
  const b = channels(to);
  return (
    "#" +
    a
      .map((v, i) =>
        Math.round(v + ((b[i] as number) - v) * t)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
      .toUpperCase()
  );
}

/** The re-theme tween still running on `root`, or `null` when none is. */
export function runningThemeTween(root: Element): gsap.core.Tween | null {
  return running.get(root) ?? null;
}

/** Writes `toCssVariables(genome)` onto `root`, tweening colors on a re-theme. */
export function applyTheme(
  root: StyledRoot,
  genome: VisualGenome,
  options: ApplyThemeOptions = {},
): void {
  const { animate = true, reducedMotion = prefersReducedMotion() } = options;
  const variables = toCssVariables(genome);
  const style = root.style;

  running.get(root)?.kill();
  running.delete(root);

  const retheme = animate && !reducedMotion && applied.has(root);
  applied.add(root);

  // The wallpaper variables reference the color variables by name, so they are written
  // after them and never tween on their own.
  const wallpaper = toWallpaperVariables(genome);
  const writeWallpaper = () => {
    for (const [name, value] of Object.entries(wallpaper)) style.setProperty(name, value);
  };

  if (!retheme) {
    for (const [name, value] of Object.entries(variables)) style.setProperty(name, value);
    writeWallpaper();
    return;
  }

  const tweens: Array<{ name: string; from: string; to: string }> = [];
  for (const [name, value] of Object.entries(variables)) {
    const from = style.getPropertyValue(name).trim();
    if (name.startsWith(COLOR_PREFIX) && HEX.test(from) && HEX.test(value) && from !== value) {
      tweens.push({ name, from, to: value });
    } else {
      style.setProperty(name, value);
    }
  }
  writeWallpaper();
  if (tweens.length === 0) return;

  const progress = { t: 0 };
  const tween = gsap.to(progress, {
    t: 1,
    duration: THEME_TWEEN_SECONDS,
    ease: "power2.out",
    onUpdate: () => {
      for (const { name, from, to } of tweens) style.setProperty(name, mix(from, to, progress.t));
    },
    onComplete: () => {
      for (const { name, to } of tweens) style.setProperty(name, to);
      running.delete(root);
    },
    onInterrupt: () => {
      /* a newer apply overwrites the values */
    },
  });
  running.set(root, tween);
}
