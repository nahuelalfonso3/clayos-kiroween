import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import en from "../../i18n/en.json";
import es from "../../i18n/es.json";
import { DEFAULT_VISUAL_GENOME, toCssVariables, toWallpaperVariables } from "../../core/visual";
import {
  bodyOf,
  inlineRootDeclarations,
  metaContent,
  styleBlocks,
  titleOf,
} from "./_boot-page-html";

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
 *  - The Vercel adapter stays in the config: on-demand routes (`/api/*`) need it.
 *    It always writes to `.vercel/output`, wherever `outDir` points, so the test
 *    reads the pages from `.vercel/output/static/`, where the adapter build
 *    writes them. `outDir` still points at the temp directory, so `dist/` is
 *    left alone.
 * The build reads no clock and no random source, so its output is deterministic.
 */

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
/** Where the adapter build writes the prerendered pages and assets. */
const STATIC_DIR = join(ROOT, ".vercel", "output", "static");
const CONFIG_URL = pathToFileURL(join(ROOT, "astro.config.mjs")).href;
const execFileAsync = promisify(execFile);

/**
 * Runs in the child process. Arguments: config URL, project root, output directory,
 * and an empty directory for `vite.envDir`, so the project's `.env` is never read.
 */
const BUILD_SCRIPT = `
import { build } from "astro";
const [configUrl, root, outDir, envDir] = process.argv.slice(1);
const { default: config } = await import(configUrl);
await build({ ...config, vite: { ...config.vite, envDir }, configFile: false, root, outDir, logLevel: "warn" });
`;
const EXPECTED = { ...toCssVariables(DEFAULT_VISUAL_GENOME), ...toWallpaperVariables(DEFAULT_VISUAL_GENOME) };

/** A cursor rule that replaces the system cursor, with any spacing a minifier may leave. */
const CUSTOM_CURSOR = /cursor\s*:\s*(?:url\(|none)/i;

/** The key variable name, built from parts so this file never contains it whole. */
const KEY_NAME = ["ANTHROPIC", "API", "KEY"].join("_");
/** The prefix of an Anthropic key. No output file may contain it. */
const KEY_PREFIX = ["sk", "ant", ""].join("-");
/** The variables the build must not need (Requirement 19.1). */
const REMOVED_VARIABLES = [
  KEY_NAME,
  "ANTHROPIC_MODEL",
  "ANTHROPIC_FALLBACK_MODEL",
  "CLAYOS_CACHE_ONLY",
];

/** The environment of the child build: this process's, without the four variables. */
function buildEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: "production" };
  for (const name of REMOVED_VARIABLES) delete env[name];
  delete env.PUBLIC_SITE_URL;
  return env;
}
const ENDPOINTS = ["birth", "health", "mutate", "news", "visual"];
const TEXT_FILE = /\.(?:html|js|mjs|css|json|map|txt|webmanifest|svg)$/;

