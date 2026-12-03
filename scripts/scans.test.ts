import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  findCoreBoundaryViolations,
  findCustomCursors,
  findApiKeyNameOutsideApi,
  findDeterminismViolations,
  findKitBoundaryViolations,
  type Finding,
  type SourceFile,
} from "./scans";

// Unit tests for the validate scans (Requirements 2.3, 14.3, 14.7).
// The scans are pure functions over `{ path, content }[]`, so nothing here touches the file system.
// The forbidden forms below are plain strings inside this file. It lives under `scripts/`, which the
// cursor scan (`src/` only) never reads, so the real tree stays clean.

const file = (path: string, content: string): SourceFile => ({ path, content });
const text = (...parts: string[]): string => parts.join("\n");
const lineNumbers = (findings: readonly Finding[]): (number | undefined)[] => findings.map((finding) => finding.line);
const reasons = (findings: readonly Finding[]): string[] => findings.map((finding) => finding.reason);

const CORE_FILE = "src/core/store/a.ts";
const DETERMINISM_FILE = "src/core/evolution/a.ts";

const cursors = (content: string, path = "src/shell/a.css"): Finding[] => findCustomCursors([file(path, content)]);
const boundary = (content: string, path = CORE_FILE): Finding[] => findCoreBoundaryViolations([file(path, content)]);
const determinism = (content: string, path = DETERMINISM_FILE): Finding[] =>
  findDeterminismViolations([file(path, content)]);

// ---------------------------------------------------------------------------
// findCustomCursors (Requirement 14.3)
// ---------------------------------------------------------------------------

