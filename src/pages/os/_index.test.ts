import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getContainerRenderer } from "@astrojs/react/container-renderer";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { loadRenderers } from "astro:container";
import { beforeAll, describe, expect, it } from "vitest";
import en from "../../i18n/en.json";
import { DEFAULT_VISUAL_GENOME, cssVariablesToRootRule, toCssVariables, toWallpaperVariables } from "../../core/visual";
import { bodyOf, inlineRootDeclarations, metaContent, styleBlocks, titleOf } from "./_boot-page-html";
// Plain `tsc` has no loader for `.astro` files (only `astro check` and Vite do),
// so it reports TS2307 here. `@ts-ignore` is used, not `@ts-expect-error`,
// because `astro check` resolves the import and would flag an unused directive.
// @ts-ignore TS2307 under plain tsc only
import BootPage from "./index.astro";

/**
 * Integration tests for the /os boot page, rendered through Astro's container
 * API (Requirements 10.2 to 10.5, 13.1). The `_` prefix keeps Astro from
 * routing this file.
 *
 * Why the container: it renders the real `index.astro` in-process in a few
 * hundred milliseconds, writes nothing to disk and reads no clock or random
 * source, so it is fast and hermetic. It does not run Vite's CSS pipeline and
 * does not know about routes, so the production build is checked separately in
 * `_index.build.test.ts` (built CSS, utilities, the `os/index.html` route).
 *
 * The last block reads `src/styles/global.css` and `index.astro` as text. Those
 * are static rules about source files, not behavior.
 */

const GLOBAL_CSS = readFileSync(fileURLToPath(new URL("../../styles/global.css", import.meta.url)), "utf8");
const PAGE_SOURCE = readFileSync(fileURLToPath(new URL("./index.astro", import.meta.url)), "utf8");

/** What the default genome must put on the page: 22 declarations, one per design token. */
const EXPECTED = { ...toCssVariables(DEFAULT_VISUAL_GENOME), ...toWallpaperVariables(DEFAULT_VISUAL_GENOME) };

describe("boot page rendered through the container (Requirements 10.2 to 10.5, 13.1)", () => {
  let html = "";

  beforeAll(async () => {
    const renderers = await loadRenderers([getContainerRenderer()]);
    const container = await AstroContainer.create({ renderers });
    html = await container.renderToString(BootPage);
  });

  it("contains every declaration from toCssVariables(DEFAULT_VISUAL_GENOME)", () => {
    expect(Object.keys(EXPECTED)).toHaveLength(22);
    for (const [name, value] of Object.entries(EXPECTED)) {
      expect(html).toContain(`${name}: ${value};`);
    }
    expect(html).toContain(cssVariablesToRootRule(EXPECTED));
  });

  it("declares exactly those 22 --clay-* properties in one inline :root rule", () => {
    // Astro adds one fixed island style next to the page's own rule.
    expect(styleBlocks(html).filter((block) => block.startsWith(":root {"))).toHaveLength(1);
    expect(inlineRootDeclarations(html)).toEqual(EXPECTED);
  });

  it("emits the rule unscoped, so Astro adds no scoping attribute to it", () => {
    expect(html).not.toContain("data-astro-cid");
    expect(html).toMatch(/<style>:root \{/);
  });

  it("has the document head from the English catalog (Requirement 13.1)", () => {
    expect(html).toMatch(/^<html lang="en">/);
    expect(html).toContain('<meta charset="utf-8">');
    expect(metaContent(html, "viewport")).toBe("width=device-width, initial-scale=1");
    expect(titleOf(html)).toBe(en["os.title"]);
    expect(metaContent(html, "description")).toBe(en["os.description"]);
  });

  it("paints the body with the genome utilities", () => {
    expect(bodyOf(html).attributes.trim()).toBe('class="bg-ground text-ink font-ui"');
  });

  it("has exactly one client:only React island and no other server-rendered UI", () => {
    expect(html.match(/<astro-island\b/g)).toHaveLength(1);
    expect(html).toMatch(/client="only"/);
    expect(html).toMatch(/renderer-url=/);
    // client:only renders nothing on the server: the island holds no markup.
    const inner = bodyOf(html).inner.replace(/<astro-island\b[\s\S]*?<\/astro-island>/, "");
    expect(inner.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "").trim()).toBe("");
  });

  it("does not mention a cursor anywhere", () => {
    expect(html).not.toMatch(/cursor/i);
  });
});

describe("boot page and token sources (Requirements 9.1, 10.2, 10.4)", () => {
  it("global.css has no hex color", () => {
    expect(GLOBAL_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it("index.astro has no hex color of its own", () => {
    expect(PAGE_SOURCE).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it("every var() in global.css references a --clay-* variable the genome produces", () => {
    const references = [...GLOBAL_CSS.matchAll(/var\(\s*([^,)\s]*)/g)].map((match) => match[1] ?? "");
    // At least the 12 colors, 3 fonts and the window radius mapped in task 12.1,
    // so the pattern provably found the references it is meant to check.
    expect(references.length).toBeGreaterThanOrEqual(16);
    for (const reference of references) {
      expect(reference).toMatch(/^--clay-[a-z0-9]+(?:-[a-z0-9]+)*$/);
      // --clay-shadow-color is derived in global.css from the ground, not produced by the genome.
      if (reference === "--clay-shadow-color") continue;
      expect(Object.keys(EXPECTED)).toContain(reference);
    }
  });

  it("neither global.css nor index.astro declares a cursor", () => {
    expect(GLOBAL_CSS).not.toMatch(/cursor\s*:/i);
    expect(PAGE_SOURCE).not.toMatch(/cursor/i);
  });
});

describe("pair fragment stripper (Requirements 13.3, 13.6)", () => {
  let html = "";
  beforeAll(async () => {
    const renderers = await loadRenderers([getContainerRenderer()]);
    const container = await AstroContainer.create({ renderers });
    html = await container.renderToString(BootPage);
  });

  /** The first inline script of the page, which must run before any module script. */
  const stripperSource = (): string => {
    const match = /<script>([\s\S]*?)<\/script>/.exec(html);
    expect(match).not.toBeNull();
    return match![1]!;
  };

  /** Runs the stripper against a fake window, location and history. */
  const run = (hash: string) => {
    const fakeWindow: Record<string, unknown> = {};
    const replaced: string[] = [];
    const location = { hash, pathname: "/os", search: "?a=1" };
    const history = {
      replaceState: (_s: unknown, _t: string, url: string) => {
        replaced.push(url);
        location.hash = "";
      },
    };
    new Function("window", "location", "history", stripperSource())(fakeWindow, location, history);
    return { fakeWindow, replaced, location };
  };

  it("runs before every module script and the Service_Worker registration", () => {
    const stripperAt = html.indexOf("__clayPair");
    expect(stripperAt).toBeGreaterThan(-1);
    for (const marker of ['type="module"', "serviceWorker", "<astro-island"]) {
      const at = html.indexOf(marker);
      if (at !== -1) expect(stripperAt).toBeLessThan(at);
    }
  });

  it("moves #pair= into a non-enumerable window.__clayPair and clears the address bar", () => {
    const { fakeWindow, replaced, location } = run("#pair=abc.def");
    expect(fakeWindow["__clayPair"]).toBe("pair=abc.def");
    expect(Object.keys(fakeWindow)).toEqual([]);
    expect(replaced).toEqual(["/os?a=1"]);
    expect(location.hash).toBe("");
  });

  it("leaves other fragments alone", () => {
    const { fakeWindow, replaced } = run("#top");
    expect("__clayPair" in fakeWindow).toBe(false);
    expect(replaced).toEqual([]);
  });
});
