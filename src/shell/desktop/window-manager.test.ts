import { describe, expect, it } from "vitest";
import {
  CASCADE,
  initDesktop,
  windowReducer,
  type DesktopState,
  type WindowAction,
} from "./window-manager";

const run = (state: DesktopState, ...actions: WindowAction[]): DesktopState =>
  actions.reduce(windowReducer, state);

const open = (id: string): WindowAction => ({ type: "open", id, kind: "app" });
const win = (state: DesktopState, id: string) => state.windows.find((w) => w.id === id)!;

const wide = () => initDesktop({ width: 1280, height: 800 });

describe("rename", () => {
  it("changes the id and keeps geometry, order and focus", () => {
    const before = run(wide(), open("a"), open("b"));
    const s = run(before, { type: "rename", from: "b", to: "c" });
    expect(win(s, "c")).toEqual({ ...win(before, "b"), id: "c" });
    expect(s.focusedId).toBe("c");
    expect(s.windows.map((w) => w.id)).toEqual(["a", "c"]);
  });

  it("leaves focus alone when another window is renamed", () => {
    const s = run(wide(), open("a"), open("b"), { type: "rename", from: "a", to: "z" });
    expect(s.focusedId).toBe("b");
  });

  it("ignores an unknown source or a taken target", () => {
    const before = run(wide(), open("a"), open("b"));
    expect(run(before, { type: "rename", from: "x", to: "y" })).toBe(before);
    expect(run(before, { type: "rename", from: "a", to: "b" })).toBe(before);
    expect(run(before, { type: "rename", from: "a", to: "a" })).toBe(before);
  });
});

describe("open placement", () => {
  it("places the first window 32px from the top-left at 560x480 (2.8)", () => {
    const s = run(wide(), open("a"));
    expect(win(s, "a")).toMatchObject({ x: CASCADE, y: CASCADE, width: 560, height: 480 });
  });

  it("opens at the full Work_Area height minus the margins when asked", () => {
    const s = run(initDesktop({ width: 1440, height: 800 }), { type: "open", id: "a", kind: "placeholder", width: 880, fullHeight: true });
    expect(win(s, "a")).toMatchObject({ y: 16, height: 768, width: 880 });
  });
  it("keeps a full-height window inside a short Work_Area", () => {
    const s = run(initDesktop({ width: 1440, height: 150 }), { type: "open", id: "a", kind: "placeholder", fullHeight: true });
    const a = win(s, "a");
    expect(a.y).toBeGreaterThanOrEqual(0);
    expect(a.y + a.height).toBeLessThanOrEqual(150);
  });
  it("clamps the first window to a small Work_Area (2.8)", () => {
    const s = run(initDesktop({ width: 700, height: 400 }), open("a"));
    expect(win(s, "a")).toMatchObject({ width: 560, height: 400, y: 0 });
  });

  it("cascades 32px right and below the most recently opened window (2.7)", () => {
    const s = run(wide(), open("a"), open("b"), open("c"));
    expect(win(s, "b")).toMatchObject({ x: 64, y: 64 });
    expect(win(s, "c")).toMatchObject({ x: 96, y: 96 });
  });

  it("clamps a cascaded window into the Work_Area (2.7)", () => {
    const s = run(initDesktop({ width: 700, height: 600 }), open("a"), open("b"), open("c"));
    const c = win(s, "c");
    expect(c.x + c.width).toBeLessThanOrEqual(700);
    expect(c.y + c.height).toBeLessThanOrEqual(600);
  });

  it("opens full width below 640px (2.9)", () => {
    const s = run(initDesktop({ width: 390, height: 700 }), open("a"), open("b"));
    expect(win(s, "a").width).toBe(390);
    expect(win(s, "b").width).toBe(390);
    expect(win(s, "b").x).toBe(0);
  });

  it("does not open full width at exactly 640px (2.9)", () => {
    const s = run(initDesktop({ width: 640, height: 700 }), open("a"));
    expect(win(s, "a").width).toBe(560);
  });
});

describe("focus and close", () => {
  it("focuses a newly opened window above the others (2.1, 2.4)", () => {
    const s = run(wide(), open("a"), open("b"));
    expect(s.focusedId).toBe("b");
    expect(win(s, "b").z).toBeGreaterThan(win(s, "a").z);
  });

  it("re-focuses an open app instead of opening a second window (2.2)", () => {
    const s = run(wide(), open("a"), open("b"), open("a"));
    expect(s.windows).toHaveLength(2);
    expect(s.focusedId).toBe("a");
    expect(win(s, "a").z).toBeGreaterThan(win(s, "b").z);
  });

  it("focus action raises the window (2.3, 2.4)", () => {
    const s = run(wide(), open("a"), open("b"), { type: "focus", id: "a" });
    expect(s.focusedId).toBe("a");
    expect(win(s, "a").z).toBeGreaterThan(win(s, "b").z);
  });

  it("closing removes the window (2.5)", () => {
    const s = run(wide(), open("a"), { type: "close", id: "a" });
    expect(s.windows).toHaveLength(0);
    expect(s.focusedId).toBeNull();
  });

  it("closing the focused window focuses the remaining one with the highest z (2.6)", () => {
    const s = run(
      wide(),
      open("a"),
      open("b"),
      open("c"),
      { type: "focus", id: "a" },
      { type: "focus", id: "b" },
      { type: "focus", id: "c" },
      { type: "close", id: "c" },
    );
    // z order among the rest: a < b, so b wins.
    expect(s.focusedId).toBe("b");
  });

  it("closing an unfocused window keeps the focus (2.5)", () => {
    const s = run(wide(), open("a"), open("b"), { type: "close", id: "a" });
    expect(s.focusedId).toBe("b");
  });
});

