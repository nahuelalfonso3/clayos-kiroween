// Astro integration that finishes the Service_Worker after the build: it compiles src/sw.ts to
// <outDir>/sw.js, lists the emitted App_Shell files and derives the cache name from that list.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

const CACHE_PLACEHOLDER = "__CLAYOS_SHELL_CACHE__";
const SHELL_PLACEHOLDER = "/* __CLAYOS_APP_SHELL__ */";

/** Every file under `dir` as a path relative to it, with `/` separators, sorted. */
export function walkFiles(dir: string): string[] {
  const out: string[] = [];
  const visit = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) out.push(relative(dir, full).split(sep).join("/"));
    }
  };
  visit(dir);
  return out.sort();
}

/** Root-relative URLs of the App_Shell: emitted files except `.map` and `sw.js`, plus `/` and `/os`. */
export function buildAppShellList(files: readonly string[]): string[] {
  const urls = new Set<string>(["/", "/os"]);
  for (const file of files) {
    const rel = file.replace(/^\/+/, "");
    if (rel.endsWith(".map") || rel === "sw.js") continue;
    // The two pages are listed as `/` and `/os`, not as their index.html files.
    if (rel === "index.html" || rel === "os/index.html") continue;
    urls.add("/" + rel);
  }
  return [...urls].sort();
}

/** `clayos-shell-<hash>` of the sorted list. */
export function shellCacheName(list: readonly string[]): string {
  const hash = createHash("sha256").update([...list].sort().join("\n")).digest("hex").slice(0, 10);
  return `clayos-shell-${hash}`;
}

/** Fills both placeholders of the transpiled worker source. */
export function renderSw(source: string, cacheName: string, list: readonly string[]): string {
  return source
    .replace(CACHE_PLACEHOLDER, () => cacheName)
    .replace(SHELL_PLACEHOLDER, () => list.map((u) => JSON.stringify(u)).join(", "));
}

/** One-line warning when the Site_URL is empty or not https, else undefined. */
export function siteUrlWarning(siteUrl: string | undefined): string | undefined {
  const value = (siteUrl ?? "").trim();
  if (value === "") return "PUBLIC_SITE_URL is empty: the landing QR and install links will not point at the live site.";
  if (!/^https:\/\//i.test(value)) return `PUBLIC_SITE_URL is not https (${value}): phones cannot install the app from it.`;
  return undefined;
}

/** Transpiles `swSource` (TypeScript) and writes the finished worker to `<outDir>/sw.js`. */
export function writeServiceWorker(outDir: string, swSource: string): { cacheName: string; files: string[] } {
  const files = buildAppShellList(walkFiles(outDir));
  const cacheName = shellCacheName(files);
  const { code } = transformSync(swSource, { loader: "ts", target: "es2020" });
  writeFileSync(join(outDir, "sw.js"), renderSw(code, cacheName, files));
  return { cacheName, files };
}

export default function clayosPwa() {
  return {
    name: "clayos-pwa",
    hooks: {
      "astro:build:done": ({
        dir,
        logger,
      }: {
        dir: URL;
        logger: { info(m: string): void; warn(m: string): void };
      }) => {
        const outDir = fileURLToPath(dir);
        const source = readFileSync(new URL("../src/sw.ts", import.meta.url), "utf8");
        const { cacheName, files } = writeServiceWorker(outDir, source);
        logger.info(`sw.js written: ${cacheName}, ${files.length} files`);
        // The one PUBLIC_SITE_URL warning is printed by the Landing_Page at build (Requirement 3.4);
        // warning here too would print it twice.
      },
    },
  };
}
