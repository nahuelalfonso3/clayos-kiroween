import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_VISUAL_GENOME } from "../../core/visual";
import { GET } from "../manifest.webmanifest";

/** The manifest endpoint (Requirements 4.1, 4.2, 4.3). */
describe("manifest endpoint", async () => {
  const res = await (GET as unknown as () => Response | Promise<Response>)();
  const m = (await res.json()) as Record<string, any>;

  it("serves manifest JSON with every Requirement 4.1 field", () => {
    expect(res.headers.get("Content-Type")).toContain("manifest+json");
    for (const key of [
      "name",
      "short_name",
      "description",
      "start_url",
      "scope",
      "display",
      "display_override",
      "theme_color",
      "background_color",
      "icons",
    ]) {
      expect(m).toHaveProperty(key);
    }
  });

  it("takes theme and background from the ground color", () => {
    const ground = DEFAULT_VISUAL_GENOME.colors.ground;
    expect(m.theme_color).toBe(ground);
    expect(m.background_color).toBe(ground);
  });

  it("has the 192 and 512 icons and one maskable icon", () => {
    const icons = m.icons as { sizes: string; purpose: string }[];
    expect(icons.some((i) => i.sizes === "192x192")).toBe(true);
    expect(icons.some((i) => i.sizes === "512x512")).toBe(true);
    expect(icons.filter((i) => i.purpose === "maskable")).toHaveLength(1);
  });

  it("keeps start_url inside scope and never uses the browser display", () => {
    expect(new URL(m.start_url, "https://x.test/").pathname.startsWith(m.scope)).toBe(true);
    expect(m.display).not.toBe("browser");
  });

  it("points every icon at a file that exists in public/", () => {
    for (const i of m.icons as { src: string }[]) {
      const file = fileURLToPath(new URL(`../../../public${i.src}`, import.meta.url));
      expect(existsSync(file), i.src).toBe(true);
    }
  });
});
