import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type { AppGenome } from "../src/core/genome/schema";
import { VisualGenomeSchema, type VisualGenome } from "../src/core/visual/schema";
import { countProblems, formatReport, main, runValidation, type SchemaFailure, type ValidationReport } from "./validate";
import { VALIDATION_REGISTRY, type RegistryEntry } from "./validation-registry";

// Integration tests for `scripts/validate.ts` (Requirements 2.3, 14.1 to 14.12).
//
// Every fixture is a small repository tree under a fresh `fs.mkdtemp` directory, removed after the test, so the
// real tree is never touched. Valid fixtures are COPIES of the genomes the repository ships; broken variants are
// derived from them by editing the parsed JSON, so a passing fixture is a real genome and a failing one differs
// from it by exactly one fault. Nothing is mocked: `runValidation` reads the files, the real schemas and scans run.
// The fixture text below contains forbidden forms such as `Math.random()` as plain strings. This file lives under
// `scripts/`, which the scans of the real repository never read (cursor scan: `src/` only; core scans: `src/core/`).

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const VALIDATE_SCRIPT = join(REPO_ROOT, "scripts", "validate.ts");
const TSX_CLI = createRequire(import.meta.url).resolve("tsx/cli");

const ARCILLA_VIVA = "genomes/visual/arcilla-viva.json";
const DUSK = "genomes/visual/dusk.json";
const LIBRARY = "genomes/visual/library.json";
const DEV_NEWS = "powers/clayos-genome/skills/write-app-genome/references/example-dev-news.json";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A fresh, empty fixture tree. */
function makeTree(): string {
  const dir = mkdtempSync(join(tmpdir(), "clayos-validate-"));
  tempDirs.push(dir);
  return dir;
}

function write(root: string, relativePath: string, content: string): void {
  const target = join(root, relativePath);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function writeJson(root: string, relativePath: string, value: unknown): void {
  write(root, relativePath, `${JSON.stringify(value, null, 2)}\n`);
}

/** Copies a file the repository ships into the fixture tree, byte for byte. */
function copyFromRepo(root: string, repoPath: string, treePath: string = repoPath): void {
  const target = join(root, treePath);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(join(REPO_ROOT, repoPath), target);
}

function readRepoJson<T>(repoPath: string): T {
  return JSON.parse(readFileSync(join(REPO_ROOT, repoPath), "utf8")) as T;
}

const lines = (...parts: string[]): string => `${parts.join("\n")}\n`;

/** A tree in which every check passes: two real genomes plus clean source files. */
function makeCleanTree(): string {
  const root = makeTree();
  copyFromRepo(root, ARCILLA_VIVA);
  copyFromRepo(root, DEV_NEWS, "genomes/apps/dev-news.json");
  write(root, "src/shell/styles.css", lines("a {", "  cursor: pointer;", "}"));
  write(
    root,
    "src/core/store/clean.ts",
    lines(
      'import { other } from "../genome/other";',
      "export const parse = (text: string): Date => new Date(text);",
      "export const same = other;",
    ),
  );
  write(root, "src/core/time/clock.ts", lines("export const now = (): number => Date.now();"));
  return root;
}

/** A visual genome with the given fault, derived from the shipped default species. */
function lowContrastGenome(): VisualGenome {
  const { wallpaper: _wallpaper, ...genome } = readRepoJson<VisualGenome>(ARCILLA_VIVA);
  return { ...genome, id: "visual-low-contrast", colors: { ...genome.colors, ink: genome.colors.ground } };
}

type CheckName =
  | "schema"
  | "contrast"
  | "customCursors"
  | "coreBoundary"
  | "determinism"
  | "kitBoundary"
  | "apiKeyName";

/** The names of the checks that reported something. */
function failingChecks(report: ValidationReport): CheckName[] {
  const names: CheckName[] = [
    "schema",
    "contrast",
    "customCursors",
    "coreBoundary",
    "determinism",
    "kitBoundary",
    "apiKeyName",
  ];
  return names.filter((name) => report[name].length > 0);
}

function schemaFailure(report: ValidationReport, file: string): SchemaFailure {
  const failure = report.schema.find((candidate) => candidate.file === file);
  if (failure === undefined) throw new Error(`no schema failure for ${file}`);
  return failure;
}

/** The failing field paths of a schema failure; empty for an unreadable-JSON failure. */
function fieldPaths(failure: SchemaFailure): string[] {
  return "errors" in failure ? failure.errors.map((error) => error.path) : [];
}

/** Runs `main` in this process with captured output, restoring `process.exitCode` afterwards. */
function runMain(args: string[]): { report: ValidationReport | null; output: string; exitCode: typeof process.exitCode } {
  const previous = process.exitCode;
  const chunks: string[] = [];
  try {
    process.exitCode = undefined;
    const report = main(args, (text) => chunks.push(text));
    return { report, output: chunks.join(""), exitCode: process.exitCode };
  } finally {
    process.exitCode = previous;
  }
}

/** Runs the real CLI, `tsx scripts/validate.ts <root>`, in a child process. */
function runCli(root: string): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [TSX_CLI, VALIDATE_SCRIPT, root], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    timeout: 90_000,
  });
  expect(result.error).toBeUndefined();
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