describe("findCustomCursors (Requirement 14.3)", () => {
  describe("flags the forbidden forms", () => {
    const FORBIDDEN: [string, string, string, string][] = [
      ["cursor: url(", "a { cursor: url(hand.cur), auto; }", "cursor: url(", "src/shell/a.css"],
      ["cursor: none", "a { cursor: none; }", "cursor: none", "src/shell/a.css"],
      ["cursor:none without a space", "a { cursor:none; }", "cursor:none", "src/shell/a.css"],
      ["cursor:url( without a space", "a { cursor:url(hand.cur); }", "cursor:url(", "src/shell/a.css"],
      ["the cursor-none Tailwind class", '<div className="cursor-none" />', "cursor-none", "src/kit/a.tsx"],
      ["a variant-prefixed cursor-none class", '<div className="md:hover:cursor-none" />', "cursor-none", "src/kit/a.tsx"],
    ];

    it.each(FORBIDDEN)("%s", (_label, content, matched, path) => {
      const findings = cursors(content, path);
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ file: path, line: 1 });
      expect(findings[0]?.reason).toContain(`"${matched}"`);
    });

    it("also catches `cursor:` and `none` split over two lines, reporting the line of `cursor:`", () => {
      const findings = cursors(text("a {", "  cursor:", "    none;", "}"));
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ file: "src/shell/a.css", line: 2 });
      expect(findings[0]?.reason).toContain('"cursor: none"');
    });

    it.each([
      ["a CSS comment", "src/shell/a.css", "/* cursor: none */"],
      ["a TypeScript line comment", "src/shell/a.ts", "// cursor-none is forbidden"],
      ["an Astro HTML comment", "src/pages/os/index.astro", "<!-- cursor: url(x.cur) -->"],
      ["a string literal", "src/shell/a.ts", 'const css = "cursor: none";'],
    ])("flags a match inside %s (plain text match, comments included)", (_label, path, content) => {
      const findings = cursors(content, path);
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ file: path, line: 1 });
    });

    it.each(["src/a.css", "src/shell/a.ts", "src/kit/a.tsx", "src/pages/os/index.astro", "src/demo/a.json", "src/i18n/en.md"])(
      "applies to any file type under src/: %s",
      (path) => {
        expect(cursors("cursor: none", path)).toHaveLength(1);
      },
    );
  });

  describe("stays silent on allowed forms", () => {
    it.each([
      "a { cursor: pointer; }",
      "a { cursor: default; }",
      "a { cursor: not-allowed; }",
      "a { cursor: grab; }",
      '<button className="cursor-pointer" />',
      '<button className="cursor-not-allowed" />',
      "const cursorPosition = 1;",
    ])("%s", (content) => {
      expect(cursors(content)).toEqual([]);
    });

    it("returns [] for a clean file and for no files at all", () => {
      expect(cursors(text("a { color: red; }", "b { cursor: pointer; }"))).toEqual([]);
      expect(findCustomCursors([])).toEqual([]);
    });

    it.each([
      "scripts/scans.test.ts",
      "docs/design.md",
      "genomes/visual/arcilla-viva.json",
      ".kiro/steering/design-language.md",
      "README.md",
      "src-old/a.css",
      "docs/src/a.css",
    ])("ignores files outside src/: %s", (path) => {
      expect(cursors("cursor: none; cursor: url(x.cur); cursor-none", path)).toEqual([]);
    });
  });

  describe("paths", () => {
    it("normalizes Windows separators and reports the normalized path (documented)", () => {
      expect(cursors("cursor: none", "src\\shell\\a.css")).toMatchObject([{ file: "src/shell/a.css" }]);
    });

    it("collapses `./` and `..` before deciding whether a file is under src/", () => {
      expect(cursors("cursor: none", "./src/a.css")).toMatchObject([{ file: "src/a.css" }]);
      expect(cursors("cursor: none", "src/../docs/a.css")).toEqual([]);
    });
  });

  describe("findings", () => {
    it("names every offending file and none of the clean ones", () => {
      const findings = findCustomCursors([
        file("src/shell/a.css", "a { cursor: none; }"),
        file("src/shell/clean.css", "a { cursor: pointer; }"),
        file("src/kit/b.tsx", '<div className="cursor-none" />'),
        file("src/pages/c.astro", "<style>a { cursor: url(x.cur); }</style>"),
      ]);
      expect(findings.map((finding) => finding.file)).toEqual(["src/kit/b.tsx", "src/pages/c.astro", "src/shell/a.css"]);
    });

    it("reports 1-based line numbers, one finding per match", () => {
      const findings = cursors(text("a { color: red; }", "", "b { cursor: none; }", "c {}", "d { cursor: url(x.cur); }"));
      expect(lineNumbers(findings)).toEqual([3, 5]);
    });

    it("counts lines correctly with CRLF endings", () => {
      expect(lineNumbers(cursors("a {\r\n  color: red;\r\n  cursor: none;\r\n}"))).toEqual([3]);
    });

    it("sorts by line numerically, not as text (line 2 before line 10)", () => {
      const content = text("cursor-none", ...Array.from({ length: 8 }, () => "x"), "cursor: none");
      expect(lineNumbers(cursors(content))).toEqual([1, 10]);
    });

    it("sorts by file regardless of input order", () => {
      const a = file("src/a.css", "cursor: none");
      const b = file("src/b.css", "cursor: none");
      expect(findCustomCursors([b, a]).map((finding) => finding.file)).toEqual(["src/a.css", "src/b.css"]);
      expect(findCustomCursors([a, b])).toEqual(findCustomCursors([b, a]));
    });

    it("removes duplicates: the same match twice on one line is one finding", () => {
      expect(cursors("cursor: none; cursor: none;")).toHaveLength(1);
    });

    it("keeps two different matches on the same line as two findings", () => {
      const findings = cursors("cursor: none; cursor-none");
      expect(findings).toHaveLength(2);
      expect(lineNumbers(findings)).toEqual([1, 1]);
      expect(new Set(reasons(findings)).size).toBe(2);
    });

    it("removes duplicates when the same file is handed over twice", () => {
      const duplicated = file("src/a.css", "cursor: none");
      expect(findCustomCursors([duplicated, duplicated])).toHaveLength(1);
    });

    it("is repeatable: the same input gives the same output", () => {
      const input = [file("src/a.css", "cursor: none"), file("src/b.css", "cursor-none")];
      expect(findCustomCursors(input)).toEqual(findCustomCursors(input));
    });
  });

  describe("public/ (Requirement 15.8)", () => {
    it("reports cursor: none in public/x.css and cursor: url( in public/x.svg", () => {
      const findings = findCustomCursors([
        file("public/x.css", "a { cursor: none; }"),
        file("public/x.svg", '<svg style="cursor: url(c.png)"></svg>'),
        file("public/clean.svg", "<svg></svg>"),
      ]);
      expect(findings.map((finding) => finding.file)).toEqual(["public/x.css", "public/x.svg"]);
    });

    it("still reports src/ and ignores lookalike folders", () => {
      expect(cursors("cursor: none", "src/a.css")).toHaveLength(1);
      expect(cursors("cursor: none", "public-old/a.css")).toEqual([]);
    });

    it("the real public/ reports nothing (binary files are never read as text)", () => {
      const root = join(__dirname, "..");
      const textExtension = /\.(svg|css|html|js|mjs|json|webmanifest|txt)$/i;
      const walk = (dir: string): string[] =>
        readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
          entry.isDirectory() ? walk(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`],
        );
      let paths: string[] = [];
      try {
        paths = walk("public").filter((path) => textExtension.test(path));
      } catch {
        paths = [];
      }
      const files = paths.map((path) => file(path, readFileSync(join(root, path), "utf8")));
      expect(findCustomCursors(files)).toEqual([]);
    });
  });
});

// ---------------------------------------------------------------------------
// srcdoc lives in one file (Requirement 9.2)
// ---------------------------------------------------------------------------

describe("srcdoc in src/ (Requirement 9.2)", () => {
  it("appears only in src/shell/pieces/piece-frame.ts (tests aside)", () => {
    const root = join(__dirname, "..");
    const walk = (dir: string): string[] =>
      readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`],
      );
    const hits = walk("src")
      .filter((path) => /\.(ts|tsx|astro|js|mjs)$/.test(path) && !/\.test\.tsx?$/.test(path))
      .filter((path) => readFileSync(join(root, path), "utf8").includes("srcdoc"));
    expect(hits).toEqual(["src/shell/pieces/piece-frame.ts"]);
  });
});

// ---------------------------------------------------------------------------
// findCoreBoundaryViolations (Requirements 2.3, 14.5)
// ---------------------------------------------------------------------------

