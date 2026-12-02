import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pub = (f: string) => new URL(`../public/${f}`, import.meta.url);
const pngSize = (f: string) => {
  const b = readFileSync(pub(f));
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
};

describe("ClayOS_Icons", () => {
  it("has the SVG source with no external references", () => {
    const svg = readFileSync(pub("icon.svg"), "utf8");
    expect(svg).toContain("<svg");
    expect(svg).not.toMatch(/href=|<image/);
  });

  it.each([
    ["icon-192.png", 192],
    ["icon-512.png", 512],
    ["icon-maskable-512.png", 512],
    ["apple-touch-icon-180.png", 180],
  ])("%s exists and is %i px square", (file, size) => {
    expect(existsSync(pub(file))).toBe(true);
    expect(pngSize(file)).toEqual({ w: size, h: size });
  });
});