// ---------------------------------------------------------------------------
// The real repository
// ---------------------------------------------------------------------------

describe("runValidation on the repository root (Requirements 6.4, 14.1, 14.5, 14.8, 14.9)", () => {
  const report = runValidation(REPO_ROOT);

  it("succeeds with every failure list empty", () => {
    expect(report.ok).toBe(true);
    expect(report.schema).toEqual([]);
    expect(report.contrast).toEqual([]);
    expect(report.customCursors).toEqual([]);
    expect(report.coreBoundary).toEqual([]);
    expect(report.determinism).toEqual([]);
    expect(countProblems(report)).toBe(0);
  });

  it("reports the three visual genomes and example-dev-news.json as passing", () => {
    expect(report.validated).toEqual(expect.arrayContaining([ARCILLA_VIVA, DUSK, LIBRARY, DEV_NEWS]));
  });

  it("prints an OK verdict that counts the validated files", () => {
    const output = formatReport(report);
    expect(output.split("\n").at(-1)).toBe(`validate: OK (${report.validated.length} files validated)`);
    expect(output).toContain(`  ${DEV_NEWS}`);
  });
});

// ---------------------------------------------------------------------------
// A clean tree (Requirement 14.5)
// ---------------------------------------------------------------------------

describe("a clean fixture tree (Requirement 14.5)", () => {
  it("passes every check", () => {
    const report = runValidation(makeCleanTree());
    expect(report.ok).toBe(true);
    expect(failingChecks(report)).toEqual([]);
    expect(report.validated).toEqual(["genomes/apps/dev-news.json", "genomes/visual/arcilla-viva.json"]);
    expect(report.notValidatedYet).toEqual([]);
    expect(formatReport(report).split("\n").at(-1)).toBe("validate: OK (2 files validated)");
  });

  it("treats an empty tree and missing scanned folders as clean", () => {
    const report = runValidation(makeTree());
    expect(report.ok).toBe(true);
    expect(report.validated).toEqual([]);
    expect(formatReport(report).split("\n").at(-1)).toBe("validate: OK (0 files validated)");
  });
});

// ---------------------------------------------------------------------------
// Schema validation (Requirements 14.1, 14.4, 14.6, 14.8, 14.9)
// ---------------------------------------------------------------------------