describe("findCoreBoundaryViolations (Requirement 2.3)", () => {
  describe("flags React in every module form", () => {
    const REACT_FORMS: [string, string, string][] = [
      ["default import", 'import React from "react";', "react"],
      ["named import from react-dom/client", 'import { createRoot } from "react-dom/client";', "react-dom/client"],
      ["named import from react-dom", 'import { flushSync } from "react-dom";', "react-dom"],
      ["type-only import", 'import type { FC } from "react";', "react"],
      ["inline type import specifier", 'import { type FC } from "react";', "react"],
      ["side-effect import", 'import "react";', "react"],
      ["jsx-runtime subpath", 'import { jsx } from "react/jsx-runtime";', "react/jsx-runtime"],
      ["namespace re-export", 'export * from "react";', "react"],
      ["named re-export", 'export { useState } from "react";', "react"],
      ["require call", 'const r = require("react");', "react"],
      ["import equals require", 'import react = require("react");', "react"],
      ["dynamic import", 'const m = await import("react");', "react"],
      ["import type node", 'type T = import("react").FC;', "react"],
    ];

    it.each(REACT_FORMS)("%s", (_label, content, specifier) => {
      const findings = boundary(content);
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ file: CORE_FILE, line: 1 });
      expect(findings[0]?.reason).toContain(`"${specifier}"`);
      expect(findings[0]?.reason).toContain("React");
    });
  });

  describe("flags imports that resolve into the other layers", () => {
    const LAYER_SPECIFIERS: [string, string][] = [
      ["../../shell/x", "shell"],
      ["../../kit/list", "kit"],
      ["../../ai/client", "ai"],
      ["../../pages/os/index", "pages"],
      ["../../shell", "shell"],
      ["src/shell/x", "shell"],
      ["/src/kit/x", "kit"],
      ["@/ai/x", "ai"],
      ["~/pages/x", "pages"],
    ];

    it.each(LAYER_SPECIFIERS)("relative or rooted specifier %s", (specifier, layer) => {
      const findings = boundary(`import { x } from "${specifier}";`);
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ file: CORE_FILE, line: 1 });
      expect(findings[0]?.reason).toContain(`"${specifier}"`);
      expect(findings[0]?.reason).toContain(`src/${layer}/`);
    });

    it.each([
      ["a type import", 'import type { X } from "../../shell/x";'],
      ["a re-export", 'export * from "../../shell/x";'],
      ["a require call", 'const x = require("../../shell/x");'],
      ["a dynamic import", 'const x = await import("../../shell/x");'],
    ])("flags %s too", (_label, content) => {
      expect(boundary(content)).toHaveLength(1);
    });

    it("resolves a relative specifier against the importing file's directory", () => {
      // From src/core/a.ts, ../shell/x is src/shell/x (forbidden)...
      expect(boundary('import { x } from "../shell/x";', "src/core/a.ts")).toHaveLength(1);
      // ...but from src/core/store/a.ts it is src/core/shell/x, a core module (allowed).
      expect(boundary('import { x } from "../shell/x";', CORE_FILE)).toEqual([]);
      expect(boundary('import { x } from "./shell/x";', "src/core/a.ts")).toEqual([]);
    });
  });

  describe("allows everything else", () => {
    it.each([
      "../genome/schema",
      "./local",
      "../../core/genome/schema",
      "zod",
      "typescript",
      "idb-keyval",
      "node:fs",
      "ai",
      "react-query",
      "../../shelley/x",
      "../../kitchen/x",
    ])("import from %s", (specifier) => {
      expect(boundary(`import { x } from "${specifier}";`)).toEqual([]);
    });

    it("returns [] for a realistic clean core module", () => {
      const content = text(
        'import { z } from "zod";',
        'import type { Clock } from "../time/clock";',
        "export const Schema = z.object({ at: z.number() });",
        "export function stamp(clock: Clock): number {",
        "  return clock.now();",
        "}",
      );
      expect(boundary(content)).toEqual([]);
    });
  });

  describe("flags DOM, storage and network globals", () => {
    const GLOBAL_USES: [string, string, string][] = [
      ["a fetch call", 'const r = fetch("/api/x");', "fetch"],
      ["fetch used as a value", "const f = fetch;", "fetch"],
      ["a document method", 'document.querySelector("a");', "document"],
      ["a window property", "const w = window.innerWidth;", "window"],
      ["navigator", "const ua = navigator.userAgent;", "navigator"],
      ["localStorage", 'localStorage.setItem("a", "b");', "localStorage"],
      ["sessionStorage", 'sessionStorage.getItem("a");', "sessionStorage"],
      ["indexedDB", 'indexedDB.open("db");', "indexedDB"],
      ["globalThis.fetch", 'globalThis.fetch("/x");', "fetch"],
      ["self.fetch", 'self.fetch("/x");', "fetch"],
      ["globalThis element access", 'globalThis["fetch"]("/x");', "fetch"],
      ["globalThis.localStorage", 'globalThis.localStorage.getItem("a");', "localStorage"],
      ["destructuring from globalThis", "const { fetch } = globalThis;", "fetch"],
      ["a typeof guard in value position", 'const has = typeof document !== "undefined";', "document"],
      ["a shorthand property", "const o = { document };", "document"],
    ];

    it.each(GLOBAL_USES)("%s", (_label, content, name) => {
      const findings = boundary(content);
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ file: CORE_FILE, line: 1 });
      expect(findings[0]?.reason).toContain(`"${name}"`);
    });

    it("explains a fetch finding as network I/O and the others as DOM or storage use", () => {
      expect(boundary('fetch("/x");')[0]?.reason).toContain("network");
      expect(boundary("document.title;")[0]?.reason).toMatch(/DOM|storage/);
    });
  });

  describe("stays silent on names that are not global uses", () => {
    const NOT_GLOBAL_USES: [string, string][] = [
      ["a property named document", "const d = obj.document;"],
      ["object keys", "const o = { document: 1, fetch: 2 };"],
      ["a class member and a this access", "class Api { fetch() {} run() { return this.fetch(); } }"],
      ["interface members", "interface Env { window: number; fetch(): void }"],
      ["a local variable named window", text("const window = { x: 1 };", "const y = window.x;")],
      ["a parameter named document", "function f(document: Doc) { return document.title; }"],
      ["a destructured binding named document", text("const { document } = ctx;", "document.title;")],
      ["an imported binding named fetch", text('import { fetch } from "./http";', 'fetch("/x");')],
      ["a local function named fetch", text("function fetch() {}", "fetch();")],
      ["typeof fetch in a type position", "type Fetcher = typeof fetch;"],
      ["names that merely start with a global", "const fetcher = 1; const windowSize = 2; const documents = [];"],
      ["words in a line comment", "// uses fetch and document and window"],
      ["words in a block comment", "/* localStorage, sessionStorage, indexedDB, navigator */"],
      ["words in JSDoc", text("/** Calls fetch() on window. */", "export const a = 1;")],
      ["words in a string", 'const s = "fetch(document.cookie)";'],
      ["words in template text", "const s = `window navigator`;"],
    ];

    it.each(NOT_GLOBAL_USES)("%s", (_label, content) => {
      expect(boundary(content)).toEqual([]);
    });

    it("never flags a declared name anywhere in the file (documented trade-off)", () => {
      const content = text("function a(fetch: Fetcher) { return fetch('/x'); }", "function b() { return fetch('/y'); }");
      expect(boundary(content)).toEqual([]);
    });

    it("does not let signature-only parameters hide the global", () => {
      expect(lineNumbers(boundary(text("type F = (fetch: number) => void;", 'fetch("/x");')))).toEqual([2]);
      expect(lineNumbers(boundary(text("interface I { run(window: number): void }", "window.x;")))).toEqual([2]);
    });

    it("does not let a class method named like the global hide it", () => {
      expect(lineNumbers(boundary(text("class A { fetch() {} }", 'fetch("/x");')))).toEqual([2]);
    });
  });

  describe("file selection", () => {
    it.each(["ts", "tsx", "js", "mjs", "cjs", "mts", "cts"])("scans .%s files under src/core/", (extension) => {
      expect(boundary('fetch("/x");', `src/core/store/a.${extension}`)).toHaveLength(1);
    });

    it.each(["json", "md", "css", "astro", "txt"])("skips .%s files under src/core/", (extension) => {
      expect(boundary('import React from "react"; fetch("/x");', `src/core/store/a.${extension}`)).toEqual([]);
    });

    it.each([
      "src/shell/a.ts",
      "src/kit/a.tsx",
      "src/ai/client.ts",
      "src/pages/api/birth.ts",
      "scripts/a.ts",
      "src/coreish/a.ts",
      "src/core-extra/a.ts",
    ])("skips files outside src/core/: %s", (path) => {
      expect(boundary('import React from "react"; fetch("/x");', path)).toEqual([]);
    });

    it("scans src/core/time/ too: the time exemption is for the determinism scan only", () => {
      expect(boundary('fetch("/x");', "src/core/time/clock.ts")).toHaveLength(1);
    });

    it("scans test files under src/core/ like any other core file", () => {
      expect(boundary('import React from "react";', "src/core/store/store.test.ts")).toHaveLength(1);
    });

    it("normalizes Windows separators and reports the normalized path (documented)", () => {
      expect(boundary('fetch("/x");', "src\\core\\store\\a.ts")).toMatchObject([{ file: "src/core/store/a.ts" }]);
    });
  });

  describe("findings", () => {
    it("reports 1-based line numbers for each finding, in line order", () => {
      const content = text(
        'import React from "react";',
        'import { x } from "../../shell/x";',
        "",
        "export function load() {",
        '  return fetch("/x");',
        "}",
      );
      const findings = boundary(content);
      expect(lineNumbers(findings)).toEqual([1, 2, 5]);
      expect(findings.every((finding) => finding.file === CORE_FILE)).toBe(true);
    });

    it("sorts line numbers numerically (line 2 before line 10)", () => {
      const content = text("const a = 1;", "document.title;", ...Array.from({ length: 7 }, () => "const b = 1;"), "fetch('/x');");
      expect(lineNumbers(boundary(content))).toEqual([2, 10]);
    });

    it("sorts by reason when two findings share a line", () => {
      const findings = boundary('fetch("/x"); document.title;');
      expect(lineNumbers(findings)).toEqual([1, 1]);
      expect(findings[0]?.reason).toContain('"document"');
      expect(findings[1]?.reason).toContain('"fetch"');
    });

    it("sorts by file regardless of input order, naming each offending file", () => {
      const findings = findCoreBoundaryViolations([
        file("src/core/z.ts", 'fetch("/x");'),
        file("src/core/clean.ts", "export const a = 1;"),
        file("src/core/a.ts", 'import React from "react";'),
      ]);
      expect(findings.map((finding) => finding.file)).toEqual(["src/core/a.ts", "src/core/z.ts"]);
    });

    it("removes duplicates: the same reason twice on one line is one finding", () => {
      expect(boundary('fetch("/a"); fetch("/b");')).toHaveLength(1);
      expect(boundary("window.a; window.b;")).toHaveLength(1);
    });

    it("removes duplicates when the same file is handed over twice", () => {
      const duplicated = file(CORE_FILE, 'fetch("/x");');
      expect(findCoreBoundaryViolations([duplicated, duplicated])).toHaveLength(1);
    });

    it("returns [] for no files and is repeatable", () => {
      expect(findCoreBoundaryViolations([])).toEqual([]);
      const input = [file(CORE_FILE, 'import React from "react"; fetch("/x");')];
      expect(findCoreBoundaryViolations(input)).toEqual(findCoreBoundaryViolations(input));
    });
  });
});

