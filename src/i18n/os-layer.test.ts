import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ICON_CELL } from "../shell/desktop/icon-layout";
import en from "./en.json";
import es from "./es.json";
import { catalogDrift, placeholders } from "./index";

/** Requirements 7.1, 7.2, 7.3: strings and accessibility of the OS layer. */

const NEW_KEY =
  /^(desktop\.|window\.(minimize|maximize|restore-size)$|dock\.open-app\.minimized$|launcher\.|topbar\.search$|visual\.gene\.wallpaper|visual\.wallpaper\.|clock\.)/;

const enCatalog = en as Record<string, string>;
const esCatalog = es as Record<string, string>;
const newKeys = Object.keys(enCatalog).filter((key) => NEW_KEY.test(key));

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("OS-layer strings (Requirement 7.1)", () => {
  it("finds the expected groups of new keys", () => {
    for (const prefix of ["desktop.", "launcher.", "clock.", "visual.wallpaper.", "visual.gene.wallpaper"]) {
      expect(newKeys.some((key) => key.startsWith(prefix))).toBe(true);
    }
    for (const key of ["window.minimize", "window.maximize", "window.restore-size", "dock.open-app.minimized", "topbar.search"]) {
      expect(newKeys).toContain(key);
    }
  });

  it("has every new key in both catalogs, non-empty, with the same placeholders", () => {
    for (const key of newKeys) {
      expect(esCatalog[key], `es.json lacks ${key}`).toBeTruthy();
      expect(placeholders(esCatalog[key] as string), key).toEqual(placeholders(enCatalog[key] as string));
    }
  });

  it("reports no drift for the whole catalogs", () => {
    expect(catalogDrift(enCatalog, esCatalog)).toEqual({ missing: [], extra: [], placeholderMismatch: [] });
  });
});

describe("OS-layer controls (Requirement 7.2)", () => {
  it("gives the desktop icon an accessible name and a target above 44px", () => {
    const source = read("shell/desktop/DesktopIcon.tsx");
    expect(source).toMatch(/aria-label=\{t\(featured \? "desktop\.icon\.featured" : "desktop\.icon"/);
    expect(ICON_CELL.width).toBeGreaterThanOrEqual(44);
    expect(ICON_CELL.height).toBeGreaterThanOrEqual(44);
  });

  it("gives the minimize button an accessible name and a 44px target", () => {
    const source = read("shell/desktop/TitleBar.tsx");
    const button = source.slice(source.indexOf("<button"), source.indexOf("</button>"));
    expect(button).toContain('aria-label={t("window.minimize"');
    expect(button).toMatch(/size-11/);
  });

  it("gives the Top_Bar search an accessible name and a 44px target", () => {
    const source = read("shell/topbar/TopBar.tsx");
    const start = source.indexOf('aria-label={t("topbar.search")}');
    expect(start).toBeGreaterThan(0);
    expect(source.slice(start, start + 300)).toMatch(/h-11 w-11/);
  });

  it("gives the Launcher a named dialog and list, and 44px options", () => {
    const source = read("shell/launcher/Launcher.tsx");
    expect(source).toContain('aria-label={t("launcher.label")}');
    expect(source).toContain('aria-label={t("launcher.results")}');
    expect(source).toContain('role="option"');
    expect(source).toMatch(/OPTION_CLASS =\s*"[^"]*min-h-11/);
  });

  it("gives the window menu items 44px targets", () => {
    expect(read("shell/desktop/WindowMenu.tsx")).toMatch(/min-h-11/);
  });
});

describe("OS-layer source files (Requirement 7.3)", () => {
  const files = [
    "shell/desktop/DesktopIcon.tsx",
    "shell/desktop/DesktopIcons.tsx",
    "shell/desktop/TitleBar.tsx",
    "shell/desktop/WindowMenu.tsx",
    "shell/desktop/WindowFrame.tsx",
    "shell/launcher/Launcher.tsx",
    "shell/topbar/TopBar.tsx",
    "kit/clock/Clock.tsx",
  ];

  it.each(files)("%s has no hex color and no custom cursor", (file) => {
    const source = read(file);
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(source).not.toMatch(/cursor:\s*(url\(|none)/);
    expect(source).not.toMatch(new RegExp(`\\bcursor-${"none"}\\b`));
  });
});
