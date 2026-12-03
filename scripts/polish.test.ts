import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { checkAa, contrastRatio } from "../src/core/visual/contrast";
import { parseVisualGenome, type VisualGenome } from "../src/core/visual/schema";

/**
 * Guard tests for the polish rules (clayos-judges task 16.2, Requirements
 * 15.1 to 15.3): no color literals, type only from the scale, and AA / focus
 * contrast under every shipped generation.
 */

const ROOT = join(__dirname, "..");
const SCOPE = ["src/pages/index.astro", "src/pages/_landing", "src/shell/judge-tour", "src/shell/time-slider"];
const SOURCE_EXT = /\.(astro|tsx|ts|css)$/;
const TEST_FILE = /\.(test|prop\.test)\.(ts|tsx)$/;
const TYPE_SCALE = new Set([12, 13, 14, 15, 17, 20, 26, 32, 46, 60]);
const TAILWIND_SIZES: Record<string, number> = {
  xs: 12, sm: 14, base: 15, lg: 17, xl: 20, "2xl": 26, "3xl": 32, "4xl": 46, "5xl": 60,
};

function collect(path: string): string[] {
  const full = join(ROOT, path);
  if (statSync(full).isFile()) return [path];
  return readdirSync(full).flatMap((name) => {
    const child = join(path, name);
    if (statSync(join(ROOT, child)).isDirectory()) return collect(child);
    return SOURCE_EXT.test(name) && !TEST_FILE.test(name) ? [child] : [];
  });
}

const files = SCOPE.flatMap(collect);
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

