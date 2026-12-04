import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Example tests for the pilot note and the deploy guide (Requirements 18.1 to 18.7, 19.2 to 19.7).

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (name: string): string => readFileSync(`${ROOT}${name}`, "utf8");

// Built from parts so this file never holds the key prefix whole.
const KEY_PREFIX = ["sk", "ant", ""].join("-");

describe("docs/PILOT.md", () => {
  const pilot = read("docs/PILOT.md");

  it("starts with the title", () => {
    expect(pilot.startsWith("# How to try ClayOS")).toBe(true);
  });

  it("holds the tagline and the honest one-liner", () => {
    expect(pilot).toContain("An operating system made of clay: it molds itself to you.");
    expect(pilot).toContain("the OS layer of ClayOS, running as a web app");
  });

  it("lists the five steps", () => {
    for (const fragment of [
      "Open the link",
      'Start your own ClayOS"',
      "Ask for one or two apps",
      "Use them for two days",
      'Share my week"',
    ]) {
      expect(pilot, fragment).toContain(fragment);
    }
    expect(pilot).toMatch(/^1\. .*\n2\. .*\n3\. .*\n4\. .*\n5\. /m);
  });

  it("states the limits", () => {
    expect(pilot).toContain("5 Tasks");
    expect(pilot).toContain("10 births");
    expect(pilot).toContain("20 mutations");
  });

  it("explains data, memory and the issues link", () => {
    expect(pilot).toContain("What I know about you");
    expect(pilot).toMatch(/https:\/\/github\.com\/[^\s>]+\/issues/);
  });

  it("lists what ClayOS can't build yet", () => {
    expect(pilot).toContain("What ClayOS can't build yet");
    for (const item of ["messaging", "music", "video", "account in another service"]) {
      expect(pilot, item).toContain(item);
    }
  });

  it("holds no API key and no kernel claim", () => {
    expect(pilot).not.toContain(KEY_PREFIX);
    expect(pilot.toLowerCase()).not.toContain("kernel");
  });
});

describe("README.md deploy section", () => {
  const readme = read("README.md");
  const start = readme.indexOf("## Deploy to Vercel");
  const end = readme.indexOf("\n## ", start + 1);
  const deploy = start === -1 ? "" : readme.slice(start, end === -1 ? undefined : end);

  it("has the deploy section", () => {
    expect(start).toBeGreaterThanOrEqual(0);
  });

  it("names the four variables and their values", () => {
    for (const name of ["ANTHROPIC_API_KEY", "ANTHROPIC_MODEL", "ANTHROPIC_FALLBACK_MODEL", "CLAYOS_CACHE_ONLY"]) {
      expect(deploy, name).toContain(`\`${name}\``);
    }
    expect(deploy).toContain("claude-sonnet-5-5");
    expect(deploy).toContain("claude-haiku-5-5");
    expect(deploy).toContain("Cache_Only_Mode");
  });

  it("covers the spend limit, health check and local preview", () => {
    expect(deploy).toMatch(/hard monthly spend limit/);
    expect(deploy).toContain("/api/health");
    expect(deploy).toContain("cacheOnly");
    expect(deploy).toContain("npm run build");
    expect(deploy).toContain("npm run preview");
    expect(deploy).toContain(">=22.23.4");
  });

  it("links to docs/PILOT.md and holds no API key", () => {
    expect(readme).toMatch(/\]\(\.?\/?docs\/PILOT\.md\)/);
    expect(readme).not.toContain(KEY_PREFIX);
  });
});