describe("schema validation (Requirements 14.1, 14.4, 14.6, 14.8, 14.9)", () => {
  it("validates files under every registered folder with the schema the registry assigns", () => {
    const root = makeTree();
    copyFromRepo(root, ARCILLA_VIVA);
    copyFromRepo(root, DEV_NEWS, "genomes/apps/dev-news.json");
    copyFromRepo(root, DEV_NEWS, "src/demo/genomes/dev-news.json");
    copyFromRepo(root, DEV_NEWS);
    const report = runValidation(root);
    expect(report.ok).toBe(true);
    expect(report.validated).toEqual([
      "genomes/apps/dev-news.json",
      ARCILLA_VIVA,
      DEV_NEWS,
      "src/demo/genomes/dev-news.json",
    ]);
  });

  it("fails a malformed app genome under genomes/apps/, naming the file, each field path and the reason (14.4)", () => {
    const root = makeCleanTree();
    const genome = readRepoJson<AppGenome>(DEV_NEWS);
    const [first, ...rest] = genome.blocks;
    writeJson(root, "genomes/apps/bad.json", {
      ...genome,
      id: "bad-v1",
      blocks: [{ ...first, type: "carousel" }, ...rest],
      extra: 1,
    });

    const report = runValidation(root);
    expect(report.ok).toBe(false);
    expect(failingChecks(report)).toEqual(["schema"]);
    expect(report.validated).not.toContain("genomes/apps/bad.json");

    const failure = schemaFailure(report, "genomes/apps/bad.json");
    expect(failure.schemaName).toBe("app-genome");
    expect(fieldPaths(failure)).toEqual(["blocks.0.type", "extra"]);

    const output = formatReport(report);
    expect(output).toContain("FAIL Schema validation (1)");
    expect(output).toMatch(/^ {2}genomes\/apps\/bad\.json: blocks\.0\.type: .*expected one of: .*"list"/m);
    expect(output).toContain('  genomes/apps/bad.json: extra: Unknown field "extra" is not allowed here');
    expect(output.split("\n").at(-1)).toBe("validate: FAILED (1 problem)");
  });

  it("fails a visual genome that has a cursor key, because the format has no cursor gene", () => {
    const root = makeCleanTree();
    writeJson(root, "genomes/visual/cursor.json", { ...readRepoJson<VisualGenome>(ARCILLA_VIVA), id: "visual-cursor", cursor: "none" });

    const report = runValidation(root);
    expect(failingChecks(report)).toEqual(["schema"]);
    const failure = schemaFailure(report, "genomes/visual/cursor.json");
    expect(failure.schemaName).toBe("visual-genome");
    expect(fieldPaths(failure)).toEqual(["cursor"]);
    expect(formatReport(report)).toContain('  genomes/visual/cursor.json: cursor: Unknown field "cursor" is not allowed here');
  });

  it("reports a genome that does not match the format instead of loosening the schema (14.6)", () => {
    const root = makeCleanTree();
    const genome = readRepoJson<Partial<VisualGenome>>(ARCILLA_VIVA);
    delete genome.motion;
    writeJson(root, "genomes/visual/no-motion.json", { ...genome, id: "visual-no-motion" });

    const report = runValidation(root);
    expect(report.ok).toBe(false);
    expect(failingChecks(report)).toEqual(["schema"]);
    expect(fieldPaths(schemaFailure(report, "genomes/visual/no-motion.json"))).toEqual(["motion"]);
    expect(report.validated).not.toContain("genomes/visual/no-motion.json");
  });

  it("names a routed file that is not valid JSON, and never runs the contrast check on it", () => {
    const root = makeCleanTree();
    write(root, "genomes/visual/broken.json", '{ "format": 1,');

    const report = runValidation(root);
    expect(report.ok).toBe(false);
    expect(failingChecks(report)).toEqual(["schema"]);
    const failure = schemaFailure(report, "genomes/visual/broken.json");
    expect(failure).toMatchObject({ schemaName: "visual-genome", message: expect.stringContaining("invalid JSON") });
    expect(formatReport(report)).toContain("  genomes/visual/broken.json: invalid JSON: ");
  });

  it("does not run the contrast check on a genome that fails the schema", () => {
    const root = makeCleanTree();
    writeJson(root, "genomes/visual/both.json", { ...lowContrastGenome(), cursor: "none" });

    const report = runValidation(root);
    expect(failingChecks(report)).toEqual(["schema"]);
    expect(report.contrast).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// AA contrast (Requirement 14.2)
// ---------------------------------------------------------------------------

describe("AA contrast (Requirement 14.2)", () => {

  it("passes the three shipped looks with their wallpapers (Requirement 5.2)", () => {
    const root = makeCleanTree();
    writeJson(root, "genomes/visual/dusk.json", readRepoJson<VisualGenome>(DUSK));
    writeJson(root, "genomes/visual/library.json", readRepoJson<VisualGenome>(LIBRARY));
    const report = runValidation(root);
    expect(report.contrast).toEqual([]);
    expect(report.validated).toEqual(expect.arrayContaining([ARCILLA_VIVA, DUSK, LIBRARY]));
  });
  it("reports a wallpaper that ink cannot be read over as an ink/wallpaper pair (Requirement 5.4)", () => {
    const root = makeCleanTree();
    const base = lowContrastGenome();
    const genome = {
      ...base,
      id: "visual-bad-wallpaper",
      colors: { ...base.colors, ink: "#808080", ground: "#909090", surface: "#909090" },
      wallpaper: { kind: "gradient", from: "ground", to: "ink", angle: 180, pattern: "none" },
    };
    writeJson(root, "genomes/visual/bad-wallpaper.json", genome);

    const report = runValidation(root);
    const failure = report.contrast.find((entry) => entry.file === "genomes/visual/bad-wallpaper.json");
    expect(failure?.failing.map((entry) => entry.pair)).toContainEqual(["ink", "wallpaper"]);
    expect(formatReport(report)).toMatch(/bad-wallpaper\.json: ink on wallpaper has contrast \d+\.\d\d:1/);
  });
  it("fails a sub-AA visual genome under genomes/visual/, naming the file and each failing pair", () => {
    const root = makeCleanTree();
    writeJson(root, "genomes/visual/low-contrast.json", lowContrastGenome());

    const report = runValidation(root);
    expect(report.ok).toBe(false);
    // It is a valid genome, so it passes the schema check and only the contrast check objects.
    expect(failingChecks(report)).toEqual(["contrast"]);
    expect(report.validated).toContain("genomes/visual/low-contrast.json");

    expect(report.contrast).toHaveLength(1);
    const [failure] = report.contrast;
    expect(failure?.file).toBe("genomes/visual/low-contrast.json");
    expect(failure?.failing.map((entry) => entry.pair)).toEqual([
      ["ink", "ground"],
      ["ink", "surface"],
    ]);

    const output = formatReport(report);
    expect(output).toContain("FAIL AA contrast (1)");
    expect(output).toContain(
      "  genomes/visual/low-contrast.json: ink on ground has contrast 1.00:1, below the 4.5:1 AA minimum",
    );
    expect(output).toMatch(/^ {2}genomes\/visual\/low-contrast\.json: ink on surface has contrast 1\.\d\d:1, below the 4\.5:1 AA minimum$/m);
    expect(output.split("\n").at(-1)).toBe("validate: FAILED (1 problem)");
  });

  it("names only the pair that fails when one pair is below 4.5:1", () => {
    const root = makeCleanTree();
    const genome = readRepoJson<VisualGenome>(ARCILLA_VIVA);
    writeJson(root, "genomes/visual/flat-button.json", {
      ...genome,
      id: "visual-flat-button",
      colors: { ...genome.colors, onAccent: genome.colors.accent },
    });

    const report = runValidation(root);
    expect(failingChecks(report)).toEqual(["contrast"]);
    expect(report.contrast[0]?.failing.map((entry) => entry.pair)).toEqual([["onAccent", "accent"]]);
  });
});

// ---------------------------------------------------------------------------
// Custom cursor (Requirement 14.3)
// ---------------------------------------------------------------------------

describe("custom cursor scan (Requirement 14.3)", () => {
  // [what is used, file, content, line the offending text is on]
  const FORBIDDEN: [string, string, string, number][] = [
    ["cursor: url(", "src/shell/cursor.css", lines("a {", "  cursor: url(hand.cur), auto;", "}"), 2],
    ["cursor: none", "src/shell/hidden.css", lines("a {", "  cursor: none;", "}"), 2],
    ["the cursor-none class", "src/kit/piece.tsx", lines('export const A = () => <div className="cursor-none" />;'), 1],
  ];

  it.each(FORBIDDEN)("fails a src/ file that uses %s, naming the file and the line", (_label, path, content, line) => {
    const root = makeCleanTree();
    write(root, path, content);

    const report = runValidation(root);
    expect(report.ok).toBe(false);
    expect(failingChecks(report)).toEqual(["customCursors"]);
    expect(report.customCursors).toEqual([expect.objectContaining({ file: path, line })]);

    const output = formatReport(report);
    expect(output).toContain("FAIL Custom cursor (1)");
    expect(output).toContain(`  ${path}:${line}: sets a custom cursor`);
    expect(output.split("\n").at(-1)).toBe("validate: FAILED (1 problem)");
  });

  it("names every offending file", () => {
    const root = makeCleanTree();
    write(root, "src/shell/b.css", lines("a { cursor: none; }"));
    write(root, "src/kit/a.css", lines("a { cursor: url(x.cur); }"));

    const report = runValidation(root);
    expect(report.customCursors.map((finding) => finding.file)).toEqual(["src/kit/a.css", "src/shell/b.css"]);
  });

  it("flags public/ text files and skips binary files there", () => {
    const root = makeCleanTree();
    write(root, "public/x.css", lines("a { cursor: none; }"));
    write(root, "public/icon.png", "cursor: none");

    const report = runValidation(root);
    expect(report.customCursors).toEqual([expect.objectContaining({ file: "public/x.css", line: 1 })]);
  });

  it("does not flag the same text outside src/, or a normal pointer cursor inside it", () => {
    const root = makeCleanTree();
    write(root, "docs/example.css", lines("a { cursor: none; }"));
    write(root, "public/example.css", lines("a { cursor: pointer; }"));
    write(root, "scripts/example.tsx", lines('export const A = () => <div className="cursor-none" />;'));
    write(root, "src/shell/pointer.css", lines("button { cursor: pointer; }"));

    const report = runValidation(root);
    expect(report.ok).toBe(true);
    expect(report.customCursors).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Core import boundary (Requirement 2.3)
// ---------------------------------------------------------------------------

describe("core import boundary (Requirement 2.3)", () => {
  it("fails a core module importing from src/shell/, naming the file, the line and the reason", () => {
    const root = makeCleanTree();
    write(
      root,
      "src/core/store/leaky.ts",
      lines('import { openWindow } from "../../shell/desktop";', "export const open = openWindow;"),
    );

    const report = runValidation(root);
    expect(report.ok).toBe(false);
    expect(failingChecks(report)).toEqual(["coreBoundary"]);
    expect(report.coreBoundary).toEqual([
      expect.objectContaining({ file: "src/core/store/leaky.ts", line: 1, reason: expect.stringContaining("src/shell/") }),
    ]);

    const output = formatReport(report);
    expect(output).toContain("FAIL Core import boundary (1)");
    expect(output).toContain('  src/core/store/leaky.ts:1: imports "../../shell/desktop": it resolves into src/shell/');
    expect(output.split("\n").at(-1)).toBe("validate: FAILED (1 problem)");
  });

  it("fails a core module importing React", () => {
    const root = makeCleanTree();
    write(root, "src/core/store/view.ts", lines("// a view does not belong here", 'import { useState } from "react";', "export const s = useState;"));

    const report = runValidation(root);
    expect(failingChecks(report)).toEqual(["coreBoundary"]);
    expect(report.coreBoundary).toEqual([
      expect.objectContaining({ file: "src/core/store/view.ts", line: 2, reason: expect.stringContaining("React") }),
    ]);
  });

  it.each(["kit", "ai", "pages"])("fails a core module importing from src/%s/", (layer) => {
    const root = makeCleanTree();
    write(root, "src/core/store/leaky.ts", lines(`import { thing } from "../../${layer}/thing";`, "export const x = thing;"));

    const report = runValidation(root);
    expect(failingChecks(report)).toEqual(["coreBoundary"]);
    expect(report.coreBoundary[0]).toMatchObject({ file: "src/core/store/leaky.ts" });
    expect(report.coreBoundary[0]?.reason).toContain(`src/${layer}/`);
  });

  it("does not flag the same imports outside src/core/", () => {
    const root = makeCleanTree();
    write(root, "src/shell/desktop.ts", lines('import { useState } from "react";', 'import { thing } from "../kit/thing";', "export const s = [useState, thing];"));

    const report = runValidation(root);
    expect(report.ok).toBe(true);
    expect(report.coreBoundary).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Kit import boundary (Requirement 10.3)
// ---------------------------------------------------------------------------

describe("kit import boundary (Requirement 10.3)", () => {
  it("fails a kit piece importing from src/shell/, naming the file, the line and the reason", () => {
    const root = makeCleanTree();
    write(root, "src/kit/list/leaky.tsx", lines('import { x } from "../../shell/x";', "export const y = x;"));

    const report = runValidation(root);
    expect(report.ok).toBe(false);
    expect(failingChecks(report)).toEqual(["kitBoundary"]);
    expect(report.kitBoundary).toHaveLength(1);
    expect(report.kitBoundary[0]).toMatchObject({ file: "src/kit/list/leaky.tsx", line: 1 });
    expect(report.kitBoundary[0]?.reason).toContain("src/shell/");

    const output = formatReport(report);
    expect(output).toContain("FAIL Kit import boundary (1)");
    expect(output).toContain("src/kit/list/leaky.tsx:1:");
  });
});

// ---------------------------------------------------------------------------
// Core determinism (Requirement 14.7)
// ---------------------------------------------------------------------------

describe("core determinism scan (Requirement 14.7)", () => {
  const FORBIDDEN: [string, string][] = [
    ["Math.random()", "export const roll = (): number => Math.random();"],
    ["Date.now()", "export const stamp = (): number => Date.now();"],
    ["new Date() with no arguments", "export const today = (): Date => new Date();"],
  ];

  it.each(FORBIDDEN)("fails a core module outside time/ that calls %s, naming the file and the line", (call, statement) => {
    const root = makeCleanTree();
    write(root, "src/core/evolution/roll.ts", lines("// to be injected later", statement));

    const report = runValidation(root);
    expect(report.ok).toBe(false);
    expect(failingChecks(report)).toEqual(["determinism"]);
    expect(report.determinism).toEqual([expect.objectContaining({ file: "src/core/evolution/roll.ts", line: 2 })]);

    const output = formatReport(report);
    expect(output).toContain("FAIL Core determinism (1)");
    expect(output).toContain(`  src/core/evolution/roll.ts:2: calls ${call}`);
    expect(output.split("\n").at(-1)).toBe("validate: FAILED (1 problem)");
  });

  it("does not flag the same calls under src/core/time/, outside src/core/, or new Date with an argument", () => {
    const root = makeCleanTree();
    write(root, "src/core/time/seed.ts", lines("export const roll = (): number => Math.random();", "export const stamp = (): number => Date.now();"));
    write(root, "src/shell/clock.ts", lines("export const roll = (): number => Math.random();", "export const today = (): Date => new Date();"));
    write(root, "src/core/evolution/fixed.ts", lines('export const epoch = new Date("2026-01-01T00:00:00Z");'));

    const report = runValidation(root);
    expect(report.ok).toBe(true);
    expect(report.determinism).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Files no registry entry matches (Requirements 14.10, 14.11)
// ---------------------------------------------------------------------------

describe('"not validated yet" files (Requirements 14.10, 14.11)', () => {
  it("lists a src/demo/unrouted/x.json-shaped file and still succeeds", () => {
    const root = makeCleanTree();
    writeJson(root, "src/demo/unrouted/x.json", [{ text: "Track what I spend" }, { text: "A 7-minute workout timer" }]);

    const report = runValidation(root);
    expect(report.ok).toBe(true);
    expect(report.notValidatedYet).toEqual(["src/demo/unrouted/x.json"]);
    expect(report.validated).not.toContain("src/demo/unrouted/x.json");
    expect(report.schema).toEqual([]);

    const output = formatReport(report);
    expect(output).toContain("Not validated yet (1)");
    expect(output).toContain("  src/demo/unrouted/x.json");
    expect(output.split("\n").at(-1)).toBe("validate: OK (2 files validated)");
  });

  it("never parses an unmatched file, so it cannot fail the run even when it is not JSON or looks like a broken genome", () => {
    const root = makeCleanTree();
    write(root, "genomes/drafts/wip.json", "{ this is not json");
    writeJson(root, "genomes/drafts/almost.json", { format: 1, id: "almost-v1", blocks: "none" });
    writeJson(root, "src/demo/cache/birth.json", { anything: true });

    const report = runValidation(root);
    expect(report.ok).toBe(true);
    expect(report.notValidatedYet).toEqual(["genomes/drafts/almost.json", "genomes/drafts/wip.json", "src/demo/cache/birth.json"]);
    expect(failingChecks(report)).toEqual([]);
  });

  it("keeps listing unmatched files when something else fails, without counting them as problems", () => {
    const root = makeCleanTree();
    writeJson(root, "src/demo/unrouted/x.json", ["Track what I spend"]);
    write(root, "src/shell/hidden.css", lines("a { cursor: none; }"));

    const report = runValidation(root);
    expect(report.ok).toBe(false);
    expect(report.notValidatedYet).toEqual(["src/demo/unrouted/x.json"]);
    expect(countProblems(report)).toBe(1);
    expect(formatReport(report).split("\n").at(-1)).toBe("validate: FAILED (1 problem)");
  });
});

// ---------------------------------------------------------------------------
// A registry extended without changing the checks (Requirement 14.12)
// ---------------------------------------------------------------------------

describe("a custom registry (Requirement 14.12)", () => {
  const requestsEntry: RegistryEntry = {
    pattern: "src/demo/unrouted/x.json",
    schemaName: "birth-requests",
    schema: z.array(z.string()).min(1),
  };
  const extended: readonly RegistryEntry[] = [...VALIDATION_REGISTRY, requestsEntry];

  it("validates a newly registered file with the new schema", () => {
    const root = makeCleanTree();
    writeJson(root, "src/demo/unrouted/x.json", ["Track what I spend", "A 7-minute workout timer"]);

    const report = runValidation(root, extended);
    expect(report.ok).toBe(true);
    expect(report.validated).toContain("src/demo/unrouted/x.json");
    expect(report.notValidatedYet).toEqual([]);
  });

  it("reports a newly registered file that breaks its schema, naming the schema and the field", () => {
    const root = makeCleanTree();
    writeJson(root, "src/demo/unrouted/x.json", ["Track what I spend", 7]);

    const withDefault = runValidation(root);
    expect(withDefault.ok).toBe(true);
    expect(withDefault.notValidatedYet).toEqual(["src/demo/unrouted/x.json"]);

    const report = runValidation(root, extended);
    expect(report.ok).toBe(false);
    expect(failingChecks(report)).toEqual(["schema"]);
    const failure = schemaFailure(report, "src/demo/unrouted/x.json");
    expect(failure.schemaName).toBe("birth-requests");
    expect(fieldPaths(failure)).toEqual(["1"]);
    expect(formatReport(report)).toContain("  src/demo/unrouted/x.json: 1: ");
  });

  it("runs the same contrast check on a new entry that uses the visual genome schema", () => {
    const root = makeCleanTree();
    writeJson(root, "genomes/drafts/dim.json", lowContrastGenome());
    const withDrafts: readonly RegistryEntry[] = [
      ...VALIDATION_REGISTRY,
      { pattern: "genomes/drafts/**", schemaName: "visual-genome", schema: VisualGenomeSchema },
    ];

    expect(runValidation(root).ok).toBe(true);

    const report = runValidation(root, withDrafts);
    expect(report.ok).toBe(false);
    expect(failingChecks(report)).toEqual(["contrast"]);
    expect(report.contrast[0]?.file).toBe("genomes/drafts/dim.json");
  });
});

// ---------------------------------------------------------------------------
// Birth demo files and the API key name (Requirements 14.5, 20.1 to 20.4)
// ---------------------------------------------------------------------------

describe("birth cache entries (Requirements 20.1, 20.4)", () => {
  const born = (origin: string, recordedWith?: string) => ({
    requests: ["Track what I spend"],
    answer: { classification: "buildable", genome: readRepoJson<AppGenome>(DEV_NEWS), origin },
    ...(recordedWith === undefined ? {} : { recordedWith }),
    recordedAt: "2026-11-30T10:00:00Z",
  });

  it("fails a cache entry without recordedWith, naming the file", () => {
    const root = makeCleanTree();
    writeJson(root, "src/demo/cache/birth/x.json", born("model"));

    const report = runValidation(root);
    expect(report.ok).toBe(false);
    expect(failingChecks(report)).toEqual(["schema"]);
    const failure = schemaFailure(report, "src/demo/cache/birth/x.json");
    expect(failure.schemaName).toBe("cache-entry");
    expect(formatReport(report)).toContain("src/demo/cache/birth/x.json: ");
  });

  it("fails a cache entry whose origin is fallback-template, naming the file", () => {
    const root = makeCleanTree();
    writeJson(root, "src/demo/cache/birth/x.json", born("fallback-template", "claude-sonnet-5-5"));

    const report = runValidation(root);
    expect(failingChecks(report)).toEqual(["schema"]);
    expect(schemaFailure(report, "src/demo/cache/birth/x.json").schemaName).toBe("cache-entry");
  });

  it("passes a valid cache entry, and a repo with no src/demo/cache/ at all", () => {
    const root = makeCleanTree();
    expect(runValidation(root).ok).toBe(true);
    writeJson(root, "src/demo/cache/birth/x.json", born("model", "claude-sonnet-5-5"));
    const report = runValidation(root);
    expect(report.ok).toBe(true);
    expect(report.validated).toContain("src/demo/cache/birth/x.json");
  });
});

describe("mutation cache entries (Requirement 9.10)", () => {
  const entry = (recordedWith?: string) => ({
    contentKey: "gck-0123456789abcdef",
    genomeId: "spending-v1",
    proposal: {
      operator: { op: "changeProp", blockId: "week", key: "days", value: 3 },
      hypothesis: "A shorter chart is quicker to read.",
      nickname: "Short week",
    },
    ...(recordedWith === undefined ? {} : { recordedWith }),
    recordedAt: "2026-11-30T10:00:00Z",
  });

  it("fails an entry without recordedWith, naming the file", () => {
    const root = makeCleanTree();
    writeJson(root, "src/demo/cache/mutate/x.json", entry());

    const report = runValidation(root);
    expect(report.ok).toBe(false);
    expect(failingChecks(report)).toEqual(["schema"]);
    expect(schemaFailure(report, "src/demo/cache/mutate/x.json").schemaName).toBe("mutation-cache-entry");
    expect(formatReport(report)).toContain("src/demo/cache/mutate/x.json: ");
  });

  it("passes an entry with recordedWith", () => {
    const root = makeCleanTree();
    writeJson(root, "src/demo/cache/mutate/x.json", entry("claude-sonnet-5-5"));
    const report = runValidation(root);
    expect(report.ok).toBe(true);
    expect(report.validated).toContain("src/demo/cache/mutate/x.json");
  });
});

describe("API key name check (Requirement 14.5)", () => {
  const KEY_NAME = ["ANTHROPIC", "API", "KEY"].join("_");

  it("fails a file outside src/pages/api/ that names the variable", () => {
    const root = makeCleanTree();
    write(root, "src/ai/leak.ts", lines(`export const name = "${KEY_NAME}";`));

    const report = runValidation(root);
    expect(report.ok).toBe(false);
    expect(failingChecks(report)).toEqual(["apiKeyName"]);
    expect(report.apiKeyName).toEqual([expect.objectContaining({ file: "src/ai/leak.ts", line: 1 })]);
    expect(formatReport(report)).toContain("FAIL API key name outside src/pages/api (1)");
  });

  it("passes a file under src/pages/api/ that names it", () => {
    const root = makeCleanTree();
    write(root, "src/pages/api/_ai/env.ts", lines(`export const name = "${KEY_NAME}";`));

    const report = runValidation(root);
    expect(report.ok).toBe(true);
    expect(report.apiKeyName).toEqual([]);
  });
});

describe("simulated week (Requirement 9.5)", () => {
  const WEEK_FILE = "src/demo/week/simulated-week.json";

  /** A temp root holding the catalog and a week built from the fixtures (never the recorded week). */
  async function makeWeekTree(edit?: (week: any) => void): Promise<string> {
    const { buildFixtureWeek } = await import("../src/core/simulation/testing/fixture-week");
    const week = JSON.parse(JSON.stringify(await buildFixtureWeek()));
    edit?.(week);
    const root = makeCleanTree();
    copyFromRepo(root, "src/i18n/en.json");
    writeJson(root, WEEK_FILE, week);
    return root;
  }

  it("passes a root holding the fixture week", { timeout: 60_000 }, async () => {
    const report = runValidation(await makeWeekTree());
    expect(report.schema).toEqual([]);
    expect(report.contrast).toEqual([]);
    expect(report.validated).toContain(WEEK_FILE);
    expect(report.ok).toBe(true);
  });

  it("fails a week with an unknown Week_Event key, naming the file", { timeout: 60_000 }, async () => {
    const root = await makeWeekTree((week) => {
      week.events[0].key = "no.such.catalog.key";
    });
    const report = runValidation(root);
    expect(report.ok).toBe(false);
    expect(schemaFailure(report, WEEK_FILE).schemaName).toBe("simulated-week");
    expect(formatReport(report)).toContain(WEEK_FILE);
  });

  it("fails a week with a visual genome below AA, naming the file", { timeout: 60_000 }, async () => {
    const root = await makeWeekTree((week) => {
      const born = week.records.visuals.find((v: any) => v.kind === "born" && v.genome);
      born.genome.colors.ink = born.genome.colors.ground;
    });
    const report = runValidation(root);
    expect(report.ok).toBe(false);
    expect(report.contrast.map((f) => f.file)).toContain(WEEK_FILE);
    expect(formatReport(report)).toContain(WEEK_FILE);
  });
});

describe("piece cache (Requirement 8.7)", () => {
  const PIECE_FILE = "src/demo/cache/pieces/timer.json";
  const entryWith = (edit?: (piece: Record<string, unknown>) => void): unknown => {
    const piece: Record<string, unknown> = {
      format: 1,
      id: "timer-piece",
      name: "Timer",
      html: "<div id=\"a\">0</div>",
      recordedWith: "claude-test",
      recordedAt: "2026-01-01T00:00:00.000Z",
    };
    edit?.(piece);
    return { requests: ["a timer"], piece };
  };
  const treeWith = (entry: unknown): string => {
    const root = makeCleanTree();
    writeJson(root, PIECE_FILE, entry);
    return root;
  };
  it("passes a root holding a passing Piece_Cache file", () => {
    const report = runValidation(treeWith(entryWith()));
    expect(report.schema).toEqual([]);
    expect(report.validated).toContain(PIECE_FILE);
    expect(report.ok).toBe(true);
  });
  it("fails a rejected piece, naming the file", () => {
    const report = runValidation(treeWith(entryWith((p) => (p.html = "<iframe></iframe>"))));
    expect(report.ok).toBe(false);
    expect(schemaFailure(report, PIECE_FILE).schemaName).toBe("piece-cache-entry");
    expect(formatReport(report)).toContain(PIECE_FILE);
  });
  it("fails a piece without recordedAt, naming the file", () => {
    const report = runValidation(treeWith(entryWith((p) => delete p.recordedAt)));
    expect(report.ok).toBe(false);
    expect(fieldPaths(schemaFailure(report, PIECE_FILE)).join(",")).toContain("recordedAt");
    expect(formatReport(report)).toContain(PIECE_FILE);
  });
});
// ---------------------------------------------------------------------------
// Several failures at once, and stable output
// ---------------------------------------------------------------------------

describe("all failures in one run, in a stable order", () => {
  /** One fault for every check, written in reverse alphabetical order on purpose. */
  function makeBrokenTree(): string {
    const root = makeCleanTree();
    write(root, "src/core/evolution/roll.ts", lines("export const roll = (): number => Math.random();"));
    write(root, "src/core/store/leaky.ts", lines('import { openWindow } from "../../shell/desktop";', "export const open = openWindow;"));
    write(root, "src/shell/hidden.css", lines("a { cursor: none; }"));
    writeJson(root, "src/demo/unrouted/x.json", ["Track what I spend"]);
    writeJson(root, "genomes/visual/z-low-contrast.json", lowContrastGenome());
    write(root, "genomes/visual/m-broken.json", '{ "format": 1,');
    writeJson(root, "genomes/apps/a-bad.json", { ...readRepoJson<AppGenome>(DEV_NEWS), id: "a-bad-v1", blocks: [] });
    return root;
  }

  it("collects a failure for every check before reporting", () => {
    const report = runValidation(makeBrokenTree());
    expect(report.ok).toBe(false);
    expect(failingChecks(report)).toEqual(["schema", "contrast", "customCursors", "coreBoundary", "determinism"]);
    expect(report.schema.map((failure) => failure.file)).toEqual(["genomes/apps/a-bad.json", "genomes/visual/m-broken.json"]);
    expect(report.contrast.map((failure) => failure.file)).toEqual(["genomes/visual/z-low-contrast.json"]);
    expect(countProblems(report)).toBe(6);

    const output = formatReport(report);
    const order = [
      "FAIL Schema validation (2)",
      "FAIL AA contrast (1)",
      "FAIL Custom cursor (1)",
      "FAIL Core import boundary (1)",
      "FAIL Core determinism (1)",
      "Passed schema validation (",
      "Not validated yet (1)",
      "validate: FAILED (6 problems)",
    ].map((heading) => output.indexOf(heading));
    expect(order.every((position) => position >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(output.split("\n").at(-1)).toBe("validate: FAILED (6 problems)");
  });

  it("prints sorted lists and the identical text on every run, in plain ASCII", () => {
    const root = makeBrokenTree();
    const first = runValidation(root);
    const second = runValidation(root);

    expect(formatReport(second)).toBe(formatReport(first));
    for (const list of [first.validated, first.notValidatedYet, first.schema.map((f) => f.file), first.customCursors.map((f) => f.file)]) {
      expect(list).toEqual([...list].sort());
    }
    expect(formatReport(first)).toMatch(/^[\n\x20-\x7e]*$/);
  });
});

// ---------------------------------------------------------------------------
// The CLI (Requirements 14.5, 14.10, 14.11)
// ---------------------------------------------------------------------------

describe("main: exit status and output", () => {
  it("sets exit code 0 and prints the report for a clean tree", () => {
    const { report, output, exitCode } = runMain([makeCleanTree()]);
    expect(report?.ok).toBe(true);
    expect(exitCode).toBe(0);
    expect(output.endsWith("validate: OK (2 files validated)\n")).toBe(true);
  });

  it("sets exit code 0 when the only extra file is listed as not validated yet", () => {
    const root = makeCleanTree();
    writeJson(root, "src/demo/unrouted/x.json", ["Track what I spend"]);
    const { exitCode, output } = runMain([root]);
    expect(exitCode).toBe(0);
    expect(output).toContain("Not validated yet (1)");
  });

  it("sets exit code 1 and names the offending file for a broken tree", () => {
    const root = makeCleanTree();
    write(root, "src/core/evolution/roll.ts", lines("export const roll = (): number => Math.random();"));
    const { exitCode, output } = runMain([root]);
    expect(exitCode).toBe(1);
    expect(output).toContain("src/core/evolution/roll.ts:1: calls Math.random()");
  });

  it("reports a root that is not a directory as one line and exit code 1", () => {
    const missing = join(makeTree(), "does-not-exist");
    const { report, output, exitCode } = runMain([missing]);
    expect(report).toBeNull();
    expect(exitCode).toBe(1);
    expect(output.split("\n")[0]).toBe(`validate: root is not a directory: ${missing}`);
  });

  it("rejects extra arguments with exit code 1", () => {
    const { report, output, exitCode } = runMain([makeTree(), makeTree()]);
    expect(report).toBeNull();
    expect(exitCode).toBe(1);
    expect(output.split("\n")[0]).toBe("validate: too many arguments");
  });
});

describe("tsx scripts/validate.ts <root> in a child process", () => {
  it("exits 0 for a clean tree", { timeout: 120_000 }, () => {
    const result = runCli(makeCleanTree());
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("validate: OK (2 files validated)");
  });

  it("exits non-zero for a broken tree and names the offending file with the reason", { timeout: 120_000 }, () => {
    const root = makeCleanTree();
    const genome = readRepoJson<AppGenome>(DEV_NEWS);
    writeJson(root, "genomes/apps/bad.json", { ...genome, id: "bad-v1", blocks: [{ ...genome.blocks[0], type: "carousel" }] });
    write(root, "src/core/evolution/roll.ts", lines("export const roll = (): number => Math.random();"));
    writeJson(root, "src/demo/unrouted/x.json", ["Track what I spend"]);

    const result = runCli(root);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("FAIL Schema validation (1)");
    expect(result.stdout).toContain("genomes/apps/bad.json: blocks.0.type: ");
    expect(result.stdout).toContain("src/core/evolution/roll.ts:1: calls Math.random()");
    expect(result.stdout).toContain("  src/demo/unrouted/x.json");
    expect(result.stdout).toContain("validate: FAILED (2 problems)");
  });
});
