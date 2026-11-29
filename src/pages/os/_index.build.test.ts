import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import en from "../../i18n/en.json";
import { DEFAULT_VISUAL_GENOME, toCssVariables } from "../../core/visual";
import { bodyOf, inlineRootDeclarations, metaContent, styleBlocks, titleOf } from "./_boot-page-html";

/**
 * Integration tests for the production build of the /os boot page
 * (Requirements 10.2 to 10.5, 13.1). The `_` prefix keeps Astro from routing
 * this file.
 *
 * The container tests in `_index.test.ts` cover the rendered HTML. This file
 * covers what only a real build shows: the route (`os/index.html`), the CSS that
 * Tailwind generates, and what ships to the browser.
 *
 * How the build runs. One real Astro build per run, with the project's own
 * `astro.config.mjs` (same integrations, same Tailwind plugin, same `output`),
 * written to a temp directory that is removed afterwards.
 *  - It runs in a child Node process. Inside Vitest, `getViteConfig` aliases the
 *    bare `astro` import to Astro's type-only module, so `build()` is not
 *    reachable in-process, and a build would also run under Vitest's
 *    `NODE_ENV=test`. A child process runs exactly what `astro build` runs.
 *  - `outDir` points at the temp directory, so `dist/` is left alone.
 *  - The Vercel adapter is left out of the inline config. It always writes to
 *    `.vercel/output`, wherever `outDir` points, and it only repackages the same
 *    static files, so the page and the CSS are identical with or without it.
 *    `npm run build` (with the adapter) writes the same files to `dist/` and
 *    `.vercel/output/static/`.
 * The build reads no clock and no random source, so its output is deterministic.
 */

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const CONFIG_URL = pathToFileURL(join(ROOT, "astro.config.mjs")).href;
const execFileAsync = promisify(execFile);

/** Runs in the child process. Arguments: config URL, project root, output directory. */
const BUILD_SCRIPT = `
import { build } from "astro";
const [configUrl, root, outDir] = process.argv.slice(1);
const { default: config } = await import(configUrl);
await build({ ...config, adapter: undefined, configFile: false, root, outDir, logLevel: "error" });
`;
const EXPECTED = toCssVariables(DEFAULT_VISUAL_GENOME);

/** A cursor rule that replaces the system cursor, with any spacing a minifier may leave. */
const CUSTOM_CURSOR = /cursor\s*:\s*(?:url\(|none)/i;

describe("boot page production build (Requirements 10.2 to 10.5, 13.1)", () => {
  let outDir = "";
  let html = "";
  /** Every stylesheet the page can load: the built `.css` files plus any extra inline `<style>`. */
  let css = "";
  let cssFiles: string[] = [];

  beforeAll(async () => {
    outDir = await mkdtemp(join(tmpdir(), "clayos-boot-page-"));
    await execFileAsync(process.execPath, ["--input-type=module", "--eval", BUILD_SCRIPT, CONFIG_URL, ROOT, outDir], {
      cwd: ROOT,
      env: { ...process.env, NODE_ENV: "production" },
      timeout: 100_000,
    });

    html = await readFile(join(outDir, "os", "index.html"), "utf8");
    const entries = await readdir(outDir, { recursive: true });
    cssFiles = entries.filter((entry) => entry.endsWith(".css")).sort();
    const fileCss = await Promise.all(cssFiles.map((file) => readFile(join(outDir, file), "utf8")));
    const inlineCss = styleBlocks(html).filter((block) => !block.startsWith(":root {"));
    css = [...fileCss, ...inlineCss].join("\n");
  }, 120_000);

  afterAll(async () => {
    if (outDir) await rm(outDir, { recursive: true, force: true });
  });

  it("serves the page at /os: the build writes os/index.html and no os.html", () => {
    expect(existsSync(join(outDir, "os", "index.html"))).toBe(true);
    expect(existsSync(join(outDir, "os.html"))).toBe(false);
  });

  it("has a doctype, lang en, and the title and description from the English catalog", () => {
    expect(html).toMatch(/^<!doctype html>/i);
    expect(html).toMatch(/<html lang="en">/);
    expect(html).toMatch(/<meta charset="utf-8">/);
    expect(metaContent(html, "viewport")).toBe("width=device-width, initial-scale=1");
    expect(titleOf(html)).toBe(en["os.title"]);
    expect(metaContent(html, "description")).toBe(en["os.description"]);
  });

  it("inlines exactly the 20 --clay-* declarations of the default genome", () => {
    const declarations = inlineRootDeclarations(html);
    expect(Object.keys(declarations)).toHaveLength(20);
    expect(declarations).toEqual(EXPECTED);
  });

  it("renders an empty body painted by the genome utilities", () => {
    const body = bodyOf(html);
    expect(body.attributes.trim()).toBe('class="bg-ground text-ink font-ui"');
    expect(body.inner).toBe("");
  });

  it("ships no script, no island and no JavaScript reference in the page", () => {
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/astro-island|astro-slot|client:/i);
    expect(html).not.toMatch(/\.m?js\b/);
    expect(html).not.toMatch(/rel="modulepreload"/i);
  });

  it("loads its stylesheet from /_astro/ and that file is in the build", () => {
    const links = [...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g)].map((match) => match[1] ?? "");
    expect(links.length).toBeGreaterThan(0);
    for (const href of links) {
      expect(href).toMatch(/^\/_astro\/[^/]+\.css$/);
      expect(cssFiles).toContain(href.slice(1));
    }
  });

  it("generates the utilities the body uses, reading the --clay-* variables", () => {
    expect(css).toMatch(/\.bg-ground\s*\{\s*background-color:\s*var\(--clay-color-ground\)/);
    expect(css).toMatch(/\.text-ink\s*\{\s*color:\s*var\(--clay-color-ink\)/);
    expect(css).toMatch(/\.font-ui\s*\{\s*font-family:\s*var\(--clay-type-ui\)/);
  });

  it("sets no custom cursor in the page or in any built CSS", () => {
    expect(html).not.toMatch(/cursor/i);
    expect(html).not.toMatch(CUSTOM_CURSOR);
    expect(css.length).toBeGreaterThan(0);
    expect(css).not.toMatch(CUSTOM_CURSOR);
  });
});