// ---------------------------------------------------------------------------
// findCoreBoundaryViolations over src/core/environments/ and src/core/memory/ (Requirement 1.4)
// ---------------------------------------------------------------------------

describe("findCoreBoundaryViolations over the new core folders (Requirement 1.4)", () => {
  const NEW_FOLDER_FILES = ["src/core/environments/x.ts", "src/core/memory/x.ts"];

  describe.each(NEW_FOLDER_FILES)("%s", (path) => {
    it.each([
      ["react", 'import React from "react";', "react"],
      ["src/shell/", 'import { x } from "../../shell/x";', "../../shell/x"],
      ["src/kit/", 'import { x } from "../../kit/list";', "../../kit/list"],
      ["src/ai/", 'import { x } from "../../ai/client";', "../../ai/client"],
      ["src/pages/", 'import { x } from "../../pages/os/index";', "../../pages/os/index"],
    ])("reports an import of %s", (_label, content, specifier) => {
      const findings = boundary(content, path);
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ file: path, line: 1 });
      expect(findings[0]?.reason).toContain(`"${specifier}"`);
    });

    it("reports a call to fetch", () => {
      const findings = boundary('fetch("/x");', path);
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ file: path, line: 1 });
      expect(findings[0]?.reason).toContain('"fetch"');
    });

    it("does not report a clean module importing zod and src/core/time/", () => {
      const clean = text(
        'import { z } from "zod";',
        'import type { Clock } from "../time/clock";',
        "export const a = z.string();",
      );
      expect(boundary(clean, path)).toEqual([]);
    });
  });
});

