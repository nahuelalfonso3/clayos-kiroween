import { describe, expect, it } from "vitest";
import { encode } from "uqr";
import { qrSvg } from "./qr";
import { isHttpsUrl, osUrl } from "./site-url";

describe("qrSvg", () => {
  const text = "https://x.test/os";
  const svg = qrSvg(text, { label: "Open ClayOS on your phone" });
  const { size, data } = encode(text, { ecc: "M" });

  it("draws exactly the encoded modules inside a quiet zone of 4", () => {
    expect(svg).toContain(`viewBox="0 0 ${size + 8} ${size + 8}"`);
    const dark = (svg.match(/M\d+ \d+h1v1h-1z/g) ?? []).length;
    expect(dark).toBe(data.flat().filter(Boolean).length);
    expect((svg.match(/<path/g) ?? []).length).toBe(1);
  });

  it("uses CSS variables only and is labeled", () => {
    expect(svg).toContain('fill="var(--clay-color-ink)"');
    expect(svg).toContain('fill="var(--clay-color-surface)"');
    expect(svg).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label="Open ClayOS on your phone"');
  });
});

describe("site-url", () => {
  it("detects https and builds the OS url", () => {
    expect(isHttpsUrl("")).toBe(false);
    expect(isHttpsUrl("http://x.test")).toBe(false);
    expect(isHttpsUrl("not a url")).toBe(false);
    expect(isHttpsUrl("https://x.test")).toBe(true);
    expect(osUrl("https://x.test")).toBe("https://x.test/os");
  });
});
