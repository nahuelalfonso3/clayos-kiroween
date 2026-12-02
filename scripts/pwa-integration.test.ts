import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildAppShellList, siteUrlWarning, writeServiceWorker } from "./pwa-integration";

const swSource = readFileSync(new URL("../src/sw.ts", import.meta.url), "utf8");

describe("pwa-integration", () => {
  it("lists emitted files without maps and sw.js, with / and /os", () => {
    expect(buildAppShellList(["index.html", "os/index.html", "_astro/a.js", "_astro/a.js.map", "sw.js"])).toEqual([
      "/",
      "/_astro/a.js",
      "/os",
    ]);
  });

  it("writes sw.js with no placeholder left and a new cache name when a file is added", () => {
    const dir = mkdtempSync(join(tmpdir(), "pwa-"));
    mkdirSync(join(dir, "_astro"));
    writeFileSync(join(dir, "index.html"), "x");
    writeFileSync(join(dir, "_astro", "a.js"), "x");
    writeFileSync(join(dir, "_astro", "a.js.map"), "x");
    const first = writeServiceWorker(dir, swSource);
    const js = readFileSync(join(dir, "sw.js"), "utf8");
    expect(js).not.toContain("__CLAYOS_");
    expect(js).toContain(first.cacheName);
    expect(js).not.toContain("a.js.map");
    expect(js).toMatch(/APP_SHELL = \[\s*"\/", "\/_astro\/a\.js", "\/os"\s*\]/);
    writeFileSync(join(dir, "_astro", "b.css"), "x");
    expect(writeServiceWorker(dir, swSource).cacheName).not.toBe(first.cacheName);
  });

  it("lists nested files of a temp outDir, with pages as / and /os", () => {
    const dir = mkdtempSync(join(tmpdir(), "pwa-"));
    mkdirSync(join(dir, "os"));
    mkdirSync(join(dir, "_astro"));
    for (const f of ["index.html", "os/index.html", "_astro/x.js.map", "icon.png"]) writeFileSync(join(dir, f), "x");
    expect(writeServiceWorker(dir, swSource).files).toEqual(["/", "/icon.png", "/os"]);
  });
  it("warns on empty or non-https Site_URL only", () => {
    expect(siteUrlWarning("")).toBeTruthy();
    expect(siteUrlWarning("http://x.dev")).toBeTruthy();
    expect(siteUrlWarning("https://x.dev")).toBeUndefined();
  });
});