// ---------------------------------------------------------------------------
// findKitBoundaryViolations (Requirement 10.3)
// ---------------------------------------------------------------------------

describe("findKitBoundaryViolations (Requirement 10.3)", () => {
  const KIT_FILE = "src/kit/list/a.tsx";
  const kit = (content: string, path = KIT_FILE): Finding[] => findKitBoundaryViolations([file(path, content)]);

  describe("flags imports into the shell, the AI clients and the store", () => {
    const FLAGGED: [string, string, string, string][] = [
      ["a relative import into src/shell/", 'import { x } from "../../shell/desktop/x";', "../../shell/desktop/x", "src/shell/"],
      ["an import type from the store", 'import type { Store } from "../../core/store";', "../../core/store", "src/core/store/"],
      ["a re-export from the AI client", 'export * from "../../ai/client";', "../../ai/client", "src/ai/"],
      ["a require call into src/shell/", 'const x = require("../../shell/x");', "../../shell/x", "src/shell/"],
      ["a dynamic import into src/shell/", 'const x = await import("../../shell/x");', "../../shell/x", "src/shell/"],
      ["a rooted specifier into the store", 'import { T } from "src/core/store/types";', "src/core/store/types", "src/core/store/"],
      ["an @/ alias into the shell", 'import { x } from "@/shell/x";', "@/shell/x", "src/shell/"],
    ];

    it.each(FLAGGED)("%s", (_label, content, specifier, target) => {
      const findings = kit(content);
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ file: KIT_FILE, line: 1 });
      expect(findings[0]?.reason).toContain(`"${specifier}"`);
      expect(findings[0]?.reason).toContain(target);
    });

    it("reports the 1-based line of each finding", () => {
      const content = text('import { a } from "../../core/genome";', "", 'import { b } from "../../shell/b";');
      expect(lineNumbers(kit(content))).toEqual([3]);
    });
  });

  describe("allows everything else", () => {
    it.each([
      "react",
      "../../core/genome",
      "../../core/time/clock",
      "../../core/visual",
      "../../i18n/en.json",
      "../shared/Skeleton",
      "../../core/storefront/x",
    ])("import from %s", (specifier) => {
      expect(kit(`import { x } from "${specifier}";`)).toEqual([]);
    });
  });

  describe("file selection", () => {
    const LEAK = 'import { x } from "../../shell/x";';

    it.each(["src/shell/a.ts", "src/core/a.ts"])("skips files outside src/kit/: %s", (path) => {
      expect(kit(LEAK, path)).toEqual([]);
    });

    it.each(["json", "css"])("skips .%s files under src/kit/", (extension) => {
      expect(kit(LEAK, `src/kit/list/a.${extension}`)).toEqual([]);
    });

    it("scans test files under src/kit/", () => {
      expect(kit(LEAK, "src/kit/list/List.test.tsx")).toMatchObject([{ file: "src/kit/list/List.test.tsx", line: 1 }]);
    });
  });
});