describe("minimum size and clamping", () => {
  it("enforces 320x200 minimum on resize (3.3)", () => {
    const s = run(wide(), open("a"), { type: "resizeTo", id: "a", width: 10, height: 10 });
    expect(win(s, "a")).toMatchObject({ width: 320, height: 200 });
  });

  it("uses the Work_Area size when it is smaller than the minimum (3.3)", () => {
    const s = run(
      initDesktop({ width: 300, height: 150 }),
      open("a"),
      { type: "resizeTo", id: "a", width: 10, height: 10 },
    );
    expect(win(s, "a")).toMatchObject({ width: 300, height: 150 });
  });

  it("clamps a move into the Work_Area (3.1, 3.4)", () => {
    const s = run(wide(), open("a"), { type: "moveTo", id: "a", x: 5000, y: -50 });
    expect(win(s, "a")).toMatchObject({ x: 1280 - 560, y: 0 });
  });

  it("clamps a resize to the Work_Area edges (3.2, 3.4)", () => {
    const s = run(wide(), open("a"), { type: "resizeTo", id: "a", width: 9999, height: 9999 });
    const a = win(s, "a");
    expect(a.x + a.width).toBeLessThanOrEqual(1280);
    expect(a.y + a.height).toBeLessThanOrEqual(800);
    expect(a).toMatchObject({ width: 1280, height: 800, x: 0, y: 0 });
  });

  it("ignores unknown ids", () => {
    const s = run(wide(), open("a"));
    expect(windowReducer(s, { type: "moveTo", id: "zzz", x: 1, y: 1 })).toBe(s);
  });
});

describe("viewport resize", () => {
  it("re-clamps every open window (3.5)", () => {
    const s = run(
      wide(),
      open("a"),
      open("b"),
      { type: "moveTo", id: "b", x: 700, y: 300 },
      { type: "viewportResize", work: { width: 800, height: 500 } },
    );
    expect(s.work).toEqual({ width: 800, height: 500 });
    for (const w of s.windows) {
      expect(w.x).toBeGreaterThanOrEqual(0);
      expect(w.y).toBeGreaterThanOrEqual(0);
      expect(w.x + w.width).toBeLessThanOrEqual(800);
      expect(w.y + w.height).toBeLessThanOrEqual(500);
    }
  });
});

describe("snap and side by side", () => {
  it("snaps to the left half at full height (4.1)", () => {
    const s = run(wide(), open("a"), { type: "snap", id: "a", side: "left" });
    expect(win(s, "a")).toMatchObject({ x: 0, y: 0, width: 640, height: 800 });
  });

  it("snaps to the right half at full height (4.1)", () => {
    const s = run(wide(), open("a"), { type: "snap", id: "a", side: "right" });
    expect(win(s, "a")).toMatchObject({ x: 640, y: 0, width: 640, height: 800 });
  });

  it("places two windows left and right when the Work_Area is at least 640px (4.2)", () => {
    const s = run(wide(), open("a"), open("b"), { type: "sideBySide", a: "a", b: "b" });
    expect(win(s, "a")).toMatchObject({ x: 0, y: 0, width: 640, height: 800 });
    expect(win(s, "b")).toMatchObject({ x: 640, y: 0, width: 640, height: 800 });
  });

  it("places two windows top and bottom below 640px (4.3)", () => {
    const s = run(
      initDesktop({ width: 390, height: 700 }),
      open("a"),
      open("b"),
      { type: "sideBySide", a: "a", b: "b" },
    );
    expect(win(s, "a")).toMatchObject({ x: 0, y: 0, width: 390, height: 350 });
    expect(win(s, "b")).toMatchObject({ x: 0, y: 350, width: 390, height: 350 });
  });

  it("ignores side by side for a missing window or the same window twice (4.2)", () => {
    const s = run(wide(), open("a"));
    expect(windowReducer(s, { type: "sideBySide", a: "a", b: "nope" })).toBe(s);
    expect(windowReducer(s, { type: "sideBySide", a: "a", b: "a" })).toBe(s);
  });
});
