import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Smoke tests for the project scaffold (Requirements 1.1 to 1.7).
// They read the real config files at the repository root; nothing is mocked.

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function readRootFile(name: string): string {
  return readFileSync(`${ROOT}${name}`, "utf8");
}

/**
 * True when a single `.gitignore` line would ignore `.kiro` or anything inside it.
 * Blank lines, comments and negations (`!pattern`) never count as ignore rules.
 * Accepted forms: `.kiro`, `.kiro/`, `/.kiro`, `/.kiro/`, `**\/.kiro`, `.kiro/**`,
 * `.kiro/specs`, `.kiro*`.
 */
function ignoresKiro(line: string): boolean {
  const pattern = line.trim();
  if (pattern === "" || pattern.startsWith("#") || pattern.startsWith("!")) {
    return false;
  }
  return /^(?:\/|\*\*\/)?\.kiro\*?(?:\/.*)?$/.test(pattern);
}

describe("package.json scripts", () => {
  const pkg = JSON.parse(readRootFile("package.json")) as {
    scripts?: Record<string, string>;
  };
  const scripts = pkg.scripts ?? {};

  it("defines `dev` as the Astro dev server (Requirement 1.3)", () => {
    expect(scripts.dev).toMatch(/^astro dev(\s|$)/);
  });

  it("defines `build` as the Astro production build (Requirement 1.4)", () => {
    expect(scripts.build).toMatch(/^astro build(\s|$)/);
  });

  it("defines `preview` as the Astro preview server (Requirement 1.5)", () => {
    expect(scripts.preview).toMatch(/^astro preview(\s|$)/);
  });

  it("defines `test` as exactly `vitest run`, with no watch mode (Requirement 1.6)", () => {
    expect(scripts.test).toBe("vitest run");
  });

  it("defines `validate` as the validate script (Requirement 1.7)", () => {
    expect(scripts.validate).toMatch(/scripts\/validate\.ts/);
  });

  it("runs birth-check, record-cache and capture-news with tsx", () => {
    const files: Record<string, string> = {
      "birth-check": "birth-check",
      "record-cache": "record-cache",
      "capture-news": "capture-news-snapshot",
    };
    for (const [name, file] of Object.entries(files)) {
      expect(scripts[name], name).toMatch(
        new RegExp(`^tsx(\\s+--\\S+)*\\s+scripts/${file}\\.ts$`),
      );
    }
  });
});

describe("tsconfig.json", () => {
  it("sets compilerOptions.strict to true (Requirement 1.1)", () => {
    // `parseConfigFileTextToJson` accepts comments and trailing commas, like tsc does.
    const { config, error } = ts.parseConfigFileTextToJson(
      "tsconfig.json",
      readRootFile("tsconfig.json"),
    );
    expect(error).toBeUndefined();
    expect(config?.compilerOptions?.strict).toBe(true);
  });
});

describe(".gitignore", () => {
  it("has no line that ignores .kiro (hackathon requirement)", () => {
    const offending = readRootFile(".gitignore")
      .split(/\r?\n/)
      .filter((line) => ignoresKiro(line));
    expect(offending).toEqual([]);
  });

  it("detects ignore rules for .kiro and skips comments and negations", () => {
    for (const rule of [".kiro", ".kiro/", "/.kiro", "/.kiro/", ".kiro/**", "  .kiro  ", "**/.kiro", ".kiro/specs"]) {
      expect(ignoresKiro(rule), rule).toBe(true);
    }
    for (const other of ["", "   ", "# .kiro stays tracked", "# IMPORTANT: never ignore /.kiro", "!.kiro", ".kiro-notes.md", "node_modules/", ".astro/"]) {
      expect(ignoresKiro(other), other).toBe(false);
    }
  });
});

describe(".env.example", () => {
  it("lists the AI variables and leaves the API key empty (Requirements 1.3, 23.4)", () => {
    const lines = readRootFile(".env.example").split(/\r?\n/);
    for (const name of ["ANTHROPIC_API_KEY", "ANTHROPIC_MODEL", "ANTHROPIC_FALLBACK_MODEL", "CLAYOS_CACHE_ONLY"]) {
      expect(lines.some((line) => line.startsWith(`${name}=`)), name).toBe(true);
    }
    expect(lines).toContain("ANTHROPIC_API_KEY=");
  });

  it("describes CLAYOS_CACHE_ONLY with `true`, not `1` (Requirement 19.7)", () => {
    const lines = readRootFile(".env.example").split(/\r?\n/);
    const index = lines.findIndex((line) => line.startsWith("CLAYOS_CACHE_ONLY="));
    expect(index).toBeGreaterThan(0);
    const comment = lines[index - 1] ?? "";
    expect(comment).toBe(
      "# Set to true to answer only from the cached demo responses and never call the model.",
    );
    expect(comment).not.toMatch(/\b1\b/);
  });
});

describe("fast-check", () => {
  it("is wired: a trivial property runs under fc.assert (Requirement 1.2)", () => {
    fc.assert(fc.property(fc.integer(), fc.integer(), (a, b) => a + b === b + a));
  });
});