// ---------------------------------------------------------------------------
// findDeterminismViolations (Requirements 12.4, 14.7)
// ---------------------------------------------------------------------------

describe("findDeterminismViolations (Requirement 14.7)", () => {
  describe("flags raw time and randomness", () => {
    const FORBIDDEN: [string, string, string][] = [
      ["Date.now()", "const t = Date.now();", "Date.now()"],
      ["new Date()", "const d = new Date();", "new Date()"],
      ["new Date without parentheses", "const d = new Date;", "new Date()"],
      ["Math.random()", "const r = Math.random();", "Math.random()"],
      ['Math["random"]()', 'const r = Math["random"]();', "Math.random()"],
      ['Date["now"]()', 'const t = Date["now"]();', "Date.now()"],
      ["a call in a default parameter", "const f = (t = Date.now()) => t;", "Date.now()"],
      ["a call in a class field initializer", "class A { id = Math.random(); }", "Math.random()"],
      ["a call inside template interpolation", "const s = `id-${Date.now()}`;", "Date.now()"],
    ];

    it.each(FORBIDDEN)("%s", (_label, content, call) => {
      const findings = determinism(content);
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ file: DETERMINISM_FILE, line: 1 });
      expect(findings[0]?.reason).toContain(call);
    });

    it("flags only Date.now() in new Date(Date.now()): a dated constructor is fine", () => {
      const findings = determinism("const d = new Date(Date.now());");
      expect(findings).toHaveLength(1);
      expect(findings[0]?.reason).toContain("Date.now()");
    });

    it("tells the author which Clock or Random to use", () => {
      expect(determinism("Date.now();")[0]?.reason).toContain("Clock");
      expect(determinism("Math.random();")[0]?.reason).toContain("Random");
    });
  });

  describe("stays silent on allowed forms", () => {
    const ALLOWED: [string, string][] = [
      ["a date from an ISO string", 'const d = new Date("2026-01-01");'],
      ["a date from a number", "const d = new Date(0);"],
      ["a date from a variable", "const d = new Date(ms);"],
      ["a date from components", "const d = new Date(2026, 0, 1);"],
      ["Date.UTC", "const t = Date.UTC(2026, 0, 1);"],
      ["Date.parse", 'const t = Date.parse("2026-01-01");'],
      ["other Math functions", "const m = Math.max(Math.floor(1.5), 2);"],
      ["performance.now()", "const t = performance.now();"],
      ["an injected clock and random", "const t = clock.now(); const r = random.next();"],
      ["a bare Date.now reference (only calls are flagged)", "const read = Date.now;"],
      ["a bare Math.random reference (only calls are flagged)", "const pick = Math.random;"],
      ["a local Math declared by the file", text("const Math = { random: () => 4 };", "const r = Math.random();")],
      ["a local Date declared by the file", text('import { Date } from "./fake-date";', "const d = new Date();")],
      ["a line comment", "// Date.now(), new Date() and Math.random() are forbidden here"],
      ["a block comment", "/* Date.now() and new Date() and Math.random() */"],
      ["JSDoc", text("/** Reads Math.random() through the injected Random. */", "export const a = 1;")],
      ["a string", 'const s = "Date.now() new Date() Math.random()";'],
      ["template text", "const s = `Date.now() new Date()`;"],
    ];

    it.each(ALLOWED)("%s", (_label, content) => {
      expect(determinism(content)).toEqual([]);
    });

    it("returns [] for a clean file and for no files at all", () => {
      const content = text(
        'import type { Clock } from "../time/clock";',
        "export const at = (clock: Clock): number => clock.now();",
      );
      expect(determinism(content)).toEqual([]);
      expect(findDeterminismViolations([])).toEqual([]);
    });
  });

  describe("the src/core/time/ exemption", () => {
    const RAW = "const a = Date.now(); const b = new Date(); const c = Math.random();";

    it.each(["src/core/time/clock.ts", "src/core/time/random.ts", "src/core/time/nested/deep.ts"])(
      "allows raw calls under %s",
      (path) => {
        expect(determinism(RAW, path)).toEqual([]);
      },
    );

    it.each([
      "src/core/timex/a.ts",
      "src/core/timeline/a.ts",
      "src/core/time.ts",
      "src/core/evolution/time/a.ts",
    ])("does not exempt %s", (path) => {
      expect(determinism(RAW, path)).toHaveLength(3);
    });
  });

  describe("file selection", () => {
    it.each(["ts", "tsx", "js", "mjs", "cjs", "mts", "cts"])("scans .%s files under src/core/", (extension) => {
      expect(determinism("Math.random();", `src/core/evolution/a.${extension}`)).toHaveLength(1);
    });

    it.each(["json", "md", "css", "astro", "txt"])("skips .%s files under src/core/", (extension) => {
      expect(determinism("Math.random(); Date.now(); new Date();", `src/core/evolution/a.${extension}`)).toEqual([]);
    });

    it.each([
      "src/shell/a.ts",
      "src/kit/a.tsx",
      "src/ai/client.ts",
      "src/pages/api/birth.ts",
      "scripts/a.ts",
      "src/core-extra/a.ts",
      "src/coreish/a.ts",
    ])("skips files outside src/core/: %s", (path) => {
      expect(determinism("Math.random(); Date.now(); new Date();", path)).toEqual([]);
    });

    it.each(["src/core/store/store.test.ts", "src/core/evolution/selection.prop.test.ts"])(
      "scans test files under src/core/ like any other core file: %s",
      (path) => {
        expect(determinism("Math.random();", path)).toHaveLength(1);
      },
    );

    it("normalizes Windows separators: reports the normalized path and keeps the time exemption", () => {
      expect(determinism("Math.random();", "src\\core\\evolution\\a.ts")).toMatchObject([
        { file: "src/core/evolution/a.ts" },
      ]);
      expect(determinism("Math.random();", "src\\core\\time\\clock.ts")).toEqual([]);
    });
  });

  describe("findings", () => {
    it("names the file and reports a 1-based line for each call, in line order", () => {
      const content = text("export function f() {", "  const a = Date.now();", "  const b = new Date();", "", "  return Math.random() + a + b.getTime();", "}");
      const findings = determinism(content);
      expect(findings.map((finding) => finding.file)).toEqual([DETERMINISM_FILE, DETERMINISM_FILE, DETERMINISM_FILE]);
      expect(lineNumbers(findings)).toEqual([2, 3, 5]);
      expect(findings[0]?.reason).toContain("Date.now()");
      expect(findings[1]?.reason).toContain("new Date()");
      expect(findings[2]?.reason).toContain("Math.random()");
    });

    it("sorts line numbers numerically (line 2 before line 10)", () => {
      const content = text("const a = 1;", "Math.random();", ...Array.from({ length: 7 }, () => "const b = 1;"), "Date.now();");
      expect(lineNumbers(determinism(content))).toEqual([2, 10]);
    });

    it("sorts by reason when two findings share a line, whatever their order in the source", () => {
      const findings = determinism("const a = Math.random(); const b = Date.now();");
      expect(lineNumbers(findings)).toEqual([1, 1]);
      expect(findings[0]?.reason).toContain("Date.now()");
      expect(findings[1]?.reason).toContain("Math.random()");
    });

    it("sorts by file regardless of input order, naming each offending file", () => {
      const findings = findDeterminismViolations([
        file("src/core/z.ts", "Math.random();"),
        file("src/core/clean.ts", "export const a = 1;"),
        file("src/core/a.ts", "Date.now();"),
      ]);
      expect(findings.map((finding) => finding.file)).toEqual(["src/core/a.ts", "src/core/z.ts"]);
    });

    it("removes duplicates: the same call twice on one line is one finding", () => {
      expect(determinism("Math.random(); Math.random();")).toHaveLength(1);
    });

    it("removes duplicates when the same file is handed over twice", () => {
      const duplicated = file(DETERMINISM_FILE, "Date.now();");
      expect(findDeterminismViolations([duplicated, duplicated])).toHaveLength(1);
    });

    it("is repeatable: the same input gives the same output", () => {
      const input = [file(DETERMINISM_FILE, "Date.now(); new Date(); Math.random();")];
      expect(findDeterminismViolations(input)).toEqual(findDeterminismViolations(input));
    });
  });
});

