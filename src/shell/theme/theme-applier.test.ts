// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import gsap from "gsap";
import { toCssVariables, toWallpaperVariables, DEFAULT_VISUAL_GENOME, type VisualGenome } from "../../core/visual";
import { applyTheme } from "./theme-applier";

const other: VisualGenome = {
  ...DEFAULT_VISUAL_GENOME,
  colors: { ...DEFAULT_VISUAL_GENOME.colors, ground: "#101010" },
};

const reshaped: VisualGenome = {
  ...other,
  shape: { ...other.shape, radius: other.shape.radius === 6 ? 8 : 6 },
  motion: { ...other.motion, durationMs: other.motion.durationMs === 100 ? 120 : 100 },
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("applyTheme details", () => {
  it("writes all 20 variables plus the 2 wallpaper variables", () => {
    const root = document.createElement("div");
    applyTheme(root, DEFAULT_VISUAL_GENOME);
    expect(Object.keys(toCssVariables(DEFAULT_VISUAL_GENOME))).toHaveLength(20);
    expect(root.style.length).toBe(22);
    expect(root.style.getPropertyValue("--clay-wallpaper")).toContain("gradient");
  });

  it("sets type, shape and motion at once on a re-theme and tweens colors over 400ms", async () => {
    const root = document.createElement("div");
    applyTheme(root, DEFAULT_VISUAL_GENOME);
    const toSpy = vi.spyOn(gsap, "to");
    applyTheme(root, reshaped, { reducedMotion: false });
    const next = toCssVariables(reshaped);
    for (const name of ["--clay-shape-radius", "--clay-motion-duration-ms"]) {
      expect(root.style.getPropertyValue(name)).toBe(next[name]);
    }
    expect(toSpy).toHaveBeenCalledTimes(1);
    expect(toSpy.mock.calls[0]?.[1]).toMatchObject({ duration: 0.4 });
    expect(root.style.getPropertyValue("--clay-color-ground")).toBe(
      DEFAULT_VISUAL_GENOME.colors.ground,
    );
    await new Promise((r) => setTimeout(r, 700));
    expect(root.style.getPropertyValue("--clay-color-ground")).toBe("#101010");
  });

  it("sets colors immediately under reduced motion without a tween", () => {
    const root = document.createElement("div");
    applyTheme(root, DEFAULT_VISUAL_GENOME);
    const toSpy = vi.spyOn(gsap, "to");
    applyTheme(root, reshaped, { reducedMotion: true });
    expect(toSpy).not.toHaveBeenCalled();
    for (const [name, value] of Object.entries(toCssVariables(reshaped))) {
      expect(root.style.getPropertyValue(name)).toBe(value);
    }
  });
});

describe("applyTheme", () => {
  it("sets every variable at once on the first apply", () => {
    const root = document.createElement("div");
    applyTheme(root, DEFAULT_VISUAL_GENOME);
    for (const [name, value] of Object.entries(toCssVariables(DEFAULT_VISUAL_GENOME))) {
      expect(root.style.getPropertyValue(name)).toBe(value);
    }
  });

  it("sets everything at once under reduced motion", () => {
    const root = document.createElement("div");
    applyTheme(root, DEFAULT_VISUAL_GENOME);
    applyTheme(root, other, { reducedMotion: true });
    expect(root.style.getPropertyValue("--clay-color-ground")).toBe("#101010");
  });

  it("tweens colors on a re-theme and ends on the new value", async () => {
    const root = document.createElement("div");
    applyTheme(root, DEFAULT_VISUAL_GENOME);
    applyTheme(root, other, { reducedMotion: false });
    expect(root.style.getPropertyValue("--clay-color-ground")).toBe(
      DEFAULT_VISUAL_GENOME.colors.ground,
    );
    await new Promise((r) => setTimeout(r, 700));
    expect(root.style.getPropertyValue("--clay-color-ground")).toBe("#101010");
  });
});

describe("applyTheme wallpaper", () => {
  const wallpapered: VisualGenome = {
    ...reshaped,
    wallpaper: { kind: "gradient", from: "ground", to: "accent", angle: 45, pattern: "dots" },
  };

  it("writes the wallpaper variables with no tween under reduced motion", () => {
    const root = document.createElement("div");
    applyTheme(root, DEFAULT_VISUAL_GENOME);
    const toSpy = vi.spyOn(gsap, "to");
    applyTheme(root, wallpapered, { reducedMotion: true });
    expect(toSpy).not.toHaveBeenCalled();
    for (const [name, value] of Object.entries(toWallpaperVariables(wallpapered))) {
      expect(root.style.getPropertyValue(name)).toBe(value);
    }
  });

  it("writes the new wallpaper at once on a re-theme, never as part of the color tween", () => {
    const root = document.createElement("div");
    applyTheme(root, DEFAULT_VISUAL_GENOME);
    const toSpy = vi.spyOn(gsap, "to");
    applyTheme(root, wallpapered, { reducedMotion: false });
    expect(toSpy).toHaveBeenCalledTimes(1);
    const next = toWallpaperVariables(wallpapered);
    expect(next["--clay-wallpaper"]).not.toBe(toWallpaperVariables(DEFAULT_VISUAL_GENOME)["--clay-wallpaper"]);
    for (const [name, value] of Object.entries(next)) {
      expect(root.style.getPropertyValue(name)).toBe(value);
    }
    gsap.killTweensOf(toSpy.mock.calls[0]?.[0] as object);
  });
});
