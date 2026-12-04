// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import gsap from "gsap";
import { toCssVariables, toWallpaperVariables, DEFAULT_VISUAL_GENOME, type VisualGenome } from "../../core/visual";
import { applyTheme, toneOf } from "./theme-applier";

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
    expect(root.style.length).toBe(25);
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

describe("applyTheme tone flag", () => {
  const withGround = (ground: string): VisualGenome => ({
    ...DEFAULT_VISUAL_GENOME,
    colors: { ...DEFAULT_VISUAL_GENOME.colors, ground },
  });

  it("marks a light ground as light and a dark ground as dark", () => {
    const root = document.createElement("div");
    applyTheme(root, DEFAULT_VISUAL_GENOME, { animate: false });
    expect(root.getAttribute("data-tone")).toBe("light");
    applyTheme(root, withGround("#14110E"), { animate: false });
    expect(root.getAttribute("data-tone")).toBe("dark");
    expect(toneOf(withGround("#FFFFFF"))).toBe("light");
  });
});

describe("applyTheme size, density and motion genes", () => {
  const tweak = (type: Partial<VisualGenome["type"]>, shape: Partial<VisualGenome["shape"]>, motion: Partial<VisualGenome["motion"]>): VisualGenome => ({
    ...DEFAULT_VISUAL_GENOME,
    type: { ...DEFAULT_VISUAL_GENOME.type, ...type },
    shape: { ...DEFAULT_VISUAL_GENOME.shape, ...shape },
    motion: { ...DEFAULT_VISUAL_GENOME.motion, ...motion },
  });
  const apply = (genome: VisualGenome) => {
    const root = document.createElement("div");
    applyTheme(root, genome, { animate: false });
    return root;
  };

  it("writes --clay-scale clamped to 0.9-1.5 and scales the root font size", () => {
    expect(apply(tweak({ scale: 1.25 }, {}, {})).style.getPropertyValue("--clay-scale")).toBe("1.25");
    expect(apply(tweak({ scale: 3 }, {}, {})).style.getPropertyValue("--clay-scale")).toBe("1.5");
    const small = apply(tweak({ scale: 0.5 }, {}, {}));
    expect(small.style.getPropertyValue("--clay-scale")).toBe("0.9");
    expect(small.style.getPropertyValue("font-size")).toBe("calc(16px * var(--clay-scale))");
  });

  it("writes --clay-target by density", () => {
    const target = (density: string) => apply(tweak({}, { density }, {})).style.getPropertyValue("--clay-target");
    expect(target("compact")).toBe("44px");
    expect(target("comfortable")).toBe("52px");
    expect(target("spacious")).toBe("60px");
  });

  it("sets data-motion=reduced for a reduced style or a zero duration, and clears it otherwise", () => {
    expect(apply(tweak({}, {}, { style: "reduced" })).getAttribute("data-motion")).toBe("reduced");
    const root = apply(tweak({}, {}, { durationMs: 0 }));
    expect(root.getAttribute("data-motion")).toBe("reduced");
    applyTheme(root, tweak({}, {}, { durationMs: 240 }), { animate: false });
    expect(root.hasAttribute("data-motion")).toBe(false);
  });
});
