import { describe, expect, it } from "vitest";
import en from "../../i18n/en.json";
import { DEFAULT_VISUAL_GENOME } from "../../core/visual";
import { buildManifest } from "./manifest";

describe("buildManifest", () => {
  const m = buildManifest({
    description: en["landing.tagline"],
    ground: DEFAULT_VISUAL_GENOME.colors.ground,
  });

  it("opens /os full screen with a standalone fallback", () => {
    expect(m.name).toBe("ClayOS");
    expect(m.start_url).toBe("/os");
    expect(m.scope).toBe("/");
    expect(m.display).toBe("fullscreen");
    expect(m.display_override).toEqual(["fullscreen", "standalone"]);
    expect(m.description).toBe(en["landing.tagline"]);
  });

  it("takes both colors from the ground color", () => {
    expect(m.theme_color).toBe(DEFAULT_VISUAL_GENOME.colors.ground);
    expect(m.background_color).toBe(DEFAULT_VISUAL_GENOME.colors.ground);
  });

  it("lists any and maskable icons with sizes and types", () => {
    expect(m.icons.some((i) => i.purpose === "maskable" && i.sizes === "512x512")).toBe(true);
    expect(m.icons.some((i) => i.sizes === "192x192" && i.type === "image/png")).toBe(true);
    expect(m.icons.some((i) => i.type === "image/svg+xml")).toBe(true);
    for (const i of m.icons) expect(i.src.startsWith("/")).toBe(true);
  });
});