describe("boot page production build (Requirements 10.2 to 10.5, 13.1, 14.7, 23.2, 23.3)", () => {
  let outDir = "";
  let envDir = "";
  let html = "";
  /** Every stylesheet the page can load: the built `.css` files plus any extra inline `<style>`. */
  let css = "";
  let cssFiles: string[] = [];
  let buildLog = "";

  beforeAll(async () => {
    outDir = await mkdtemp(join(tmpdir(), "clayos-boot-page-"));
    envDir = await mkdtemp(join(tmpdir(), "clayos-empty-env-"));
    const built = await execFileAsync(
      process.execPath,
      [
        "--input-type=module",
        "--eval",
        BUILD_SCRIPT,
        CONFIG_URL,
        ROOT,
        outDir,
        envDir,
      ],
      {
        cwd: ROOT,
        env: buildEnvironment(),
        timeout: 100_000,
      },
    );
    buildLog = `${built.stdout}\n${built.stderr}`;

    html = await readFile(join(STATIC_DIR, "os", "index.html"), "utf8");
    const entries = await readdir(STATIC_DIR, { recursive: true });
    cssFiles = entries.filter((entry) => entry.endsWith(".css")).sort();
    const fileCss = await Promise.all(
      cssFiles.map((file) => readFile(join(STATIC_DIR, file), "utf8")),
    );
    const inlineCss = styleBlocks(html).filter(
      (block) => !block.startsWith(":root {"),
    );
    css = [...fileCss, ...inlineCss].join("\n");
  }, 120_000);

  afterAll(async () => {
    if (outDir) await rm(outDir, { recursive: true, force: true });
    if (envDir) await rm(envDir, { recursive: true, force: true });
  });

  it("serves the page at /os: the build writes os/index.html and no os.html", () => {
    expect(existsSync(join(STATIC_DIR, "os", "index.html"))).toBe(true);
    expect(existsSync(join(STATIC_DIR, "os.html"))).toBe(false);
  });

  it("has a doctype, lang en, and the title and description from the English catalog", () => {
    expect(html).toMatch(/^<!doctype html>/i);
    expect(html).toMatch(/<html lang="en">/);
    expect(html).toMatch(/<meta charset="utf-8">/);
    expect(metaContent(html, "viewport")).toBe(
      "width=device-width, initial-scale=1",
    );
    expect(titleOf(html)).toBe(en["os.title"]);
    expect(metaContent(html, "description")).toBe(en["os.description"]);
  });

  it("inlines exactly the 22 --clay-* declarations of the default genome", () => {
    const declarations = inlineRootDeclarations(html);
    expect(Object.keys(declarations)).toHaveLength(22);
    expect(declarations).toEqual(EXPECTED);
  });

  it("paints the body with the genome utilities", () => {
    expect(bodyOf(html).attributes.trim()).toBe(
      'class="bg-ground text-ink font-ui"',
    );
  });

  it("mounts exactly one island and ships its hydration script", () => {
    expect(html.match(/<astro-island\b/g)).toHaveLength(1);
    expect(html).toMatch(/client="only"/);
    expect(html).toMatch(/component-url="\/_astro\/[^"]+\.js"/);
    expect(html).toMatch(/renderer-url="\/_astro\/[^"]+\.js"/);
    expect(html).toMatch(/<script\b/i);
  });

  it("loads its stylesheet from /_astro/ and that file is in the build", () => {
    const links = [
      ...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g),
    ].map((match) => match[1] ?? "");
    expect(links.length).toBeGreaterThan(0);
    for (const href of links) {
      expect(href).toMatch(/^\/_astro\/[^/]+\.css$/);
      expect(cssFiles).toContain(href.slice(1));
    }
  });

  it("generates the utilities the body uses, reading the --clay-* variables", () => {
    expect(css).toMatch(
      /\.bg-ground\s*\{\s*background-color:\s*var\(--clay-color-ground\)/,
    );
    expect(css).toMatch(/\.text-ink\s*\{\s*color:\s*var\(--clay-color-ink\)/);
    expect(css).toMatch(
      /\.font-ui\s*\{\s*font-family:\s*var\(--clay-type-ui\)/,
    );
  });

  it("sets no custom cursor in the page or in any built CSS", () => {
    expect(html).not.toMatch(/cursor/i);
    expect(html).not.toMatch(CUSTOM_CURSOR);
    expect(css.length).toBeGreaterThan(0);
    expect(css).not.toMatch(CUSTOM_CURSOR);
  });

  it("builds with no environment variables and serves the five endpoints from the Vercel server function", async () => {
    const functionDir = join(
      ROOT,
      ".vercel",
      "output",
      "functions",
      "_render.func",
    );
    expect((await stat(functionDir)).isDirectory()).toBe(true);
    const config = JSON.parse(
      await readFile(join(ROOT, ".vercel", "output", "config.json"), "utf8"),
    ) as {
      routes: { src?: string; dest?: string }[];
    };
    for (const name of ENDPOINTS) {
      const route = config.routes.find(
        (entry) => entry.src === `^/api/${name}/?$`,
      );
      expect(route?.dest, `/api/${name}`).toBe("_render");
      expect(existsSync(join(STATIC_DIR, "api", name))).toBe(false);
      expect(existsSync(join(STATIC_DIR, "api", `${name}.html`))).toBe(false);
    }
  });

  it("serves /os and /os/kit as static files", () => {
    expect(existsSync(join(STATIC_DIR, "os", "index.html"))).toBe(true);
    expect(existsSync(join(STATIC_DIR, "os", "kit", "index.html"))).toBe(true);
  });

  it("emits the landing page with the Open_Link, the QR_Placeholder and the PWA head (Requirements 1.1, 3.3, 3.4)", async () => {
    const landing = await readFile(join(STATIC_DIR, "index.html"), "utf8");
    expect(landing).toMatch(/<a[^>]*class="open"[^>]*href="\/os"|<a[^>]*href="\/os"[^>]*class="open"/);
    expect(landing).not.toMatch(/<form\b/i);
    expect(landing).toContain(en["qr.placeholder"]);
    expect(landing).not.toMatch(/<svg[^>]*role="img"/);
    expect(landing).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(landing).toMatch(/<meta name="theme-color"/);
    expect(landing).toContain("/sw.js");
  });

  it("holds the manifest link, theme-color and Apple metas in /os (Requirements 4.5, 5.1)", () => {
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).toMatch(/<meta name="theme-color" content="#[0-9A-Fa-f]{6}"/);
    expect(html).toContain('rel="apple-touch-icon" href="/apple-touch-icon-180.png"');
    expect(html).toContain('name="apple-mobile-web-app-capable"');
    expect(html).toContain('name="apple-mobile-web-app-status-bar-style"');
  });

  it("emits manifest.webmanifest with the Requirement 4.1 fields and the icon files", async () => {
    const manifest = JSON.parse(
      await readFile(join(STATIC_DIR, "manifest.webmanifest"), "utf8"),
    ) as Record<string, unknown> & {
      icons: { src: string; sizes: string; purpose?: string }[];
    };
    expect(manifest.name).toBe("ClayOS");
    expect(manifest.short_name).toBeTruthy();
    expect(manifest.description).toBe(en["landing.tagline"]);
    expect(manifest.start_url).toBe("/os");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("fullscreen");
    expect(manifest.display_override).toEqual(["fullscreen", "standalone"]);
    expect(manifest.theme_color).toBe(DEFAULT_VISUAL_GENOME.colors.ground);
    expect(manifest.background_color).toBe(DEFAULT_VISUAL_GENOME.colors.ground);
    expect(manifest.icons.some((i) => i.sizes === "192x192")).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === "512x512")).toBe(true);
    expect(manifest.icons.some((i) => i.purpose?.includes("maskable"))).toBe(true);
    for (const icon of manifest.icons) {
      expect(existsSync(join(STATIC_DIR, icon.src.replace(/^\//, ""))), icon.src).toBe(true);
    }
    for (const file of [
      "icon.svg",
      "icon-192.png",
      "icon-512.png",
      "icon-maskable-512.png",
      "apple-touch-icon-180.png",
    ]) {
      expect(existsSync(join(STATIC_DIR, file)), file).toBe(true);
    }
  });

  it("emits sw.js with a full precache list, /os and every /_astro/ file /os references, and no placeholder (Requirement 5.2)", async () => {
    const sw = await readFile(join(STATIC_DIR, "sw.js"), "utf8");
    expect(sw).not.toContain("__CLAYOS_SHELL_CACHE__");
    expect(sw).not.toContain("__CLAYOS_APP_SHELL__");
    expect(sw).toMatch(/clayos-shell-[0-9a-f]{10}/);
    const list = /APP_SHELL\s*=\s*\[([^\]]*)\]/.exec(sw)?.[1] ?? "";
    const urls = (JSON.parse(`[${list}]`) as string[]).sort();
    expect(urls.length).toBeGreaterThan(2);
    expect(urls).toContain("/os");
    expect(urls).toContain("/manifest.webmanifest");
    expect(urls.some((u) => u.endsWith(".map"))).toBe(false);
    expect(urls).not.toContain("/sw.js");
    const referenced = [...html.matchAll(/(?:href|component-url|renderer-url)="(\/_astro\/[^"]+)"/g)].map(
      (m) => m[1] ?? "",
    );
    expect(referenced.length).toBeGreaterThan(0);
    for (const url of referenced) expect(urls, url).toContain(url);
    const entries = await readdir(STATIC_DIR, { recursive: true });
    for (const url of urls.filter((u) => u !== "/" && u !== "/os")) {
      expect(
        entries.map((e) => e.split("\\").join("/")),
        url,
      ).toContain(url.slice(1));
    }
  });

  it("bundles the Simulated_Week id and the Bundled_Cache entries into the /os JavaScript (Requirement 12.9)", async () => {
    const root = (name: string) => join(ROOT, "src", "demo", name);
    const week = JSON.parse(
      await readFile(join(root("week"), "simulated-week.json"), "utf8"),
    ) as { id: string };
    const mutateDir = join(root("cache"), "mutate");
    const keys = await Promise.all(
      (await readdir(mutateDir))
        .filter((f) => f.endsWith(".json"))
        .map(async (f) => {
          const entry = JSON.parse(await readFile(join(mutateDir, f), "utf8")) as {
            contentKey: string;
          };
          return entry.contentKey;
        }),
    );
    expect(keys.length).toBeGreaterThan(0);

    // Follow the island's imports so only JavaScript that /os loads is searched.
    const seen = new Set<string>();
    const queue = [...html.matchAll(/(?:component-url|renderer-url)="(\/_astro\/[^"]+)"/g)].map(
      (m) => m[1] ?? "",
    );
    let js = "";
    while (queue.length > 0) {
      const url = queue.pop() as string;
      if (seen.has(url)) continue;
      seen.add(url);
      const code = await readFile(join(STATIC_DIR, url), "utf8");
      js += code;
      for (const m of code.matchAll(/(?:from|import\()\s*["']\.\/([^"']+\.js)["']/g)) {
        queue.push(`/_astro/${m[1]}`);
      }
    }
    expect(js).toContain(week.id);
    for (const key of keys) expect(js, key).toContain(key);
    const birth = JSON.parse(
      await readFile(join(root("cache"), "birth", "spending.json"), "utf8"),
    ) as { requests: string[] };
    expect(js).toContain(birth.requests[0] ?? "");
  });

  it("keeps lang en in the built page and ships the code that sets lang at runtime and the Spanish catalog (Requirement 6.2)", async () => {
    expect(html).toMatch(/<html lang="en">/);
    const seen = new Set<string>();
    const queue = [...html.matchAll(/(?:component-url|renderer-url)="(\/_astro\/[^"]+)"/g)].map(
      (m) => m[1] ?? "",
    );
    let js = "";
    while (queue.length > 0) {
      const url = queue.pop() as string;
      if (seen.has(url)) continue;
      seen.add(url);
      const code = await readFile(join(STATIC_DIR, url), "utf8");
      js += code;
      for (const m of code.matchAll(/(?:from|import\()\s*["']\.\/([^"']+\.js)["']/g)) {
        queue.push(`/_astro/${m[1]}`);
      }
    }
    expect(js).toMatch(/documentElement\.lang\s*=/);
    expect(js).toContain(es["settings.title"]);
  });

  it("logs exactly one PUBLIC_SITE_URL warning and the build succeeds", () => {
    // beforeAll awaits execFile, which rejects on a non-zero exit, so reaching here means exit 0.
    expect(buildLog.match(/PUBLIC_SITE_URL/g) ?? []).toHaveLength(1);
  });

  it("ships neither a key prefix nor the variable name to the client", async () => {
    const entries = await readdir(STATIC_DIR, { recursive: true });
    const files = entries.filter((entry) => TEXT_FILE.test(entry));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const content = await readFile(join(STATIC_DIR, file), "utf8");
      expect(content.includes(KEY_PREFIX), `${file} has a key prefix`).toBe(
        false,
      );
      expect(content.includes(KEY_NAME), `${file} has the variable name`).toBe(
        false,
      );
    }
  });
});