// ---------------------------------------------------------------------------

describe("findApiKeyNameOutsideApi (Requirement 14.5)", () => {
  // Fixtures in scripts/ may write the name directly.
  const NAME = "ANTHROPIC_API_KEY";
  const scan = (path: string, content: string): Finding[] => findApiKeyNameOutsideApi([file(path, content)]);

  it.each(["src/ai/leak.ts", "src/shell/desktop/Desktop.tsx", "src/core/store/a.ts", "src/pages/os/index.astro", "src/i18n/en.json"])(
    "flags %s with its line and a reason",
    (path) => {
      const findings = scan(path, text("const a = 1;", `const k = process.env.${NAME};`));
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ file: path, line: 2 });
      expect(findings[0]?.reason).toContain(NAME);
    },
  );

  it.each(["src/pages/api/_ai/env.ts", "src/pages/api/birth.ts", "src/pages/api/_birth/a.test.ts"])(
    "allows %s",
    (path) => {
      expect(scan(path, `const k = process.env.${NAME};`)).toEqual([]);
    },
  );

  it.each(["scripts/x.ts", "docs/readme.md", ".env.example", "README.md"])("ignores %s, outside src/", (path) => {
    expect(scan(path, NAME)).toEqual([]);
  });

  it("flags comments and every offending line, and ignores a file that never names it", () => {
    expect(lineNumbers(scan("src/ai/a.ts", text(`// ${NAME}`, "ok", `"${NAME}"`)))).toEqual([1, 3]);
    expect(scan("src/ai/a.ts", "const key = 1;")).toEqual([]);
  });

  it("normalizes Windows separators", () => {
    expect(scan("src\\ai\\leak.ts", NAME)).toHaveLength(1);
    expect(scan("src\\pages\\api\\x.ts", NAME)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// src/core/simulation/ (Requirements 13.10, 8.1)
// ---------------------------------------------------------------------------

describe("the scans over src/core/simulation/", () => {
  const SIM_FILE = "src/core/simulation/x.ts";

  it.each([
    ["react", 'import React from "react";'],
    ["a src/shell/ module", 'import { x } from "../../shell/x";'],
    ["a call to fetch", 'const r = fetch("/x");'],
  ])("reports %s", (_label, content) => {
    expect(boundary(content, SIM_FILE)).toHaveLength(1);
  });

  it("reports a call to Date.now()", () => {
    expect(determinism("const t = Date.now();", SIM_FILE)).toHaveLength(1);
  });

  it("reports nothing for the real src/core/simulation/ folder", () => {
    const root = join(__dirname, "..");
    const dir = join(root, "src/core/simulation");
    const walk = (current: string): string[] =>
      readdirSync(current, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(join(current, entry.name)) : [join(current, entry.name)],
      );
    const files = walk(dir).map((path) => file(relative(root, path), readFileSync(path, "utf8")));
    expect(files.length).toBeGreaterThan(0);
    expect(findCoreBoundaryViolations(files)).toEqual([]);
    expect(findDeterminismViolations(files)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// src/core/evolution/crossover.ts and hybrid-text.ts (Requirement 2.1)
// ---------------------------------------------------------------------------

describe("the scans over the Crossover modules", () => {
  const root = join(__dirname, "..");
  const paths = ["src/core/evolution/crossover.ts", "src/core/evolution/hybrid-text.ts"];
  const files = paths.map((path) => file(path, readFileSync(join(root, path), "utf8")));

  it("report no boundary violation", () => {
    expect(findCoreBoundaryViolations(files)).toEqual([]);
  });

  it("report no raw time or randomness", () => {
    expect(findDeterminismViolations(files)).toEqual([]);
  });
});

describe("the scans over src/core/pieces/", () => {
  const root = join(__dirname, "..");
  const dir = join(root, "src/core/pieces");
  const files = readdirSync(dir)
    .filter((name) => name.endsWith(".ts") && !name.includes(".test."))
    .map((name) => file(`src/core/pieces/${name}`, readFileSync(join(dir, name), "utf8")));

  it("reads the piece modules", () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it("report no boundary violation", () => {
    expect(findCoreBoundaryViolations(files)).toEqual([]);
  });

  it("report no raw time or randomness", () => {
    expect(findDeterminismViolations(files)).toEqual([]);
  });
});

describe("the scans over src/core/sync/", () => {
  const root = join(__dirname, "..");
  const dir = join(root, "src/core/sync");
  const files = readdirSync(dir)
    .filter((name) => name.endsWith(".ts") && !name.includes(".test."))
    .map((name) => file(`src/core/sync/${name}`, readFileSync(join(dir, name), "utf8")));

  it("reads the sync modules", () => {
    expect(files.length).toBeGreaterThanOrEqual(3);
  });

  it("report no boundary violation", () => {
    expect(findCoreBoundaryViolations(files)).toEqual([]);
  });

  it("report no raw time or randomness", () => {
    expect(findDeterminismViolations(files)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The extras surfaces (clayos-extras task 18.2, Requirements 17.4, 18.2)
// ---------------------------------------------------------------------------

describe("the scans over the extras surfaces", () => {
  const root = join(__dirname, "..");
  const scope = [
    "src/shell/hybrids",
    "src/shell/i18n",
    "src/shell/pieces",
    "src/shell/sync",
    "src/shell/evolution-lab/CrossControl.tsx",
    "src/shell/request-bar/VoiceButton.tsx",
    "src/core/pieces",
    "src/core/sync",
    "src/pages/api",
  ];
  const walk = (rel: string): string[] => {
    const entries = readdirSync(join(root, rel), { withFileTypes: true });
    return entries.flatMap((e) => (e.isDirectory() ? walk(`${rel}/${e.name}`) : [`${rel}/${e.name}`]));
  };
  const paths = scope.flatMap((p) => (/\.\w+$/.test(p) ? [p] : walk(p)));
  const files = paths.map((p) => file(p, readFileSync(join(root, p), "utf8")));
  const sources = files.filter((f) => !/\.test\.tsx?$/.test(f.path));

  it("reads files from every new folder", () => {
    for (const prefix of scope) expect(paths.some((p) => p.startsWith(prefix)), prefix).toBe(true);
  });

  it("finds no custom cursor", () => {
    expect(findCustomCursors(files)).toEqual([]);
  });

  it("finds no string shaped like an Anthropic key or a Blob token", () => {
    // Built from parts so this file never holds either prefix whole.
    const shapes = [
      new RegExp(["sk", "ant", "[A-Za-z0-9_-]{8,}"].join("-")),
      new RegExp(["vercel", "blob", "rw", "[A-Za-z0-9_]{8,}"].join("_")),
    ];
    const offenders = sources.filter((f) => shapes.some((re) => re.test(f.content))).map((f) => f.path);
    expect(offenders).toEqual([]);
  });
});