// Example tests for the landing, PWA and simulated-week sections (Requirements 17.1 to 17.4, 14.7).
describe("README.md landing, week and install sections", () => {
  const readme = read("README.md");
  const section = (title: string): string => {
    const s = readme.indexOf(`## ${title}`);
    if (s === -1) return "";
    const e = readme.indexOf("\n## ", s + 1);
    return readme.slice(s, e === -1 ? undefined : e);
  };

  it("names PUBLIC_SITE_URL and the QR placeholder", () => {
    const site = section("Site URL and QR code");
    expect(site).toContain("`PUBLIC_SITE_URL`");
    expect(site).toContain("https");
    expect(site.toLowerCase()).toContain("placeholder");
  });

  it("describes simulate-week with both flags and never written by hand", () => {
    const week = section("The simulated week");
    expect(week).toContain("npm run simulate-week");
    expect(week).toContain("--seed=");
    expect(week).toContain("--record");
    expect(week).toContain("never written by hand");
    expect(week).toContain("Simulated week");
  });

  it("gives the three refresh commands in order", () => {
    const week = section("The simulated week");
    const a = week.indexOf("npm run record-cache");
    const b = week.indexOf("npm run simulate-week -- --record", a);
    const c = week.indexOf("npm run validate", b);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });

  it("gives the desktop and phone install steps", () => {
    const install = section("Install ClayOS");
    expect(install).toContain("**Install**");
    expect(install).toMatch(/browser menu/);
    expect(install).toContain("Android");
    expect(install).toContain("install prompt");
    expect(install).toContain("iPhone");
    expect(install).toContain("Share");
    expect(install).toContain("Add to Home Screen");
  });

  it("never presents the simulated week as a pilot result", () => {
    const week = section("The simulated week");
    const hits = [...week.matchAll(/pilot result/gi)];
    for (const hit of hits) {
      expect(week.slice(Math.max(0, hit.index - 6), hit.index).toLowerCase()).toBe("not a ");
    }
  });
});

// The desktop section (clayos-os-layer task 18, Requirements 4.6, 8.1).
describe("README.md desktop section", () => {
  const readme = read("README.md");
  const s = readme.indexOf("## The desktop");
  const e = readme.indexOf("\n## ", s + 1);
  const desktop = s === -1 ? "" : readme.slice(s, e === -1 ? undefined : e);

  it("names icons, window controls, Launcher, wallpapers and the clock", () => {
    expect(desktop).toContain("### Desktop icons");
    expect(desktop).toContain("Double-click");
    expect(desktop).toContain("### Window controls");
    for (const word of ["Minimize", "Maximize", "Restore"]) expect(desktop, word).toContain(word);
    expect(desktop).toContain("### The Launcher");
    expect(desktop).toContain("Cmd+K");
    expect(desktop).toContain("Ctrl+K");
    expect(desktop).toContain("Visual DNA");
    expect(desktop).toContain("### Wallpapers");
    expect(desktop).toContain("a forest at night wallpaper");
    expect(desktop).toContain("### The clock");
    expect(desktop).toContain("a clock for Montevideo and New York");
  });

  it("no longer says the request bar is in the middle", () => {
    expect(readme).not.toMatch(/request bar[^.\n]*(middle|center|centre)/i);
    expect(readme).not.toMatch(/Press the microphone in the request bar/);
  });
});

// Guard tests for the extras sections (clayos-extras task 18.2, Requirements 18.1, 18.2).
describe("README.md extras sections", () => {
  const readme = read("README.md");
  const section = (title: string): string => {
    const s = readme.indexOf(`### ${title}`);
    if (s === -1) return "";
    const e = readme.slice(s + 1).search(/\n##+ /);
    return e === -1 ? readme.slice(s) : readme.slice(s, s + 1 + e);
  };

  it("has the five extras sections", () => {
    expect(readme).toContain("## Extras: how to try them in the demo");
    for (const title of ["Hybrids", "Español", "Voice requests", "Pieces written by the model", "Live phone"]) {
      expect(section(title).length, title).toBeGreaterThan(`### ${title}`.length);
    }
  });

  it("names BLOB_READ_WRITE_TOKEN and the Blob steps", () => {
    const phone = section("Live phone");
    expect(phone).toContain("`BLOB_READ_WRITE_TOKEN`");
    expect(phone).toContain("**private** Blob store");
    expect(phone).toContain("Redeploy");
  });

  it("gives the piece cache recording command", () => {
    const rec = section("Recording the piece cache");
    expect(rec).toContain("npm run record-cache -- --only=pieces");
  });
});
