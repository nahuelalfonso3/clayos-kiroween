import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { beforeAll, describe, expect, it } from "vitest";
import en from "../../i18n/en.json";
import { DEFAULT_VISUAL_GENOME, cssVariablesToRootRule, toCssVariables } from "../../core/visual";
import { inlineRootDeclarations, metaContent } from "../os/_boot-page-html";
// @ts-ignore TS2307 under plain tsc only
import Landing from "../index.astro";

/** Landing page through the container (Requirements 1.2 to 1.10, 2.1, 3.2 to 3.6, 4.1, 4.3, 4.6). */
describe("landing page", () => {
  let html = "";

  beforeAll(async () => {
    const container = await AstroContainer.create();
    html = await container.renderToString(Landing);
  });

  it("puts the tagline in the h1 and the pitch right after", () => {
    expect(html).toMatch(/<h1[^>]*>\s*An operating system made of clay: it molds itself to you\.\s*<\/h1>/);
    expect(html.indexOf(en["landing.pitch"])).toBeGreaterThan(html.indexOf("</h1>"));
  });

  it("links Open ClayOS to /os and has no form", () => {
    expect(html).toMatch(new RegExp(`<a[^>]*href="/os"[^>]*>\\s*${en["landing.open"]}\\s*</a>`));
    expect(html).not.toContain("<form");
  });

  it("shows the three moments, the today and simulated lines, repo and license", () => {
    for (const key of [
      "landing.moment.birth",
      "landing.moment.mutate",
      "landing.moment.visual",
      "landing.today",
      "landing.simulated",
      "landing.license",
    ] as const) {
      // Astro escapes quotes in text.
      const text = en[key].replace(/"/g, "&quot;").replace(/'/g, "&#39;");
      expect(html, key).toContain(text);
    }
    expect(html).toContain('href="https://github.com/');
    expect(html).toContain(en["landing.repo"]);
  });

  it("names the + tile and the shortcut in the birth moment (4.1)", () => {
    expect(en["landing.moment.birth"]).toContain("+");
    expect(en["landing.moment.birth"]).toContain("⌘K / Ctrl+K");
    expect(html).toContain(en["landing.moment.birth"].replace(/'/g, "&#39;"));
  });

  it("has the document head and the manifest and icon links", () => {
    expect(html).toContain('<html lang="en">');
    expect(metaContent(html, "description")).toBe(en["landing.description"]);
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(metaContent(html, "theme-color")).toBe(DEFAULT_VISUAL_GENOME.colors.ground);
    expect(html).toContain('rel="apple-touch-icon" href="/apple-touch-icon-180.png"');
    const touch = fileURLToPath(new URL("../../../public/apple-touch-icon-180.png", import.meta.url));
    expect(existsSync(touch)).toBe(true);
  });

  it("inlines the same :root rule as the /os page", () => {
    const expected = toCssVariables(DEFAULT_VISUAL_GENOME);
    expect(inlineRootDeclarations(html)).toEqual(expected);
    expect(html).toContain(cssVariablesToRootRule(expected));
  });

  it("shows the QR placeholder when PUBLIC_SITE_URL is not set", () => {
    expect(html).toContain(en["qr.placeholder"]);
    expect(html).not.toMatch(/<svg[^>]*role="img"/);
  });

  it("runs only the install script and the service worker registration", () => {
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)];
    const sw = scripts.filter((s) => s[1].includes("serviceWorker"));
    expect(sw).toHaveLength(1);
    const others = scripts.filter((s) => !s[1].includes("serviceWorker"));
    // Astro bundles the Install_Control script as a module (src= or inline wireInstall).
    for (const s of others) {
      expect(/type="module"/.test(s[0]) || s[1].includes("data-install-root")).toBe(true);
    }
    expect(others.length).toBeLessThanOrEqual(1);
  });
});
