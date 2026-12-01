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