describe("polish guards: scoped files", () => {
  it("covers the landing, the tour and the slider", () => {
    expect(files).toContain("src/pages/index.astro");
    expect(files.some((f) => f.startsWith("src/pages/_landing/"))).toBe(true);
    expect(files.some((f) => f.startsWith("src/shell/judge-tour/"))).toBe(true);
    expect(files.some((f) => f.startsWith("src/shell/time-slider/"))).toBe(true);
  });

  it("has no hex, rgb( or hsl( color literal", () => {
    const literal = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    const offenders: string[] = [];
    for (const file of files) {
      read(file).split("\n").forEach((line, i) => {
        // `&#8217;`-style entities and `href="#id"` anchors are not colors.
        const cleaned = line.replace(/&#\w+;/g, "").replace(/href="#[^"]*"/g, "");
        if (literal.test(cleaned)) offenders.push(`${file}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it("uses only font sizes from the type scale", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const text = read(file);
      for (const m of text.matchAll(/font-size\s*:\s*([^;}\n]+)/g)) {
        const value = (m[1] as string).trim();
        const px = /^(\d+(?:\.\d+)?)px$/.exec(value);
        // Non-px values (var(), inherit) are allowed; px values must be on the scale.
        if (px && !TYPE_SCALE.has(Number(px[1]))) offenders.push(`${file}: font-size ${value}`);
        if (!px && /\d(rem|em)\b/.test(value)) offenders.push(`${file}: font-size ${value}`);
      }
      for (const m of text.matchAll(/\btext-\[(\d+(?:\.\d+)?)px\]/g)) {
        if (!TYPE_SCALE.has(Number(m[1]))) offenders.push(`${file}: ${m[0]}`);
      }
      for (const m of text.matchAll(/\btext-(xs|sm|base|lg|xl|[2-9]xl)\b/g)) {
        if (!(m[1] as string in TAILWIND_SIZES)) offenders.push(`${file}: ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("never removes the outline without a replacement ring", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const text = read(file);
      const removes = /outline-none|outline:\s*(none|0)\b/.test(text);
      const replaces = /focus-within:|focus-visible:ring|focus:ring|focus-visible\s*\{[^}]*outline:\s*\d/.test(text);
      if (removes && !replaces) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });

  it("has no emoji and no custom cursor", () => {
    const emoji = /\p{Extended_Pictographic}/u;
    const offenders = files.filter((f) => emoji.test(read(f)) || /cursor:\s*(url\(|none)/.test(read(f)));
    expect(offenders).toEqual([]);
  });
});

describe("polish guards: shipped generations", () => {
  const generations = ["arcilla-viva", "dusk", "library"].map((name) => {
    const parsed = parseVisualGenome(JSON.parse(readFileSync(join(ROOT, `genomes/visual/${name}.json`), "utf8")));
    if (!parsed.ok) throw new Error(`${name} does not validate`);
    return parsed.value as VisualGenome;
  });

  it.each(generations.map((g) => [g.name ?? g.id, g] as const))("%s: required text pairs pass AA", (_n, genome) => {
    expect(checkAa(genome)).toEqual({ pass: true });
  });

  it.each(generations.map((g) => [g.name ?? g.id, g] as const))(
    "%s: landing text pairs (muted on ground, on-accent on accent) reach 4.5:1",
    (_n, g) => {
      expect(contrastRatio(g.colors.muted, g.colors.ground)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(g.colors.ink, g.colors.ground)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(g.colors.onAccent, g.colors.accent)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(generations.map((g) => [g.name ?? g.id, g] as const))(
    "%s: the accent focus ring reaches 3:1 on every surface it sits on",
    (_n, g) => {
      for (const surface of [g.colors.ground, g.colors.surface, g.colors.field] as const) {
        expect(contrastRatio(g.colors.accent, surface)).toBeGreaterThanOrEqual(3);
      }
    },
  );

  it("the landing focus ring is the accent variable", () => {
    const css = read("src/pages/index.astro");
    expect(css).toMatch(/:focus-visible[^{]*\{[^}]*outline:\s*2px solid var\(--clay-color-accent\)/);
    expect(relative(ROOT, join(ROOT, "src/pages/index.astro"))).toBe("src/pages/index.astro");
  });
});

// Guard tests for the extras surfaces (clayos-extras task 18.2, Requirements 17.2, 17.3).
describe("polish guards: extras surfaces", () => {
  const extrasScope = [
    "src/shell/hybrids",
    "src/shell/i18n",
    "src/shell/pieces",
    "src/shell/sync",
    "src/shell/evolution-lab/CrossControl.tsx",
    "src/shell/request-bar/VoiceButton.tsx",
  ];
  const extras = extrasScope.flatMap(collect);

  it("covers the new folders and files", () => {
    for (const prefix of extrasScope) expect(extras.some((f) => f.startsWith(prefix)), prefix).toBe(true);
  });

  it("has no hex, rgb( or hsl( color literal", () => {
    const literal = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    const offenders: string[] = [];
    for (const file of extras) {
      read(file).split("\n").forEach((line, i) => {
        const cleaned = line.replace(/&#\w+;/g, "").replace(/href="#[^"]*"/g, "");
        if (literal.test(cleaned)) offenders.push(`${file}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it("uses only font sizes from the type scale", () => {
    const offenders: string[] = [];
    for (const file of extras) {
      const text = read(file);
      for (const m of text.matchAll(/font-size\s*:\s*([^;}\n]+)/g)) {
        const value = (m[1] as string).trim();
        const px = /^(\d+(?:\.\d+)?)px$/.exec(value);
        if (px && !TYPE_SCALE.has(Number(px[1]))) offenders.push(`${file}: font-size ${value}`);
        if (!px && /\d(rem|em)\b/.test(value)) offenders.push(`${file}: font-size ${value}`);
      }
      for (const m of text.matchAll(/\btext-\[(\d+(?:\.\d+)?)px\]/g)) {
        if (!TYPE_SCALE.has(Number(m[1]))) offenders.push(`${file}: ${m[0]}`);
      }
      for (const m of text.matchAll(/\bfontSize\s*:\s*(\d+(?:\.\d+)?)\b/g)) {
        if (!TYPE_SCALE.has(Number(m[1]))) offenders.push(`${file}: ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
